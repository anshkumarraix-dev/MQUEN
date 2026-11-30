import { Comment, ModelLabel, Route, Source, Status } from './types';
import { determineRoutingAction } from './routing';
import { ConsentManager } from './consent';

export interface InferenceExecutionResult {
  modelLabel: ModelLabel;
  source: Source;
  latencyMs: number;
  errorCode?: string;
}

export interface ClassifierExecutionOptions {
  signal?: AbortSignal;
  isConsented?: () => boolean;
}

export type ClassifierFn = (
  comment: Comment,
  route: Route,
  hasConsented: boolean,
  rules: string[],
  options?: ClassifierExecutionOptions
) => Promise<InferenceExecutionResult>;

export interface QueueContext {
  isOnline: boolean;
  hasConsented: boolean;
  rules: string[];
  rulesVersion: number;
}

interface ActiveRun {
  commentId: string;
  epoch: number;
  controller: AbortController;
  route: Route;
  inCloudPhase: boolean;
}

export class ModerationQueue {
  private comments: Map<string, Comment> = new Map();
  private isPaused: boolean = false;
  private isProcessing: boolean = false;
  private classifier: ClassifierFn | null = null;
  private onCommentUpdated?: (comment: Comment) => void;
  private onQueueChanged?: (comments: Comment[]) => void;
  private processingTimeoutMs: number = 60000;
  private consentManager?: ConsentManager;
  private unsubscribeConsent?: () => void;

  private queueEpoch: number = 0;
  private activeRun: ActiveRun | null = null;
  private scheduledTimer: ReturnType<typeof setTimeout> | null = null;

  private context: QueueContext = {
    isOnline: true,
    hasConsented: false,
    rules: [],
    rulesVersion: 1
  };

  constructor(options?: {
    classifier?: ClassifierFn;
    onCommentUpdated?: (comment: Comment) => void;
    onQueueChanged?: (comments: Comment[]) => void;
    timeoutMs?: number;
    initialContext?: Partial<QueueContext>;
    consentManager?: ConsentManager;
  }) {
    if (options?.classifier) this.classifier = options.classifier;
    if (options?.onCommentUpdated) this.onCommentUpdated = options.onCommentUpdated;
    if (options?.onQueueChanged) this.onQueueChanged = options.onQueueChanged;
    if (options?.timeoutMs) this.processingTimeoutMs = options.timeoutMs;
    if (options?.consentManager) this.consentManager = options.consentManager;
    if (options?.initialContext) {
      this.context = { ...this.context, ...options.initialContext };
    }

    if (this.consentManager) {
      if (options?.initialContext?.hasConsented !== undefined) {
        this.consentManager.setConsent(options.initialContext.hasConsented);
      }
      this.context.hasConsented = this.consentManager.hasConsented();
      this.unsubscribeConsent = this.consentManager.subscribe((consented) => {
        const prevConsent = this.context.hasConsented;
        this.context = { ...this.context, hasConsented: consented };
        if (prevConsent && !consented) {
          this.handleConsentRevoked();
        }
      });
    }
  }

  public dispose(): void {
    this.invalidateInFlightWork();
    if (this.unsubscribeConsent) {
      this.unsubscribeConsent();
      this.unsubscribeConsent = undefined;
    }
  }

  public setClassifier(classifier: ClassifierFn): void {
    this.classifier = classifier;
  }

  public getContext(): QueueContext {
    return {
      ...this.context,
      hasConsented: this.isConsentedNow()
    };
  }

  private isConsentedNow(): boolean {
    return this.consentManager ? this.consentManager.hasConsented() : this.context.hasConsented;
  }

  public updateContext(partial: Partial<QueueContext>): void {
    const prevConsent = this.isConsentedNow();
    const prevOnline = this.context.isOnline;

    if (partial.hasConsented !== undefined && this.consentManager) {
      // Setting ConsentManager notifies subscriber synchronously when changed
      this.context = { ...this.context, ...partial, hasConsented: partial.hasConsented };
      this.consentManager.setConsent(partial.hasConsented);
    } else {
      this.context = { ...this.context, ...partial };
      if (prevConsent && !this.context.hasConsented) {
        this.handleConsentRevoked();
      }
    }

    // Re-evaluate waiting items when online
    if (!prevOnline && this.context.isOnline) {
      let changed = false;
      for (const [id, comment] of this.comments.entries()) {
        if (comment.status === 'waiting_network') {
          const updated: Comment = {
            ...comment,
            status: 'queued',
            routeReason: undefined
          };
          this.comments.set(id, updated);
          if (this.onCommentUpdated) this.onCommentUpdated(updated);
          changed = true;
        }
      }
      if (changed) {
        this.notifyQueueChange();
      }
      this.processQueue();
    }
  }

  private handleConsentRevoked(): void {
    let changed = false;

    // 1. Cancel any queued or waiting items that require cloud inference
    for (const [id, comment] of this.comments.entries()) {
      const wouldRequireCloud =
        comment.route === 'only_cloud' ||
        determineRoutingAction({
          text: comment.text,
          isOnline: true,
          hasConsented: false
        }) === 'manual';

      if ((comment.status === 'queued' || comment.status === 'waiting_network') && wouldRequireCloud) {
        const updated: Comment = {
          ...comment,
          status: 'needs_review',
          route: 'manual',
          routeReason: 'Cloud consent revoked; routed to manual review.'
        };
        this.comments.set(id, updated);
        if (this.onCommentUpdated) this.onCommentUpdated(updated);
        changed = true;
      }
    }

    // 2. Abort active cloud attempt (or cloud retry) and invalidate its late write
    if (this.activeRun && (this.activeRun.route === 'only_cloud' || this.activeRun.inCloudPhase)) {
      const running = this.comments.get(this.activeRun.commentId);
      if (!this.activeRun.controller.signal.aborted) {
        this.activeRun.controller.abort(new Error('consent_revoked: Cloud consent was revoked.'));
      }
      this.queueEpoch++;

      if (
        running &&
        running.status !== 'approved' &&
        running.status !== 'removed' &&
        running.humanLabel === undefined
      ) {
        const cancelled: Comment = {
          ...running,
          status: 'needs_review',
          route: 'manual',
          routeReason: 'Cloud consent revoked; in-flight cloud check discarded.'
        };
        this.comments.set(cancelled.id, cancelled);
        if (this.onCommentUpdated) this.onCommentUpdated(cancelled);
        changed = true;
      }
    }

    if (changed) {
      this.notifyQueueChange();
    }
  }

  private clearScheduledTimer(): void {
    if (this.scheduledTimer !== null) {
      clearTimeout(this.scheduledTimer);
      this.scheduledTimer = null;
    }
  }

  private scheduleNext(delayMs: number = 10): void {
    this.clearScheduledTimer();
    if (this.isPaused) return;
    this.scheduledTimer = setTimeout(() => {
      this.scheduledTimer = null;
      void this.processQueue();
    }, delayMs);
  }

  private invalidateInFlightWork(): void {
    this.queueEpoch++;
    this.clearScheduledTimer();
    if (this.activeRun) {
      if (!this.activeRun.controller.signal.aborted) {
        this.activeRun.controller.abort(new Error('queue_cancelled: Queue operation cancelled.'));
      }
      this.activeRun = null;
    }
    this.isProcessing = false;
  }

  public loadComments(comments: Comment[]): void {
    this.invalidateInFlightWork();
    this.comments.clear();
    for (const comment of comments) {
      // Guardrail: upon loading/reload, any comment in 'running' state resets to 'queued'
      if (comment.status === 'running') {
        this.comments.set(comment.id, {
          ...comment,
          status: 'queued'
        });
      } else {
        this.comments.set(comment.id, { ...comment });
      }
    }
    this.notifyQueueChange();

    // Immediately kick off processing on load so queue doesn't stall after page reload
    if (!this.isPaused) {
      void this.processQueue();
    }
  }

  public addComments(newComments: Comment[]): void {
    for (const c of newComments) {
      this.comments.set(c.id, { ...c, rulesVersion: this.context.rulesVersion });
    }
    this.notifyQueueChange();
    void this.processQueue();
  }

  public updateComment(updated: Comment): void {
    if (!this.comments.has(updated.id)) return;
    this.comments.set(updated.id, { ...updated });
    if (this.onCommentUpdated) this.onCommentUpdated(updated);
    this.notifyQueueChange();
  }

  /**
   * Deletes a single item from the queue. If that item has in-flight inference,
   * aborts its request and bumps queueEpoch so late completions cannot reinsert it.
   */
  public deleteComment(id: string): boolean {
    const existed = this.comments.delete(id);
    if (this.activeRun?.commentId === id) {
      this.invalidateInFlightWork();
      if (!this.isPaused) {
        this.scheduleNext(10);
      }
    }
    if (existed) {
      this.notifyQueueChange();
    }
    return existed;
  }

  /**
   * Merges only named fields into the current comment (explanation only;
   * or modelLabel, source, latency, routeReason, errorCode) and NEVER touches status or humanLabel.
   * Does nothing if the comment was deleted, queue was cleared, or consent was revoked for cloud output.
   */
  public mergeCommentFields(
    id: string,
    fields: Partial<Pick<Comment, 'explanation' | 'modelLabel' | 'source' | 'latencyMs' | 'routeReason' | 'errorCode'>>
  ): Comment | undefined {
    const current = this.comments.get(id);
    if (!current) {
      return undefined;
    }

    if (fields.source === 'in_cloud' && !this.isConsentedNow()) {
      return current;
    }

    const merged: Comment = {
      ...current,
      ...fields,
      // Strictly guarantee that status and humanLabel are never overwritten by late results
      status: current.status,
      humanLabel: current.humanLabel
    };

    this.comments.set(id, merged);
    if (this.onCommentUpdated) this.onCommentUpdated(merged);
    this.notifyQueueChange();
    return merged;
  }

  public getComments(): Comment[] {
    return Array.from(this.comments.values());
  }

  public getComment(id: string): Comment | undefined {
    return this.comments.get(id);
  }

  public pause(): void {
    this.isPaused = true;
    this.clearScheduledTimer();
  }

  public resume(): void {
    this.isPaused = false;
    void this.processQueue();
  }

  public isQueuePaused(): boolean {
    return this.isPaused;
  }

  /**
   * Returns whether the queue is currently executing inference.
   */
  public isBusy(): boolean {
    return this.isProcessing;
  }

  public retryFailed(): void {
    let updated = false;
    for (const [id, comment] of this.comments.entries()) {
      if (comment.status === 'failed') {
        const retried: Comment = {
          ...comment,
          status: 'queued',
          errorCode: undefined
        };
        this.comments.set(id, retried);
        if (this.onCommentUpdated) this.onCommentUpdated(retried);
        updated = true;
      }
    }
    if (updated) {
      this.notifyQueueChange();
      void this.processQueue();
    }
  }

  public reRunUnreviewed(): void {
    // Abort any running unreviewed item first so stale inference cannot overwrite the reset
    if (this.activeRun) {
      const running = this.comments.get(this.activeRun.commentId);
      const isReviewed =
        running &&
        (running.status === 'approved' || running.status === 'removed' || running.humanLabel !== undefined);
      if (!isReviewed) {
        this.invalidateInFlightWork();
      }
    }

    let updated = false;
    for (const [id, comment] of this.comments.entries()) {
      // An item with a humanLabel or approved/removed status counts as reviewed: skip it!
      if (comment.status === 'approved' || comment.status === 'removed' || comment.humanLabel !== undefined) {
        continue;
      }

      const retried: Comment = {
        ...comment,
        status: 'queued',
        modelLabel: undefined,
        errorCode: undefined,
        rulesVersion: this.context.rulesVersion
      };
      this.comments.set(id, retried);
      if (this.onCommentUpdated) this.onCommentUpdated(retried);
      updated = true;
    }
    if (updated) {
      this.notifyQueueChange();
      void this.processQueue();
    }
  }

  public makeHumanDecision(id: string, decision: 'approved' | 'removed', humanLabel?: Comment['humanLabel']): void {
    const existing = this.comments.get(id);
    if (!existing) return;

    const updated: Comment = {
      ...existing,
      status: decision,
      humanLabel:
        humanLabel !== undefined
          ? humanLabel
          : existing.humanLabel || (existing.modelLabel !== 'invalid' ? existing.modelLabel : undefined),
      explanation: existing.explanation // Guarantee explanation is never wiped on decision
    };

    this.comments.set(id, updated);
    if (this.onCommentUpdated) this.onCommentUpdated(updated);
    this.notifyQueueChange();
  }

  public relabelHumanDecision(id: string, newLabel: NonNullable<Comment['humanLabel']>): void {
    const existing = this.comments.get(id);
    if (!existing) return;

    const updated: Comment = {
      ...existing,
      humanLabel: newLabel
    };

    this.comments.set(id, updated);
    if (this.onCommentUpdated) this.onCommentUpdated(updated);
    this.notifyQueueChange();
  }

  public clearAll(): void {
    this.invalidateInFlightWork();
    this.comments.clear();
    this.notifyQueueChange();
  }

  private hasActiveHumanDecision(comment: Comment | undefined): boolean {
    return Boolean(
      comment &&
        (comment.status === 'approved' || comment.status === 'removed' || comment.humanLabel !== undefined)
    );
  }

  /**
   * Serial processor ensuring at most one inference call runs at a time,
   * protected against clearAll/delete races and asynchronous consent revocation.
   */
  public async processQueue(): Promise<void> {
    if (this.isPaused || this.isProcessing || !this.classifier) {
      return;
    }

    const nextItem = this.findNextQueuedComment();
    if (!nextItem) {
      return;
    }

    const consentedAtStart = this.isConsentedNow();

    // Step 1: Pure routing evaluation
    const route = determineRoutingAction({
      text: nextItem.text,
      isOnline: this.context.isOnline,
      hasConsented: consentedAtStart
    });

    // Row 2: wait if offline and consented
    if (route === 'wait') {
      const waiting: Comment = {
        ...nextItem,
        status: 'waiting_network',
        route: 'wait',
        routeReason: 'Waiting for network connection'
      };
      this.comments.set(waiting.id, waiting);
      if (this.onCommentUpdated) this.onCommentUpdated(waiting);
      this.notifyQueueChange();
      this.scheduleNext(10);
      return;
    }

    // Manual review (e.g. Hindi or long text with consent off)
    if (route === 'manual') {
      const manualItem: Comment = {
        ...nextItem,
        status: 'needs_review',
        route: 'manual',
        routeReason: 'Requires manual review (Devanagari text or cloud consent off)'
      };
      this.comments.set(manualItem.id, manualItem);
      if (this.onCommentUpdated) this.onCommentUpdated(manualItem);
      this.notifyQueueChange();
      this.scheduleNext(10);
      return;
    }

    // Guard against cloud call if consent turned false right before execution
    if (route === 'only_cloud' && !this.isConsentedNow()) {
      const manualItem: Comment = {
        ...nextItem,
        status: 'needs_review',
        route: 'manual',
        routeReason: 'Cloud consent revoked; routed to manual review.'
      };
      this.comments.set(manualItem.id, manualItem);
      if (this.onCommentUpdated) this.onCommentUpdated(manualItem);
      this.notifyQueueChange();
      this.scheduleNext(10);
      return;
    }

    // Inference is needed (prefer_device, only_device, only_cloud)
    this.isProcessing = true;
    const runEpoch = this.queueEpoch;
    const controller = new AbortController();
    const runRecord: ActiveRun = {
      commentId: nextItem.id,
      epoch: runEpoch,
      controller,
      route,
      inCloudPhase: route === 'only_cloud'
    };
    this.activeRun = runRecord;

    const runningItem: Comment = {
      ...nextItem,
      status: 'running',
      route,
      attempts: nextItem.attempts + 1
    };
    this.comments.set(runningItem.id, runningItem);
    if (this.onCommentUpdated) this.onCommentUpdated(runningItem);
    this.notifyQueueChange();

    try {
      let result = await this.executeWithTimeout(runningItem, route, controller.signal);

      // Abort / Clear / Delete guard after first await
      if (runEpoch !== this.queueEpoch || !this.comments.has(runningItem.id)) {
        return;
      }

      // Strict post-response consent verification before any retry or commit
      if (result.source === 'in_cloud' && !this.isConsentedNow()) {
        const current = this.comments.get(runningItem.id);
        if (!current) return;

        const revokedUpdate: Comment = this.hasActiveHumanDecision(current)
          ? { ...current }
          : {
              ...current,
              status: 'needs_review',
              route: 'manual',
              routeReason: 'Cloud consent revoked; cloud response discarded.'
            };
        this.comments.set(revokedUpdate.id, revokedUpdate);
        if (this.onCommentUpdated) this.onCommentUpdated(revokedUpdate);
        return;
      }

      // Row 5: One-time cloud retry if unsure or invalid from on_device
      if (
        (result.modelLabel === 'invalid' || result.modelLabel === 'unsure') &&
        result.source === 'on_device' &&
        this.isConsentedNow() &&
        this.context.isOnline &&
        !controller.signal.aborted &&
        runningItem.attempts === 1
      ) {
        runRecord.inCloudPhase = true;
        try {
          const retryResult = await this.executeWithTimeout(runningItem, 'only_cloud', controller.signal);

          if (runEpoch !== this.queueEpoch || !this.comments.has(runningItem.id)) {
            return;
          }

          // Re-verify consent immediately after async cloud retry completes
          if (retryResult.source === 'in_cloud' && !this.isConsentedNow()) {
            // Discard retryResult; keep local unsure/invalid result instead of cloud data
          } else {
            result = {
              ...retryResult,
              latencyMs: result.latencyMs + retryResult.latencyMs
            };
          }
        } catch {
          if (runEpoch !== this.queueEpoch || !this.comments.has(runningItem.id)) {
            return;
          }
          // Preserve initial on_device result if cloud retry failed/aborted
        }
      }

      // Re-verify epoch and existence immediately before saving
      const current = this.comments.get(runningItem.id);
      if (!current || runEpoch !== this.queueEpoch) {
        return;
      }

      // Final fail-closed cloud consent check before persistence
      if (result.source === 'in_cloud' && !this.isConsentedNow()) {
        if (!this.hasActiveHumanDecision(current)) {
          const revokedUpdate: Comment = {
            ...current,
            status: 'needs_review',
            route: 'manual',
            routeReason: 'Cloud consent revoked; cloud response discarded.'
          };
          this.comments.set(revokedUpdate.id, revokedUpdate);
          if (this.onCommentUpdated) this.onCommentUpdated(revokedUpdate);
        }
        return;
      }

      if (this.hasActiveHumanDecision(current)) {
        // Human made a decision while inference was in flight: preserve decision & humanLabel
        const finalStatus: Status =
          current.status === 'approved' || current.status === 'removed'
            ? current.status
            : (result.errorCode ? 'failed' : 'needs_review');

        const merged: Comment = {
          ...current,
          status: finalStatus,
          modelLabel: result.modelLabel,
          source: result.source,
          latencyMs: result.latencyMs,
          errorCode: result.errorCode,
          explanation: current.explanation || runningItem.explanation
        };
        this.comments.set(merged.id, merged);
        if (this.onCommentUpdated) this.onCommentUpdated(merged);
      } else {
        const finalStatus: Status = result.errorCode ? 'failed' : 'needs_review';
        const finished: Comment = {
          ...current,
          status: finalStatus,
          route: current.route,
          modelLabel: result.modelLabel,
          source: result.source,
          latencyMs: result.latencyMs,
          errorCode: result.errorCode,
          explanation: current.explanation || runningItem.explanation
        };
        this.comments.set(finished.id, finished);
        if (this.onCommentUpdated) this.onCommentUpdated(finished);
      }
    } catch (err: unknown) {
      const current = this.comments.get(runningItem.id);
      if (!current || runEpoch !== this.queueEpoch) {
        // Queue was cleared, re-run, cancelled, or item was deleted: never reinsert or overwrite
        return;
      }

      const errorMsg = err instanceof Error ? err.message : String(err);
      const isConsentAbort =
        !this.isConsentedNow() &&
        (runRecord.route === 'only_cloud' || runRecord.inCloudPhase || errorMsg.includes('consent_revoked'));

      if (isConsentAbort) {
        if (!this.hasActiveHumanDecision(current)) {
          const cancelled: Comment = {
            ...current,
            status: 'needs_review',
            route: 'manual',
            routeReason: 'Cloud consent revoked; in-flight cloud check discarded.'
          };
          this.comments.set(cancelled.id, cancelled);
          if (this.onCommentUpdated) this.onCommentUpdated(cancelled);
        }
        return;
      }

      const finalStatus: Status =
        current.status === 'approved' || current.status === 'removed'
          ? current.status
          : 'failed';

      const failed: Comment = {
        ...current,
        status: finalStatus,
        source: runRecord.inCloudPhase ? 'in_cloud' : 'on_device',
        latencyMs: 0,
        errorCode: errorMsg,
        explanation: current.explanation
      };
      this.comments.set(failed.id, failed);
      if (this.onCommentUpdated) this.onCommentUpdated(failed);
    } finally {
      if (this.activeRun === runRecord) {
        this.activeRun = null;
        this.isProcessing = false;
      }
      this.notifyQueueChange();

      // Continue to next item in queue if not paused and no other run owns processing
      if (!this.isPaused && !this.isProcessing) {
        this.scheduleNext(10);
      }
    }
  }

  private findNextQueuedComment(): Comment | undefined {
    for (const comment of this.comments.values()) {
      if (comment.status === 'queued') {
        return comment;
      }
    }
    return undefined;
  }

  private executeWithTimeout(
    comment: Comment,
    route: Route,
    signal: AbortSignal
  ): Promise<InferenceExecutionResult> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        const reason = signal.reason instanceof Error ? signal.reason : new Error('Request aborted');
        reject(reason);
        return;
      }

      let isSettled = false;

      const onAbort = () => {
        if (!isSettled) {
          isSettled = true;
          clearTimeout(timer);
          const reason = signal.reason instanceof Error ? signal.reason : new Error('Request aborted');
          reject(reason);
        }
      };

      signal.addEventListener('abort', onAbort, { once: true });

      const timer = setTimeout(() => {
        if (!isSettled) {
          isSettled = true;
          signal.removeEventListener('abort', onAbort);
          reject(new Error('Inference timeout exceeded 60s.'));
        }
      }, this.processingTimeoutMs);

      const snapshotConsent = this.isConsentedNow();

      try {
        this.classifier!(comment, route, snapshotConsent, this.context.rules, {
          signal,
          isConsented: () => this.isConsentedNow()
        })
          .then((res) => {
            if (!isSettled) {
              isSettled = true;
              clearTimeout(timer);
              signal.removeEventListener('abort', onAbort);
              resolve(res);
            }
          })
          .catch((err) => {
            if (!isSettled) {
              isSettled = true;
              clearTimeout(timer);
              signal.removeEventListener('abort', onAbort);
              reject(err);
            }
          });
      } catch (syncErr) {
        if (!isSettled) {
          isSettled = true;
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          reject(syncErr);
        }
      }
    });
  }

  private notifyQueueChange(): void {
    if (this.onQueueChanged) {
      this.onQueueChanged(Array.from(this.comments.values()));
    }
  }
}

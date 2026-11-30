import { Comment, ModelLabel, Route, Source, Status } from './types';
import { determineRoutingAction } from './routing';

export interface InferenceExecutionResult {
  modelLabel: ModelLabel;
  source: Source;
  latencyMs: number;
  errorCode?: string;
}

export type ClassifierFn = (
  comment: Comment,
  route: Route,
  hasConsented: boolean,
  rules: string[]
) => Promise<InferenceExecutionResult>;

export interface QueueContext {
  isOnline: boolean;
  hasConsented: boolean;
  rules: string[];
  rulesVersion: number;
}

export class ModerationQueue {
  private comments: Map<string, Comment> = new Map();
  private isPaused: boolean = false;
  private isProcessing: boolean = false;
  private classifier: ClassifierFn | null = null;
  private onCommentUpdated?: (comment: Comment) => void;
  private onQueueChanged?: (comments: Comment[]) => void;
  private processingTimeoutMs: number = 60000;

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
  }) {
    if (options?.classifier) this.classifier = options.classifier;
    if (options?.onCommentUpdated) this.onCommentUpdated = options.onCommentUpdated;
    if (options?.onQueueChanged) this.onQueueChanged = options.onQueueChanged;
    if (options?.timeoutMs) this.processingTimeoutMs = options.timeoutMs;
    if (options?.initialContext) {
      this.context = { ...this.context, ...options.initialContext };
    }
  }

  public setClassifier(classifier: ClassifierFn): void {
    this.classifier = classifier;
  }

  public getContext(): QueueContext {
    return { ...this.context };
  }

  public updateContext(partial: Partial<QueueContext>): void {
    const prevConsent = this.context.hasConsented;
    const prevOnline = this.context.isOnline;

    this.context = { ...this.context, ...partial };

    // Section 9: "Revoking stops queued cloud work."
    if (prevConsent && !this.context.hasConsented) {
      for (const [id, comment] of this.comments.entries()) {
        if (comment.status === 'queued' && comment.route === 'only_cloud') {
          const updated: Comment = {
            ...comment,
            status: 'needs_review',
            route: 'manual',
            routeReason: 'Cloud consent revoked; routed to manual review.'
          };
          this.comments.set(id, updated);
          if (this.onCommentUpdated) this.onCommentUpdated(updated);
        }
      }
      this.notifyQueueChange();
    }

    // Section 8: "Re-evaluate waiting items when online."
    if (!prevOnline && this.context.isOnline) {
      for (const [id, comment] of this.comments.entries()) {
        if (comment.status === 'waiting_network') {
          const updated: Comment = {
            ...comment,
            status: 'queued',
            routeReason: undefined
          };
          this.comments.set(id, updated);
          if (this.onCommentUpdated) this.onCommentUpdated(updated);
        }
      }
      this.notifyQueueChange();
      this.processQueue();
    }
  }

  public loadComments(comments: Comment[]): void {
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
      this.processQueue();
    }
  }

  public addComments(newComments: Comment[]): void {
    for (const c of newComments) {
      this.comments.set(c.id, { ...c, rulesVersion: this.context.rulesVersion });
    }
    this.notifyQueueChange();
    this.processQueue();
  }

  public updateComment(updated: Comment): void {
    this.comments.set(updated.id, { ...updated });
    if (this.onCommentUpdated) this.onCommentUpdated(updated);
    this.notifyQueueChange();
  }

  /**
   * Section 1.3: Merges only named fields into the current comment (explanation only;
   * or modelLabel, source, latency, routeReason, errorCode) and NEVER touches status or humanLabel.
   * Does nothing if the comment was deleted or queue was cleared.
   */
  public mergeCommentFields(
    id: string,
    fields: Partial<Pick<Comment, 'explanation' | 'modelLabel' | 'source' | 'latencyMs' | 'routeReason' | 'errorCode'>>
  ): Comment | undefined {
    const current = this.comments.get(id);
    if (!current) {
      return undefined;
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
  }

  public resume(): void {
    this.isPaused = false;
    this.processQueue();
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
      this.processQueue();
    }
  }

  public reRunUnreviewed(): void {
    let updated = false;
    for (const [id, comment] of this.comments.entries()) {
      // An item with a humanLabel or approved/removed status counts as reviewed: skip it!
      // Never clear humanLabel automatically.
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
      this.processQueue();
    }
  }

  public makeHumanDecision(id: string, decision: 'approved' | 'removed', humanLabel?: Comment['humanLabel']): void {
    const existing = this.comments.get(id);
    if (!existing) return;

    const updated: Comment = {
      ...existing,
      status: decision,
      humanLabel: humanLabel !== undefined ? humanLabel : existing.humanLabel || (existing.modelLabel !== 'invalid' ? existing.modelLabel : undefined),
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
    this.comments.clear();
    this.notifyQueueChange();
  }

  /**
   * Serial processor ensuring exactly one item is evaluated at a time.
   */
  public async processQueue(): Promise<void> {
    if (this.isPaused || this.isProcessing || !this.classifier) {
      return;
    }

    const nextItem = this.findNextQueuedComment();
    if (!nextItem) {
      return;
    }

    // Step 1: Pure routing evaluation
    const route = determineRoutingAction({
      text: nextItem.text,
      isOnline: this.context.isOnline,
      hasConsented: this.context.hasConsented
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
      setTimeout(() => this.processQueue(), 10);
      return;
    }

    // Manual review (e.g. Hindi with consent off)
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
      setTimeout(() => this.processQueue(), 10);
      return;
    }

    // Inference is needed (prefer_device, only_device, only_cloud)
    this.isProcessing = true;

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
      let result = await this.executeWithTimeout(runningItem, route);

      // Row 5: One-time cloud retry if unsure or invalid from on_device
      if (
        (result.modelLabel === 'invalid' || result.modelLabel === 'unsure') &&
        result.source === 'on_device' &&
        this.context.hasConsented &&
        this.context.isOnline &&
        runningItem.attempts === 1
      ) {
        // Retry once in cloud
        try {
          const retryResult = await this.executeWithTimeout(runningItem, 'only_cloud');
          result = {
            ...retryResult,
            latencyMs: result.latencyMs + retryResult.latencyMs
          };
        } catch {
          // If retry fails, preserve initial result and transition to needs_review/failed
        }
      }

      // Check if human decision or relabel was made while inference was in flight
      const current = this.comments.get(runningItem.id);
      if (current && (current.status === 'approved' || current.status === 'removed' || current.humanLabel !== undefined)) {
        // Human made a decision: preserve decision status if approved/removed, or move running -> needs_review!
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
        // Standard transition to needs_review or failed
        const finalStatus: Status = result.errorCode ? 'failed' : 'needs_review';
        const finished: Comment = {
          ...runningItem,
          status: finalStatus,
          modelLabel: result.modelLabel,
          source: result.source,
          latencyMs: result.latencyMs,
          errorCode: result.errorCode,
          explanation: current?.explanation || runningItem.explanation
        };
        this.comments.set(finished.id, finished);
        if (this.onCommentUpdated) this.onCommentUpdated(finished);
      }
    } catch (err: unknown) {
      const current = this.comments.get(runningItem.id);
      if (current) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        const finalStatus: Status =
          current.status === 'approved' || current.status === 'removed'
            ? current.status
            : 'failed';

        const failed: Comment = {
          ...runningItem,
          status: finalStatus,
          source: route === 'only_cloud' ? 'in_cloud' : 'on_device',
          latencyMs: 0,
          errorCode: errorMsg,
          explanation: current.explanation
        };
        this.comments.set(failed.id, failed);
        if (this.onCommentUpdated) this.onCommentUpdated(failed);
      }
    } finally {
      this.isProcessing = false;
      this.notifyQueueChange();

      // Continue to next item in queue if not paused
      if (!this.isPaused) {
        setTimeout(() => this.processQueue(), 10);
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

  private executeWithTimeout(comment: Comment, route: Route): Promise<InferenceExecutionResult> {
    return new Promise((resolve, reject) => {
      let isSettled = false;

      const timer = setTimeout(() => {
        if (!isSettled) {
          isSettled = true;
          reject(new Error('Inference timeout exceeded 60s.'));
        }
      }, this.processingTimeoutMs);

      this.classifier!(comment, route, this.context.hasConsented, this.context.rules)
        .then((res) => {
          if (!isSettled) {
            isSettled = true;
            clearTimeout(timer);
            resolve(res);
          }
        })
        .catch((err) => {
          if (!isSettled) {
            isSettled = true;
            clearTimeout(timer);
            reject(err);
          }
        });
    });
  }

  private notifyQueueChange(): void {
    if (this.onQueueChanged) {
      this.onQueueChanged(Array.from(this.comments.values()));
    }
  }
}

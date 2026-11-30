import { describe, it, expect, vi } from 'vitest';
import { ModerationQueue } from './queue';
import { ConsentManager } from './consent';
import { Comment, Route } from './types';

function createMockComment(id: string, text: string = 'Test comment', status: Comment['status'] = 'queued'): Comment {
  return {
    id,
    text,
    status,
    attempts: 0,
    rulesVersion: 1,
    createdAt: Date.now()
  };
}

describe('ModerationQueue', () => {
  it('processes queued comments serially one at a time', async () => {
    const executedIds: string[] = [];
    let concurrentCount = 0;
    let maxConcurrency = 0;

    const mockClassifier = vi.fn().mockImplementation(async (c: Comment) => {
      concurrentCount++;
      maxConcurrency = Math.max(maxConcurrency, concurrentCount);
      await new Promise((r) => setTimeout(r, 20));
      executedIds.push(c.id);
      concurrentCount--;
      return {
        modelLabel: 'ok',
        source: 'on_device',
        latencyMs: 20
      };
    });

    const queue = new ModerationQueue({
      classifier: mockClassifier,
      initialContext: { isOnline: true, hasConsented: false }
    });

    queue.addComments([
      createMockComment('1', 'Comment 1'),
      createMockComment('2', 'Comment 2'),
      createMockComment('3', 'Comment 3')
    ]);

    await new Promise((r) => setTimeout(r, 150));

    expect(executedIds).toEqual(['1', '2', '3']);
    expect(maxConcurrency).toBe(1); // strictly serial
    expect(queue.getComment('1')?.status).toBe('needs_review');
    expect(queue.getComment('1')?.modelLabel).toBe('ok');
  });

  it('pauses and resumes queue processing', async () => {
    let processed = 0;
    const mockClassifier = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 10));
      processed++;
      return {
        modelLabel: 'ok',
        source: 'on_device',
        latencyMs: 10
      };
    });

    const queue = new ModerationQueue({
      classifier: mockClassifier,
      initialContext: { isOnline: true, hasConsented: false }
    });
    queue.pause();

    queue.addComments([createMockComment('1'), createMockComment('2')]);

    await new Promise((r) => setTimeout(r, 40));
    expect(processed).toBe(0);
    expect(queue.getComment('1')?.status).toBe('queued');

    // Resume
    queue.resume();
    await new Promise((r) => setTimeout(r, 100));
    expect(processed).toBe(2);
    expect(queue.getComment('1')?.status).toBe('needs_review');
    expect(queue.getComment('2')?.status).toBe('needs_review');
  });

  it('recovers running comments back to queued on loadComments (reload recovery)', () => {
    const queue = new ModerationQueue();

    const commentsWithRunning: Comment[] = [
      createMockComment('1', 'Finished', 'needs_review'),
      createMockComment('2', 'Was interrupted mid-inference', 'running'),
      createMockComment('3', 'Still pending', 'queued')
    ];

    queue.loadComments(commentsWithRunning);

    const recovered = queue.getComments();
    expect(recovered.find((c) => c.id === '1')?.status).toBe('needs_review');
    expect(recovered.find((c) => c.id === '2')?.status).toBe('queued'); // recovered!
    expect(recovered.find((c) => c.id === '3')?.status).toBe('queued');
  });

  it('preserves human decisions when late inference arrives (stale result protection)', async () => {
    let resolveInference: (val: any) => void;
    const inferencePromise = new Promise((resolve) => {
      resolveInference = resolve;
    });

    const mockClassifier = vi.fn().mockImplementation(() => inferencePromise);
    const queue = new ModerationQueue({
      classifier: mockClassifier,
      initialContext: { isOnline: true, hasConsented: false }
    });

    queue.addComments([createMockComment('1', 'Borderline comment')]);

    await new Promise((r) => setTimeout(r, 10));
    expect(queue.getComment('1')?.status).toBe('running');

    // Human makes a decision before inference finishes
    queue.makeHumanDecision('1', 'removed', 'insult');
    expect(queue.getComment('1')?.status).toBe('removed');
    expect(queue.getComment('1')?.humanLabel).toBe('insult');

    // Late inference completes
    resolveInference!({
      modelLabel: 'ok',
      source: 'on_device',
      latencyMs: 50
    });

    await new Promise((r) => setTimeout(r, 30));

    // The human decision MUST be preserved!
    const finalComment = queue.getComment('1')!;
    expect(finalComment.status).toBe('removed');
    expect(finalComment.humanLabel).toBe('insult');
    expect(finalComment.modelLabel).toBe('ok');
  });

  describe('Routing & Consent Gate Tests', () => {
    it('consent off sends Hindi directly to manual without cloud inference', async () => {
      const mockClassifier = vi.fn();
      const queue = new ModerationQueue({
        classifier: mockClassifier,
        initialContext: { isOnline: true, hasConsented: false }
      });

      // Hindi comment (Devanagari)
      queue.addComments([createMockComment('h1', 'यह एक परीक्षण टिप्पणी है')]);

      await new Promise((r) => setTimeout(r, 50));

      // With consent off, Hindi must NOT be sent to classifier
      expect(mockClassifier).not.toHaveBeenCalled();
      const comment = queue.getComment('h1')!;
      expect(comment.status).toBe('needs_review');
      expect(comment.route).toBe('manual');
    });

    it('consent on routes Hindi to only_cloud', async () => {
      let executedRoute: Route | null = null;
      const mockClassifier = vi.fn().mockImplementation(async (_comment: Comment, route: Route) => {
        executedRoute = route;
        return {
          modelLabel: 'ok',
          source: 'in_cloud',
          latencyMs: 120
        };
      });

      const queue = new ModerationQueue({
        classifier: mockClassifier,
        initialContext: { isOnline: true, hasConsented: true }
      });

      queue.addComments([createMockComment('h2', 'नमस्ते दुनिया')]);

      await new Promise((r) => setTimeout(r, 50));

      expect(mockClassifier).toHaveBeenCalled();
      expect(executedRoute).toBe('only_cloud');
      const comment = queue.getComment('h2')!;
      expect(comment.status).toBe('needs_review');
      expect(comment.source).toBe('in_cloud');
    });

    it('revoking consent stops queued cloud work', () => {
      const queue = new ModerationQueue({
        initialContext: { isOnline: true, hasConsented: true }
      });

      const queuedCloudItem: Comment = {
        ...createMockComment('c1', 'Hindi text'),
        status: 'queued',
        route: 'only_cloud'
      };
      queue.loadComments([queuedCloudItem]);

      // Revoke consent
      queue.updateContext({ hasConsented: false });

      const item = queue.getComment('c1')!;
      expect(item.status).toBe('needs_review');
      expect(item.route).toBe('manual');
    });

    it('offline item waits for network and re-evaluates when online', async () => {
      const mockClassifier = vi.fn().mockImplementation(async () => ({
        modelLabel: 'ok',
        source: 'in_cloud',
        latencyMs: 100
      }));

      const queue = new ModerationQueue({
        classifier: mockClassifier,
        initialContext: { isOnline: false, hasConsented: true }
      });

      // Hindi comment while offline + consented -> status waiting_network
      queue.addComments([createMockComment('off1', 'नमस्ते')]);
      await new Promise((r) => setTimeout(r, 30));

      expect(queue.getComment('off1')?.status).toBe('waiting_network');

      // Now network comes online
      queue.updateContext({ isOnline: true });
      await new Promise((r) => setTimeout(r, 60));

      expect(mockClassifier).toHaveBeenCalled();
      expect(queue.getComment('off1')?.status).toBe('needs_review');
    });

    it('a rule changes a verdict from ok to rule_break', async () => {
      // Mock classifier simulating rule evaluation:
      // If rules mention 'telegram', comments with 't.me' are classified as 'rule_break'; otherwise 'ok'
      const mockClassifier = vi.fn().mockImplementation(async (comment: Comment) => {
        const hasRule = comment.rulesVersion > 1;
        if (hasRule && comment.text.includes('t.me')) {
          return { modelLabel: 'rule_break', source: 'on_device', latencyMs: 20 };
        }
        return { modelLabel: 'ok', source: 'on_device', latencyMs: 20 };
      });

      // 1. Initial queue with v1 (no rules)
      const queue = new ModerationQueue({
        classifier: mockClassifier,
        initialContext: { rulesVersion: 1 }
      });

      queue.addComments([createMockComment('t1', 'Discussions at t.me/dev_group')]);
      await new Promise((r) => setTimeout(r, 40));

      // With v1 (no rules), verdict is ok
      expect(queue.getComment('t1')?.modelLabel).toBe('ok');

      // 2. Add rule and bump version to v2
      queue.updateContext({ rulesVersion: 2, rules: ['No telegram links'] });
      queue.reRunUnreviewed();
      await new Promise((r) => setTimeout(r, 60));

      // With v2 rule in place, verdict changes to rule_break!
      expect(queue.getComment('t1')?.modelLabel).toBe('rule_break');
    });

    it('reRunUnreviewed never erases human relabels and skips items with humanLabel', async () => {
      const mockClassifier = vi.fn().mockResolvedValue({
        modelLabel: 'ok',
        source: 'on_device',
        latencyMs: 10
      });

      const queue = new ModerationQueue({ classifier: mockClassifier });
      queue.addComments([createMockComment('relabeled-1', 'This is an insult')]);
      await new Promise((r) => setTimeout(r, 40));

      // Relabel the comment to 'insult'
      queue.relabelHumanDecision('relabeled-1', 'insult');
      expect(queue.getComment('relabeled-1')?.humanLabel).toBe('insult');

      // Now run reRunUnreviewed
      queue.reRunUnreviewed();
      await new Promise((r) => setTimeout(r, 40));

      // humanLabel MUST be preserved, not wiped to undefined!
      const comment = queue.getComment('relabeled-1');
      expect(comment?.humanLabel).toBe('insult');
      expect(comment?.status).not.toBe('queued');
    });

    it('mergeCommentFields merges only named fields and never overwrites status or humanLabel (1.3)', () => {
      const queue = new ModerationQueue({ initialContext: { hasConsented: true } });
      queue.addComments([createMockComment('merge-1', 'Test comment text')]);

      // Human makes a decision to approve with humanLabel 'ok'
      queue.makeHumanDecision('merge-1', 'approved', 'ok');
      expect(queue.getComment('merge-1')?.status).toBe('approved');
      expect(queue.getComment('merge-1')?.humanLabel).toBe('ok');

      // Late Explain or Cloud check result arrives and calls mergeCommentFields
      const merged = queue.mergeCommentFields('merge-1', {
        explanation: 'Detailed explanation text (Cloud, 120ms)',
        modelLabel: 'insult',
        source: 'in_cloud',
        latencyMs: 120,
        routeReason: 'Re-checked in cloud on demand'
      });

      expect(merged).toBeDefined();
      // Status and humanLabel MUST remain approved and ok!
      expect(merged?.status).toBe('approved');
      expect(merged?.humanLabel).toBe('ok');
      expect(merged?.explanation).toBe('Detailed explanation text (Cloud, 120ms)');
      expect(merged?.modelLabel).toBe('insult');
      expect(merged?.source).toBe('in_cloud');

      // Test deleted comment / clear queue
      queue.clearAll();
      const afterClear = queue.mergeCommentFields('merge-1', { explanation: 'late' });
      expect(afterClear).toBeUndefined();
    });

    it('relabeling a queued comment does not leave it in running status after inference', async () => {
      const mockClassifier = vi.fn().mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 40));
        return { modelLabel: 'ok', source: 'on_device', latencyMs: 40 };
      });

      const queue = new ModerationQueue({ classifier: mockClassifier });
      queue.addComments([createMockComment('rel1', 'Hello world')]);

      // User relabels to 'spam' while in flight or queued
      queue.relabelHumanDecision('rel1', 'spam');

      // Wait for inference to finish
      await new Promise((r) => setTimeout(r, 80));

      const item = queue.getComment('rel1')!;
      expect(item.humanLabel).toBe('spam');
      expect(item.status).not.toBe('running');
      expect(item.status).toBe('needs_review');
    });

    it('explanations do not vanish when approving a comment', async () => {
      const mockClassifier = vi.fn().mockImplementation(async () => ({
        modelLabel: 'spam',
        source: 'on_device',
        latencyMs: 10
      }));

      const queue = new ModerationQueue({ classifier: mockClassifier });
      queue.addComments([createMockComment('exp1', 'Buy cheap meds')]);
      await new Promise((r) => setTimeout(r, 40));

      // Add explanation via updateComment
      const current = queue.getComment('exp1')!;
      queue.updateComment({ ...current, explanation: 'Advertising pharmaceutical products' });

      expect(queue.getComment('exp1')?.explanation).toBe('Advertising pharmaceutical products');

      // Now human approves
      queue.makeHumanDecision('exp1', 'approved');

      const approved = queue.getComment('exp1')!;
      expect(approved.status).toBe('approved');
      expect(approved.explanation).toBe('Advertising pharmaceutical products');
    });

    it('loadComments kicks off processing when not paused', async () => {
      const mockClassifier = vi.fn().mockImplementation(async () => ({
        modelLabel: 'ok',
        source: 'on_device',
        latencyMs: 10
      }));

      const queue = new ModerationQueue({ classifier: mockClassifier });
      queue.loadComments([createMockComment('load1', 'Test comment after page reload')]);

      await new Promise((r) => setTimeout(r, 40));
      expect(mockClassifier).toHaveBeenCalled();
      expect(queue.getComment('load1')?.status).toBe('needs_review');
    });
  });

  describe('RuleRehearsal queue-pause contract', () => {
    // These tests verify the invariant that the modal relies on:
    //   - Close/Discard with no rehearsal started must NOT resume a user-paused queue.
    //   - Close/Discard after rehearsal started must resume the queue only if it
    //     was running (not already paused by the user) before rehearsal began.

    it('a user-paused queue stays paused when no rehearsal was ever started', () => {
      const queue = new ModerationQueue({ classifier: vi.fn() });
      queue.pause(); // user pauses manually
      expect(queue.isQueuePaused()).toBe(true);

      // Simulate: modal opened, closed without starting rehearsal.
      // rehearsalDidPause = false → no resume call.
      const rehearsalDidPause = false;
      const wasPausedBeforeRehearsal = true; // irrelevant since rehearsalDidPause is false
      if (rehearsalDidPause && !wasPausedBeforeRehearsal) {
        queue.resume();
      }

      expect(queue.isQueuePaused()).toBe(true);
    });

    it('a user-paused queue stays paused after rehearsal cancel (user had it paused)', () => {
      const queue = new ModerationQueue({ classifier: vi.fn() });
      queue.pause(); // user pauses manually

      // Simulate: rehearsal starts → records wasPaused=true, rehearsalDidPause=true
      const wasPausedBeforeRehearsal = queue.isQueuePaused(); // true
      const rehearsalDidPause = true;
      queue.pause(); // rehearsal calls pause() (noop since already paused)

      // Simulate: cancel / discard
      if (rehearsalDidPause && !wasPausedBeforeRehearsal) {
        queue.resume();
      }

      expect(queue.isQueuePaused()).toBe(true);
    });

    it('a running queue is resumed after rehearsal completes', () => {
      const queue = new ModerationQueue({ classifier: vi.fn() });
      // queue is NOT paused (running)
      expect(queue.isQueuePaused()).toBe(false);

      // Simulate: rehearsal starts → records wasPaused=false, rehearsalDidPause=true
      const wasPausedBeforeRehearsal = queue.isQueuePaused(); // false
      const rehearsalDidPause = true;
      queue.pause(); // rehearsal pauses it

      expect(queue.isQueuePaused()).toBe(true);

      // Simulate: rehearsal finishes → resume only if rehearsal paused it and it wasn't user-paused
      if (rehearsalDidPause && !wasPausedBeforeRehearsal) {
        queue.resume();
      }

      expect(queue.isQueuePaused()).toBe(false);
    });
  });

  describe('Security & Concurrency Race Condition Tests', () => {
    it('ConsentManager defaults to off and aborts tracked cloud controllers on revoke', () => {
      const manager = new ConsentManager();
      expect(manager.hasConsented()).toBe(false);

      const denied = manager.trackCloudController();
      expect(denied.controller.signal.aborted).toBe(true);

      manager.setConsent(true);
      expect(manager.hasConsented()).toBe(true);
      const active = manager.trackCloudController();
      expect(active.controller.signal.aborted).toBe(false);

      manager.setConsent(false);
      expect(manager.hasConsented()).toBe(false);
      expect(active.controller.signal.aborted).toBe(true);
      active.release();
    });

    it('clearAll() prevents active in-flight inference from reinserting deleted items', async () => {
      let resolveRun!: (v: any) => void;
      const onUpdated = vi.fn();

      const mockClassifier = vi.fn().mockImplementation(
        (_c: Comment, _r: Route, _h: boolean, _rules: string[], opts?: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            resolveRun = resolve;
            // Intentionally ignore signal to test worst-case late resolution!
            void opts;
          })
      );

      const queue = new ModerationQueue({
        classifier: mockClassifier,
        onCommentUpdated: onUpdated,
        initialContext: { isOnline: true, hasConsented: false }
      });

      queue.addComments([createMockComment('race-clear-1', 'Active item'), createMockComment('race-clear-2', 'Next item')]);
      await new Promise((r) => setTimeout(r, 15));
      expect(queue.getComment('race-clear-1')?.status).toBe('running');

      const updateCountBeforeClear = onUpdated.mock.calls.length;
      queue.clearAll();
      expect(queue.getComments()).toHaveLength(0);

      // Late SDK promise resolves after clearAll()
      resolveRun({
        modelLabel: 'spam',
        source: 'on_device',
        latencyMs: 90
      });
      await new Promise((r) => setTimeout(r, 40));

      expect(queue.getComments()).toHaveLength(0);
      expect(queue.getComment('race-clear-1')).toBeUndefined();
      expect(onUpdated.mock.calls.length).toBe(updateCountBeforeClear);
    });

    it('deleteComment() during active inference aborts and never recreates the deleted item', async () => {
      let signalWasAborted = false;
      let resolveRun!: (v: any) => void;

      const mockClassifier = vi.fn().mockImplementation(
        (_c: Comment, _r: Route, _h: boolean, _rules: string[], opts?: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            opts?.signal?.addEventListener('abort', () => {
              signalWasAborted = true;
            });
            resolveRun = resolve;
          })
      );

      const queue = new ModerationQueue({
        classifier: mockClassifier,
        initialContext: { isOnline: true, hasConsented: false }
      });

      queue.addComments([createMockComment('del-1', 'Item to delete')]);
      await new Promise((r) => setTimeout(r, 15));
      expect(queue.getComment('del-1')?.status).toBe('running');

      expect(queue.deleteComment('del-1')).toBe(true);
      expect(signalWasAborted).toBe(true);
      expect(queue.getComment('del-1')).toBeUndefined();

      resolveRun({ modelLabel: 'ok', source: 'on_device', latencyMs: 30 });
      await new Promise((r) => setTimeout(r, 30));
      expect(queue.getComment('del-1')).toBeUndefined();
    });

    it('revoking consent during active cloud request aborts and discards late cloud results', async () => {
      const consent = new ConsentManager(true);
      let resolveCloud!: (v: any) => void;
      let abortedObserved = false;

      const mockClassifier = vi.fn().mockImplementation(
        (_c: Comment, _r: Route, _h: boolean, _rules: string[], opts?: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            opts?.signal?.addEventListener('abort', () => {
              abortedObserved = true;
            });
            resolveCloud = resolve;
          })
      );

      const queue = new ModerationQueue({
        classifier: mockClassifier,
        consentManager: consent,
        initialContext: { isOnline: true, hasConsented: true }
      });

      // Devanagari comment goes to only_cloud
      queue.addComments([
        createMockComment('h-active', 'यह सक्रिय क्लाउड अनुरोध है'),
        createMockComment('h-queued', 'यह कतार में प्रतीक्षारत है')
      ]);

      await new Promise((r) => setTimeout(r, 15));
      expect(queue.getComment('h-active')?.status).toBe('running');

      // Revoke consent mid-flight
      consent.setConsent(false);
      expect(abortedObserved).toBe(true);
      expect(queue.getComment('h-queued')?.status).toBe('needs_review');
      expect(queue.getComment('h-queued')?.route).toBe('manual');

      // Even if the external promise still resolves after abort:
      resolveCloud({
        modelLabel: 'spam',
        source: 'in_cloud',
        latencyMs: 250
      });
      await new Promise((r) => setTimeout(r, 40));

      const activeAfter = queue.getComment('h-active')!;
      expect(activeAfter.status).toBe('needs_review');
      expect(activeAfter.route).toBe('manual');
      expect(activeAfter.modelLabel).toBeUndefined();
      expect(activeAfter.source).not.toBe('in_cloud');
    });

    it('discards cloud retry result if consent is revoked right as cloud retry responds', async () => {
      const consent = new ConsentManager(true);
      let callCount = 0;

      const mockClassifier = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          return { modelLabel: 'unsure', source: 'on_device', latencyMs: 15 };
        }
        // Revoke consent synchronously right before cloud retry resolves
        consent.setConsent(false);
        return { modelLabel: 'spam', source: 'in_cloud', latencyMs: 95 };
      });

      const queue = new ModerationQueue({
        classifier: mockClassifier,
        consentManager: consent,
        initialContext: { isOnline: true, hasConsented: true }
      });

      queue.addComments([createMockComment('retry-race', 'Ambiguous Latin comment')]);
      await new Promise((r) => setTimeout(r, 60));

      const item = queue.getComment('retry-race')!;
      expect(item.source).not.toBe('in_cloud');
      expect(item.modelLabel).not.toBe('spam');
    });

    it('mergeCommentFields refuses in_cloud updates when consent is off', () => {
      const queue = new ModerationQueue({ initialContext: { hasConsented: false } });
      queue.addComments([createMockComment('no-consent-merge', 'Plain comment', 'needs_review')]);

      const merged = queue.mergeCommentFields('no-consent-merge', {
        modelLabel: 'spam',
        source: 'in_cloud',
        latencyMs: 100
      });

      expect(merged?.modelLabel).toBeUndefined();
      expect(merged?.source).toBeUndefined();
    });

    it('handles classifier timeout cleanly as failed status', async () => {
      const neverResolves = vi.fn().mockImplementation(() => new Promise(() => {}));
      const queue = new ModerationQueue({
        classifier: neverResolves,
        timeoutMs: 35,
        initialContext: { isOnline: true, hasConsented: false }
      });

      queue.addComments([createMockComment('timeout-1', 'Stuck inference')]);
      await new Promise((r) => setTimeout(r, 80));

      const item = queue.getComment('timeout-1')!;
      expect(item.status).toBe('failed');
      expect(item.errorCode).toContain('timeout');
    });
  });
});

import React, { useState, useEffect, useRef } from 'react';
import { Comment } from '../core/types';
import { ModerationQueue } from '../core/queue';
import {
  selectCases,
  getVerdictFromLabel,
  computeOutcome,
  summarizeRehearsalResults,
  RehearsalCase
} from '../core/rehearsal';
import { classifyComment } from '../ai/moderation';
import { AccessibleModal } from './AccessibleModal';
import { TactileButton } from './TactileButton';
import { IconAlert, IconCheck, IconClose, IconPlay } from './Icons';

export interface RuleRehearsalModalProps {
  isOpen: boolean;
  onClose: () => void;
  comments: Comment[];
  currentRules: string[];
  currentRulesVersion: number;
  hasLocalSupport: boolean;
  queue: ModerationQueue | null;
  onApplyRules: (newRules: string[]) => void;
}

export const RuleRehearsalModal: React.FC<RuleRehearsalModalProps> = ({
  isOpen,
  onClose,
  comments,
  currentRules,
  currentRulesVersion,
  hasLocalSupport,
  queue,
  onApplyRules
}) => {
  const [draftRules, setDraftRules] = useState<string[]>([]);
  const [newRuleInput, setNewRuleInput] = useState('');
  const [cases, setCases] = useState<RehearsalCase[]>([]);
  const [skippedCount, setSkippedCount] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [avgLatencyMs, setAvgLatencyMs] = useState<number>(8000);

  const isCancelledRef = useRef<boolean>(false);
  // True only when *rehearsal itself* paused the queue (wasPausedRef records
  // the queue's pre-rehearsal state; rehearsalDidPauseRef records whether we
  // called queue.pause() at all). Close / Discard must only resume the queue
  // if rehearsal was the one that paused it.
  const wasPausedRef = useRef<boolean>(false);
  const rehearsalDidPauseRef = useRef<boolean>(false);

  // Initialize draft rules and candidate cases when modal opens
  useEffect(() => {
    if (isOpen) {
      setDraftRules([...currentRules]);
      setNewRuleInput('');
      setIsRunning(false);
      setCurrentIndex(0);
      isCancelledRef.current = false;
      rehearsalDidPauseRef.current = false;

      const { cases: selected, skippedNonEligibleCount } = selectCases(
        comments,
        currentRulesVersion,
        10
      );
      setCases(selected);
      setSkippedCount(skippedNonEligibleCount);
    }
  }, [isOpen, comments, currentRules, currentRulesVersion]);

  // Clean up on unmount: only resume if rehearsal paused the queue AND it was
  // not already paused by the user before we started.
  useEffect(() => {
    return () => {
      isCancelledRef.current = true;
      if (rehearsalDidPauseRef.current && !wasPausedRef.current && queue) {
        queue.resume();
      }
    };
  }, [queue]);

  const approvedCount = cases.filter((c) => c.decision === 'approved').length;
  const removedCount = cases.filter((c) => c.decision === 'removed').length;
  const hasEligibleDecisions = approvedCount >= 1 && removedCount >= 1;
  const isQueueBusy = queue ? queue.isBusy() : false;

  let disabledReason = '';
  if (!hasLocalSupport) {
    disabledReason = 'On-device model is not supported in this browser. Rule rehearsal runs locally only.';
  } else if (isQueueBusy) {
    disabledReason = 'Moderation queue is currently processing inference. Please pause or wait until idle.';
  } else if (!hasEligibleDecisions) {
    disabledReason = 'Requires at least 1 approved and 1 removed eligible comment in your history to rehearse.';
  }

  const handleAddDraftRule = () => {
    const trimmed = newRuleInput.trim();
    if (!trimmed) return;
    if (draftRules.length >= 5) return;
    setDraftRules([...draftRules, trimmed.slice(0, 160)]);
    setNewRuleInput('');
  };

  const handleDeleteDraftRule = (idx: number) => {
    setDraftRules(draftRules.filter((_, i) => i !== idx));
  };

  const handleCancelRehearsal = () => {
    isCancelledRef.current = true;
    setIsRunning(false);
    if (rehearsalDidPauseRef.current && !wasPausedRef.current && queue) {
      queue.resume();
    }
  };

  const handleStartRehearsal = async () => {
    if (!hasLocalSupport || isQueueBusy || !hasEligibleDecisions || !queue) {
      return;
    }

    // 1. Pause queue and record previous pause state
    wasPausedRef.current = queue.isQueuePaused();
    rehearsalDidPauseRef.current = true;
    queue.pause();

    // 2. Refresh selected cases
    const { cases: freshCases, skippedNonEligibleCount } = selectCases(
      comments,
      currentRulesVersion,
      10
    );
    setCases(freshCases);
    setSkippedCount(skippedNonEligibleCount);

    setIsRunning(true);
    setCurrentIndex(0);
    isCancelledRef.current = false;

    const latencies: number[] = [];
    const updatedCases: RehearsalCase[] = freshCases.map((c) => ({ ...c }));

    for (let i = 0; i < freshCases.length; i++) {
      if (isCancelledRef.current) break;

      setCurrentIndex(i + 1);
      const targetCase = updatedCases[i];

      const start = performance.now();
      try {
        // Strict Privacy Guarantee: Consent is literal false!
        const res = await classifyComment(
          targetCase.text,
          'only_device',
          draftRules,
          false,
          { isConsented: () => false }
        );

        if (isCancelledRef.current) break;

        const duration = Math.round(performance.now() - start);
        latencies.push(duration);
        const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
        setAvgLatencyMs(avg);

        const draftVerdict = getVerdictFromLabel(res.label);
        const outcome = computeOutcome(targetCase.decision, draftVerdict);

        updatedCases[i] = {
          ...targetCase,
          draftLabel: res.label,
          draftVerdict,
          outcome,
          failed: false
        };
      } catch {
        if (isCancelledRef.current) break;
        updatedCases[i] = {
          ...targetCase,
          failed: true
        };
      }

      setCases([...updatedCases]);
      // Small tick for UI responsiveness
      await new Promise((r) => setTimeout(r, 20));
    }

    setIsRunning(false);

    // 3. Restore queue pause state
    if (rehearsalDidPauseRef.current && !wasPausedRef.current) {
      queue.resume();
    }
  };

  const handleApply = () => {
    onApplyRules(draftRules);
    onClose();
  };

  const handleDiscard = () => {
    isCancelledRef.current = true;
    if (rehearsalDidPauseRef.current && !wasPausedRef.current && queue) {
      queue.resume();
    }
    onClose();
  };

  const summary = summarizeRehearsalResults(cases);
  const remainingCount = cases.length - currentIndex;
  const etaSeconds = Math.round((remainingCount * avgLatencyMs) / 1000);

  return (
    <AccessibleModal
      isOpen={isOpen}
      onClose={handleDiscard}
      titleId="rehearsal-modal-title"
      title="Rule Rehearsal"
      maxWidth="780px"
    >
      <div className="rehearsal-container">
        <p style={{ margin: '0 0 8px 0', fontSize: '13px', color: '#94a3b8', lineHeight: 1.5 }}>
          Replay proposed draft rules against your own past moderation decisions using the on-device model without sending text to the cloud.
        </p>
        {/* Draft Rules Section */}
        <section className="rehearsal-section" aria-labelledby="draft-rules-heading">
          <div className="rehearsal-rules-header">
            <h3 id="draft-rules-heading" style={{ fontSize: '0.95rem', margin: 0 }}>
              Draft Community Rules ({draftRules.length}/5)
            </h3>
            <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Max 160 chars each</span>
          </div>

          <div className="rehearsal-rules-list">
            {draftRules.length === 0 ? (
              <p style={{ color: '#94a3b8', fontStyle: 'italic', fontSize: '0.85rem' }}>
                No draft rules configured. (Everything not spam or insult passes as OK).
              </p>
            ) : (
              draftRules.map((rule, idx) => (
                <div key={idx} className="rehearsal-rule-chip">
                  <span className="rehearsal-rule-text">
                    <strong>Rule {idx + 1}:</strong> {rule}
                  </span>
                  <TactileButton
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeleteDraftRule(idx)}
                    disabled={isRunning}
                    aria-label={`Delete Rule ${idx + 1}`}
                  >
                    <IconClose size={13} />
                  </TactileButton>
                </div>
              ))
            )}
          </div>

          {draftRules.length < 5 && (
            <div className="rehearsal-add-rule-row">
              <label htmlFor="rehearsal-draft-rule-input" className="sr-only">
                Draft rule text
              </label>
              <input
                id="rehearsal-draft-rule-input"
                type="text"
                className="control-input"
                placeholder="Draft rule text (e.g. No advertising without flair)..."
                value={newRuleInput}
                onChange={(e) => setNewRuleInput(e.target.value.slice(0, 160))}
                onKeyDown={(e) => e.key === 'Enter' && handleAddDraftRule()}
                disabled={isRunning}
                maxLength={160}
              />
              <TactileButton
                variant="secondary"
                size="sm"
                onClick={handleAddDraftRule}
                disabled={!newRuleInput.trim() || isRunning}
              >
                + Add Rule
              </TactileButton>
            </div>
          )}
        </section>

        {/* Action Controls & Eligibility Gate */}
        <div className="rehearsal-controls-bar">
          {disabledReason ? (
            <div className="rehearsal-disabled-alert" role="alert">
              <IconAlert size={15} />
              <span>{disabledReason}</span>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <TactileButton
                variant="primary"
                onClick={handleStartRehearsal}
                disabled={isRunning}
              >
                {!isRunning && <IconPlay size={15} />}
                <span>{isRunning ? `Rehearsing (${currentIndex}/${cases.length})...` : 'Start Rehearsal'}</span>
              </TactileButton>

              {isRunning && (
                <TactileButton variant="ghost" onClick={handleCancelRehearsal}>
                  <IconClose size={14} />
                  <span>Cancel</span>
                </TactileButton>
              )}

              {isRunning && (
                <span style={{ fontSize: '0.85rem', color: '#94a3b8' }}>
                  ETA: ~{etaSeconds}s ({avgLatencyMs}ms/item)
                </span>
              )}
            </div>
          )}

          {skippedCount > 0 && (
            <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
              ({skippedCount} decided comments skipped as ineligible for local CPU model)
            </span>
          )}
        </div>

        {/* Results Summary Cards */}
        {cases.some((c) => c.draftVerdict) && (
          <section className="rehearsal-summary-grid" aria-label="Rehearsal Metrics Summary">
            <div className="rehearsal-metric-card rehearsal-metric-card--caught">
              <span className="rehearsal-metric-card__value">
                {summary.caughtCount} / {summary.totalRemoved}
              </span>
              <span className="rehearsal-metric-card__label">Caught Removed</span>
            </div>
            <div className="rehearsal-metric-card rehearsal-metric-card--missed">
              <span className="rehearsal-metric-card__value">{summary.missedCount}</span>
              <span className="rehearsal-metric-card__label">Missed</span>
            </div>
            <div className="rehearsal-metric-card rehearsal-metric-card--wrong">
              <span className="rehearsal-metric-card__value">
                {summary.wronglyFlaggedCount} / {summary.totalApproved}
              </span>
              <span className="rehearsal-metric-card__label">Wrongly Flagged</span>
            </div>
            <div className="rehearsal-metric-card rehearsal-metric-card--unclear">
              <span className="rehearsal-metric-card__value">{summary.unclearCount}</span>
              <span className="rehearsal-metric-card__label">Unclear / Invalid</span>
            </div>
          </section>
        )}

        {/* Case-by-Case Breakdown Table */}
        {cases.length > 0 && (
          <div className="rehearsal-table-container">
            <table className="rehearsal-table">
              <thead>
                <tr>
                  <th style={{ width: '45%' }}>Comment</th>
                  <th>Your Decision</th>
                  <th>Current Rules</th>
                  <th>Draft Rules</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => {
                  const isChanged =
                    c.draftVerdict &&
                    c.currentVerdict !== 'no_baseline' &&
                    c.currentVerdict !== c.draftVerdict;

                  return (
                    <tr key={c.id} className={isChanged ? 'rehearsal-row--changed' : ''}>
                      <td className="rehearsal-comment-cell">
                        <div className="rehearsal-comment-text">{c.text}</div>
                        <span className="rehearsal-comment-id">#{c.id}</span>
                      </td>
                      <td>
                        <span
                          className={`rehearsal-pill ${
                            c.decision === 'approved'
                              ? 'rehearsal-pill--approved'
                              : 'rehearsal-pill--removed'
                          }`}
                        >
                          {c.decision}
                        </span>
                      </td>
                      <td>
                        <span className="rehearsal-pill rehearsal-pill--baseline">
                          {c.currentVerdict === 'no_baseline'
                            ? 'no baseline'
                            : `${c.currentVerdict} (${c.currentLabel || ''})`}
                        </span>
                      </td>
                      <td>
                        {c.failed ? (
                          <span className="rehearsal-pill rehearsal-pill--failed">failed</span>
                        ) : c.draftVerdict ? (
                          <span
                            className={`rehearsal-pill ${
                              c.draftVerdict === 'flag'
                                ? 'rehearsal-pill--flag'
                                : c.draftVerdict === 'pass'
                                  ? 'rehearsal-pill--pass'
                                  : 'rehearsal-pill--unclear'
                            }`}
                          >
                            {c.draftVerdict} ({c.draftLabel || ''})
                          </span>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>pending</span>
                        )}
                      </td>
                      <td>
                        {c.outcome ? (
                          <span
                            className={`rehearsal-pill rehearsal-pill--outcome-${c.outcome}`}
                          >
                            {c.outcome.replace('_', ' ')}
                          </span>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Mandatory Disclaimer */}
        <p className="rehearsal-disclaimer">
          Evidence from {cases.length} of your own decisions, not an accuracy score. A small on-device
          model can answer differently between runs.
        </p>

        {/* Modal Action Buttons */}
        <div className="rehearsal-footer-actions">
          <TactileButton variant="secondary" onClick={handleDiscard} disabled={isRunning}>
            Discard
          </TactileButton>
          <TactileButton
            variant="success"
            onClick={handleApply}
            disabled={isRunning}
          >
            <IconCheck size={15} />
            <span>Use These Rules</span>
          </TactileButton>
        </div>
      </div>
    </AccessibleModal>
  );
};

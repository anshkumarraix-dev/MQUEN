import React, { forwardRef, useState } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring
} from 'framer-motion';
import { Comment, Label, Status, VALID_LABELS } from '../core/types';
import { AppErrorDetails } from '../core/errors';
import { TactileButton } from './TactileButton';
import {
  IconAlert,
  IconChevron,
  IconClock,
  IconCloud,
  IconCpu,
  IconEye,
  IconInfo,
  IconLightbulb,
  IconMessage,
  IconPause
} from './Icons';

export interface ModerationCardProps {
  comment: Comment;
  isSelected: boolean;
  isFocused: boolean;
  isInspected: boolean;
  isFlashing: boolean;
  isExplaining: boolean;
  isCheckingCloud: boolean;
  isOnline: boolean;
  hasConsented: boolean;
  errorDetails: AppErrorDetails | null;
  isErrorDeduplicated: boolean;
  onInspect: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onApprove: (id: string) => void;
  onRemove: (id: string) => void;
  onExplain: (comment: Comment) => void;
  onCheckInCloud: (comment: Comment) => void;
  onRelabel: (id: string, newLabel: Label) => void;
}

const MASKED_TOKEN_REGEX =
  /(\[(?:EMAIL|PHONE|@USER|HANDLE|EMAIL_MASKED|PHONE_MASKED|HANDLE_MASKED)\])/g;

function isMaskedToken(part: string): boolean {
  return /^\[(?:EMAIL|PHONE|@USER|HANDLE|EMAIL_MASKED|PHONE_MASKED|HANDLE_MASKED)\]$/.test(part);
}

function getSemanticTone(
  comment: Comment
): 'emerald' | 'rose' | 'amber' | 'cyan' | 'violet' | 'slate' {
  if (comment.status === 'approved') return 'emerald';
  if (comment.status === 'removed' || comment.status === 'failed') return 'rose';
  if (comment.status === 'running') return 'cyan';
  if (comment.modelLabel === 'spam' || comment.modelLabel === 'insult') return 'rose';
  if (comment.modelLabel === 'rule_break') return 'amber';
  if (comment.modelLabel === 'unsure') return 'violet';
  if (comment.status === 'needs_review' || comment.status === 'waiting_network') return 'amber';
  if (comment.modelLabel === 'ok') return 'emerald';
  return 'slate';
}

function getLabelColor(label?: string): string {
  switch (label) {
    case 'ok':
      return '#34d399';
    case 'spam':
      return '#fb7185';
    case 'insult':
      return '#f43f5e';
    case 'rule_break':
      return '#fbbf24';
    case 'unsure':
      return '#c084fc';
    default:
      return '#94a3b8';
  }
}

function renderStatusBadge(status: Status) {
  switch (status) {
    case 'queued':
      return (
        <span className="status-badge status-badge--queued">
          <IconClock size={14} />
          <span>Queued</span>
        </span>
      );
    case 'running':
      return (
        <span className="status-badge status-badge--running">
          <IconCpu size={14} />
          <span>Running...</span>
        </span>
      );
    case 'waiting_network':
      return (
        <span className="status-badge status-badge--waiting_network">
          <IconPause size={14} />
          <span>Waiting Network</span>
        </span>
      );
    case 'needs_review':
      return (
        <span className="status-badge status-badge--needs_review">
          <IconAlert size={14} />
          <span>Needs Review</span>
        </span>
      );
    case 'approved':
      return <span className="status-badge status-badge--approved">✓ APPROVED</span>;
    case 'removed':
      return <span className="status-badge status-badge--removed">✕ REMOVED</span>;
    case 'failed':
      return (
        <span className="status-badge status-badge--failed">
          <IconAlert size={14} />
          <span>FAILED</span>
        </span>
      );
  }
}

function renderPlainTextWithTokenPills(text: string): React.ReactNode {
  const parts = text.split(MASKED_TOKEN_REGEX);
  if (parts.length === 1) {
    return text;
  }
  return parts.map((part, idx) =>
    isMaskedToken(part) ? (
      <span key={idx} className="masked-token-pill">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, input, select, label, a, [role="button"]'));
}

export const ModerationCard = forwardRef<HTMLDivElement, ModerationCardProps>(
  (
    {
      comment,
      isSelected,
      isFocused,
      isInspected,
      isFlashing,
      isExplaining,
      isCheckingCloud,
      isOnline,
      hasConsented,
      errorDetails,
      isErrorDeduplicated,
      onInspect,
      onToggleSelect,
      onApprove,
      onRemove,
      onExplain,
      onCheckInCloud,
      onRelabel
    },
    ref
  ) => {
    const reducedMotion = useReducedMotion();
    const [showErrorDetail, setShowErrorDetail] = useState(false);

    // 3D pointer-reactive card tilt capped strictly to ±2deg
    const rawRotateX = useMotionValue(0);
    const rawRotateY = useMotionValue(0);
    const rotateX = useSpring(rawRotateX, { stiffness: 260, damping: 24, mass: 0.6 });
    const rotateY = useSpring(rawRotateY, { stiffness: 260, damping: 24, mass: 0.6 });

    const spotX = useMotionValue(50);
    const spotY = useMotionValue(50);
    const spotOpacity = useMotionValue(0);
    const spotlightBg = useMotionTemplate`radial-gradient(380px circle at ${spotX}% ${spotY}%, rgba(56, 189, 248, 0.12), transparent 70%)`;

    const isFinalized = comment.status === 'approved' || comment.status === 'removed';
    const semanticTone = getSemanticTone(comment);

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (reducedMotion || e.pointerType !== 'mouse') return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

      rawRotateY.set((px - 0.5) * 4);
      rawRotateX.set((0.5 - py) * 4);
      spotX.set(px * 100);
      spotY.set(py * 100);
      spotOpacity.set(1);
    };

    const handlePointerLeave = () => {
      rawRotateX.set(0);
      rawRotateY.set(0);
      spotOpacity.set(0);
    };

    const handleCardClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (isInteractiveTarget(e.target)) return;
      onInspect(comment.id);
    };

    const cardClasses = [
      'comment-card',
      isFinalized ? 'comment-card--finalized' : '',
      comment.status === 'approved' ? 'comment-card--approved' : '',
      comment.status === 'removed' ? 'comment-card--removed' : '',
      isFocused ? 'comment-card--focused' : '',
      isInspected ? 'comment-card--inspected' : '',
      isFlashing ? 'comment-card--decision-flash' : ''
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <motion.div
        ref={ref}
        initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.98 }}
        animate={reducedMotion ? undefined : { opacity: 1, y: 0, scale: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0, scale: 0.97, transition: { duration: 0.16 } }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        style={
          reducedMotion
            ? undefined
            : {
                transformPerspective: 950,
                rotateX,
                rotateY
              }
        }
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onClick={handleCardClick}
        className={cardClasses}
        data-focused={isFocused ? 'true' : undefined}
        data-inspected={isInspected ? 'true' : undefined}
      >
        {!reducedMotion && (
          <motion.div
            className="comment-card-spotlight"
            aria-hidden="true"
            style={{
              background: spotlightBg,
              opacity: spotOpacity
            }}
          />
        )}

        <div className="comment-card-zones">
          {/* Zone 1: Left Rail */}
          <div className="comment-zone-rail">
            <label
              htmlFor={`select-${comment.id}`}
              className="card-select-label"
              title={`Select comment ${comment.id}`}
            >
              <input
                id={`select-${comment.id}`}
                type="checkbox"
                className="card-select-checkbox"
                checked={isSelected}
                onChange={() => onToggleSelect(comment.id)}
              />
              <span className="sr-only">Select comment {comment.id}</span>
            </label>
            <span
              className={`semantic-rail-bar semantic-rail-bar--${semanticTone}`}
              aria-hidden="true"
            />
          </div>

          {/* Zone 2: Center Focus */}
          <div className="comment-zone-center">
            <div className="comment-card-header">
              <div className="comment-card-id-row">
                <span className="mono-chip">ID: {comment.id}</span>
                <span className="mono-chip mono-chip--subtle">(Rules: v{comment.rulesVersion})</span>
                {comment.source && (
                  <span
                    className={`engine-badge ${
                      comment.source === 'on_device'
                        ? 'engine-badge--device'
                        : 'engine-badge--cloud'
                    }`}
                  >
                    {comment.source === 'on_device' ? (
                      <IconCpu size={12} />
                    ) : (
                      <IconCloud size={12} />
                    )}
                    <span>
                      {comment.source === 'on_device' ? 'On-Device Model' : 'Cloud Gemini'}
                    </span>
                  </span>
                )}
                {comment.modelLabel && comment.modelLabel !== 'invalid' && (
                  <span
                    className="label-pill mono-metric"
                    style={{ color: getLabelColor(comment.modelLabel) }}
                  >
                    {comment.modelLabel}
                  </span>
                )}
                {comment.latencyMs !== undefined && (
                  <span className="mono-chip mono-chip--subtle">{comment.latencyMs}ms</span>
                )}
              </div>
              <div>{renderStatusBadge(comment.status)}</div>
            </div>

            <div className="comment-body-text">
              {renderPlainTextWithTokenPills(comment.text)}
            </div>

            {comment.routeReason && (
              <div className="comment-route-reason">
                <IconInfo size={14} />
                <span>{comment.routeReason}</span>
              </div>
            )}

            {errorDetails &&
              (isErrorDeduplicated ? (
                <div className="comment-error-compact" role="status">
                  <div className="comment-error-compact__row">
                    <span className="error-pill-badge">
                      <IconAlert size={13} />
                      <span>Error ({errorDetails.code})</span>
                    </span>
                    <button
                      type="button"
                      className="error-pill-toggle"
                      aria-expanded={showErrorDetail}
                      onClick={() => setShowErrorDetail((prev) => !prev)}
                    >
                      <span>{showErrorDetail ? 'Hide details' : 'Details'}</span>
                      <IconChevron size={13} />
                    </button>
                  </div>
                  {showErrorDetail && (
                    <div className="comment-error-compact__detail">
                      <div>{errorDetails.message}</div>
                      <div className="comment-error-next">
                        <IconLightbulb size={13} />
                        <span>
                          <strong>Next Step:</strong> {errorDetails.nextStep}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="comment-error-box" role="alert">
                  <div>
                    <strong style={{ color: '#fda4af' }}>Error ({errorDetails.code}):</strong>{' '}
                    {errorDetails.message}
                  </div>
                  <div className="comment-error-next">
                    <IconLightbulb size={14} />
                    <span>
                      <strong>Next Step:</strong> {errorDetails.nextStep}
                    </span>
                  </div>
                </div>
              ))}

            {comment.explanation && (
              <div className="comment-explanation-box">
                <strong style={{ color: '#38bdf8' }}>Reason:</strong> {comment.explanation}
              </div>
            )}
          </div>

          {/* Zone 3: Right Action Dock */}
          <div className="comment-zone-actions">
            <div className="comment-actions__primary">
              <TactileButton
                variant="success"
                size="sm"
                onClick={() => onApprove(comment.id)}
                disabled={comment.status === 'approved'}
              >
                ✓ Approve
              </TactileButton>

              <TactileButton
                variant="danger"
                size="sm"
                onClick={() => onRemove(comment.id)}
                disabled={comment.status === 'removed'}
                title="Removes comment in this application moderation view only"
              >
                <span>✕ Remove</span>
                <span className="btn-subtext">(in this app only)</span>
              </TactileButton>
            </div>

            <div className="comment-actions__secondary">
              <TactileButton
                variant="secondary"
                size="sm"
                onClick={() => onInspect(comment.id)}
                aria-expanded={isInspected}
                aria-label={isInspected ? `Close inspector for ${comment.id}` : `Inspect comment ${comment.id}`}
              >
                <IconEye size={14} />
                <span>{isInspected ? 'Inspecting' : 'Inspect'}</span>
              </TactileButton>

              {comment.modelLabel && (
                <TactileButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onExplain(comment)}
                  disabled={isExplaining}
                >
                  <IconMessage size={14} />
                  <span>{isExplaining ? 'Explaining...' : 'Explain'}</span>
                </TactileButton>
              )}

              <TactileButton
                variant="ghost"
                size="sm"
                onClick={() => onCheckInCloud(comment)}
                disabled={isCheckingCloud || !isOnline}
                title={
                  !isOnline
                    ? 'Unavailable while browser is offline'
                    : hasConsented
                      ? 'Re-evaluates comment in cloud on demand'
                      : 'Opens Cloud AI Consent dialog before cloud evaluation'
                }
              >
                <IconCloud size={14} />
                <span>{isCheckingCloud ? 'Checking Cloud...' : 'Check in Cloud'}</span>
              </TactileButton>

              <div className="comment-relabel-group">
                <label htmlFor={`relabel-${comment.id}`} className="field-label">
                  Relabel:
                </label>
                <select
                  id={`relabel-${comment.id}`}
                  className="control-select control-select--compact"
                  value={comment.humanLabel || comment.modelLabel || 'ok'}
                  onChange={(e) => onRelabel(comment.id, e.target.value as Label)}
                >
                  {VALID_LABELS.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    );
  }
);

ModerationCard.displayName = 'ModerationCard';

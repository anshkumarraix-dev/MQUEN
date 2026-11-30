import React, { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Comment, Label, VALID_LABELS } from '../core/types';
import { AppErrorDetails } from '../core/errors';
import { maskCloudPayload } from '../core/masking';
import { TactileButton } from './TactileButton';
import {
  IconAlert,
  IconCloud,
  IconCpu,
  IconEye,
  IconInfo,
  IconLightbulb,
  IconMessage,
  IconPanelRightClose
} from './Icons';

export interface InspectorDrawerProps {
  comment: Comment | null;
  errorDetails: AppErrorDetails | null;
  isExplaining: boolean;
  isCheckingCloud: boolean;
  isOnline: boolean;
  hasConsented: boolean;
  onClose: () => void;
  onApprove: (id: string) => void;
  onRemove: (id: string) => void;
  onExplain: (comment: Comment) => void;
  onCheckInCloud: (comment: Comment) => void;
  onRelabel: (id: string, newLabel: Label) => void;
}

const MASKED_TOKEN_REGEX =
  /(\[(?:EMAIL|PHONE|@USER|HANDLE|EMAIL_MASKED|PHONE_MASKED|HANDLE_MASKED)\])/g;

function renderHighlightedTokens(text: string): React.ReactNode {
  const parts = text.split(MASKED_TOKEN_REGEX);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    /^\[(?:EMAIL|PHONE|@USER|HANDLE|EMAIL_MASKED|PHONE_MASKED|HANDLE_MASKED)\]$/.test(part) ? (
      <span key={idx} className="masked-token-pill">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  comment,
  errorDetails,
  isExplaining,
  isCheckingCloud,
  isOnline,
  hasConsented,
  onClose,
  onApprove,
  onRemove,
  onExplain,
  onCheckInCloud,
  onRelabel
}) => {
  const reducedMotion = useReducedMotion();
  const drawerRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isOpen = Boolean(comment);

  useEffect(() => {
    if (!isOpen) return;

    const FOCUSABLE_SELECTOR =
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

    const isOverlayViewport = () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 1240px)').matches;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rafId = window.requestAnimationFrame(() => {
      if (!isOverlayViewport()) return;
      const drawer = drawerRef.current;
      if (!drawer) return;
      const closeBtn = drawer.querySelector<HTMLElement>('.inspector-close-btn');
      if (closeBtn) {
        closeBtn.focus();
        return;
      }
      const focusables = drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        drawer.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab' || !isOverlayViewport()) return;
      const drawer = drawerRef.current;
      if (!drawer) return;

      const focusables = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        e.preventDefault();
        drawer.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !drawer.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !drawer.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [isOpen]);

  if (!comment) return null;

  const maskedPreview = maskCloudPayload(comment.text);
  const maskingChanged = maskedPreview !== comment.text;

  return (
    <motion.aside
      ref={drawerRef}
      key={comment.id}
      className="inspector-drawer"
      aria-label="Comment Inspector"
      tabIndex={-1}
      initial={reducedMotion ? false : { opacity: 0, x: 24 }}
      animate={reducedMotion ? undefined : { opacity: 1, x: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, x: 24, transition: { duration: 0.16 } }}
      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
    >
      <div className="inspector-drawer__header">
        <div className="inspector-drawer__title-group">
          <span className="inspector-drawer__eyebrow">Inspector</span>
          <code className="mono-chip">#{comment.id}</code>
        </div>
        <button
          type="button"
          className="inspector-close-btn"
          onClick={onClose}
          aria-label="Close inspector drawer"
        >
          <IconPanelRightClose size={16} />
        </button>
      </div>

      <div className="inspector-drawer__body">
        {/* Telemetry Summary */}
        <div className="inspector-meta-grid">
          <div className="inspector-meta-cell">
            <span className="inspector-meta-cell__label">Status</span>
            <span className="inspector-meta-cell__value mono-metric">{comment.status}</span>
          </div>
          <div className="inspector-meta-cell">
            <span className="inspector-meta-cell__label">Rules</span>
            <span className="inspector-meta-cell__value mono-metric">v{comment.rulesVersion}</span>
          </div>
          <div className="inspector-meta-cell">
            <span className="inspector-meta-cell__label">Engine</span>
            <span className="inspector-meta-cell__value">
              {comment.source === 'in_cloud' ? (
                <span className="inline-flex-icon">
                  <IconCloud size={13} /> Cloud
                </span>
              ) : comment.source === 'on_device' ? (
                <span className="inline-flex-icon">
                  <IconCpu size={13} /> On-Device
                </span>
              ) : (
                'Pending'
              )}
            </span>
          </div>
          <div className="inspector-meta-cell">
            <span className="inspector-meta-cell__label">Latency</span>
            <span className="inspector-meta-cell__value mono-metric">
              {comment.latencyMs !== undefined ? `${comment.latencyMs}ms` : 'N/A'}
            </span>
          </div>
        </div>

        {/* Full Comment Body */}
        <div className="inspector-section">
          <div className="inspector-section__title">Comment Text (Untrusted Plain Text)</div>
          <div className="inspector-text-box">{renderHighlightedTokens(comment.text)}</div>
        </div>

        {/* PII Masking Preview */}
        <div className="inspector-section">
          <div className="inspector-section__title">
            <IconEye size={13} />
            <span>Cloud PII Masking Preview</span>
          </div>
          <div className="inspector-text-box inspector-text-box--masked">
            {renderHighlightedTokens(maskedPreview)}
          </div>
          <span className="inspector-hint">
            {maskingChanged
              ? 'Detected PII tokens are scrubbed before any cloud call.'
              : 'No email, phone, or @handle patterns detected.'}
          </span>
        </div>

        {/* Route Reason */}
        {comment.routeReason && (
          <div className="comment-route-reason">
            <IconInfo size={14} />
            <span>{comment.routeReason}</span>
          </div>
        )}

        {/* Full Error Trace (if failed) */}
        {errorDetails && (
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
        )}

        {/* AI Label + Explain Reasoning */}
        <div className="inspector-section">
          <div className="inspector-section__title">AI Classification &amp; Rationale</div>
          <div className="inspector-ai-row">
            <span>Suggested Label:</span>
            <strong className="mono-metric" style={{ textTransform: 'uppercase', color: '#38bdf8' }}>
              {comment.modelLabel || 'none'}
            </strong>
          </div>

          {comment.explanation && (
            <div className="comment-explanation-box" style={{ marginTop: '8px' }}>
              <strong style={{ color: '#38bdf8' }}>Reason:</strong> {comment.explanation}
            </div>
          )}

          <div className="inspector-secondary-actions">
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
          </div>
        </div>

        {/* Relabel Control */}
        <div className="inspector-section">
          <label htmlFor={`inspector-relabel-${comment.id}`} className="inspector-section__title">
            Relabel Decision
          </label>
          <select
            id={`inspector-relabel-${comment.id}`}
            className="control-select"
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

        {comment.errorCode && !errorDetails && (
          <div className="comment-error-box">
            <IconAlert size={14} /> {comment.errorCode}
          </div>
        )}
      </div>

      {/* Primary Decision Footer */}
      <div className="inspector-drawer__footer">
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
    </motion.aside>
  );
};

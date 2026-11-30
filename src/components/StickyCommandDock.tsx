import React, { useEffect, useRef, useState } from 'react';
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform
} from 'framer-motion';
import { TactileButton } from './TactileButton';
import {
  IconActivity,
  IconClose,
  IconDownload,
  IconMenu,
  IconPause,
  IconPlay,
  IconRotate,
  IconSearch,
  IconSparkles,
  IconTrash,
  IconUpload
} from './Icons';

export interface StickyCommandDockProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchChange: (next: string) => void;
  isPaused: boolean;
  failedCount: number;
  configStatus: { valid: boolean; missingKeys: string[] };
  errorMessage: string | null;
  onDismissErrorMessage: () => void;
  onOpenMobileSidebar: () => void;
  onLoadSamples: () => void;
  onOpenAddModal: () => void;
  onExportCsv: () => void;
  onTogglePause: () => void;
  onRetryFailed: () => void;
  onOpenClearConfirm: () => void;
}

export const StickyCommandDock: React.FC<StickyCommandDockProps> = ({
  scrollContainerRef,
  searchInputRef,
  searchQuery,
  onSearchChange,
  isPaused,
  failedCount,
  configStatus,
  errorMessage,
  onDismissErrorMessage,
  onOpenMobileSidebar,
  onLoadSamples,
  onOpenAddModal,
  onExportCsv,
  onTogglePause,
  onRetryFailed,
  onOpenClearConfirm
}) => {
  const reducedMotion = useReducedMotion();
  const { scrollY } = useScroll({ container: scrollContainerRef });
  const [isCompact, setIsCompact] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [configDismissed, setConfigDismissed] = useState(false);
  const healthRef = useRef<HTMLDivElement | null>(null);
  const healthBtnRef = useRef<HTMLButtonElement | null>(null);

  useMotionValueEvent(scrollY, 'change', (latest) => {
    const nextCompact = latest > 40;
    setIsCompact((prev) => (prev === nextCompact ? prev : nextCompact));
  });

  useEffect(() => {
    if (!healthOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (healthRef.current && !healthRef.current.contains(e.target as Node)) {
        setHealthOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setHealthOpen(false);
        healthBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [healthOpen]);

  const headerBg = useTransform(
    scrollY,
    [0, 80],
    ['rgba(5, 7, 10, 0.72)', 'rgba(15, 17, 23, 0.92)']
  );
  const headerPadY = useTransform(scrollY, [0, 80], [14, 9]);

  const hasHealthIssue = (!configStatus.valid && !configDismissed) || Boolean(errorMessage);

  return (
    <motion.header
      className={`command-header ${isCompact ? 'command-header--compact' : ''}`}
      style={
        reducedMotion
          ? undefined
          : {
              backgroundColor: headerBg,
              paddingTop: headerPadY,
              paddingBottom: headerPadY
            }
      }
    >
      <div className="command-header__left">
        <button
          type="button"
          className="mobile-menu-trigger"
          onClick={onOpenMobileSidebar}
          aria-label="Open navigation sidebar"
        >
          <IconMenu size={18} />
        </button>

        {/* Search Input with Cmd+K Hint */}
        <div className="queue-search-group">
          <label htmlFor="queue-search" className="sr-only">
            Search comments
          </label>
          <div className="queue-search-input-wrap">
            <span className="queue-search-icon" aria-hidden="true">
              <IconSearch size={15} />
            </span>
            <input
              ref={searchInputRef}
              id="queue-search"
              type="search"
              aria-label="Search comments"
              className="control-input queue-search-input"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Text, ID, or label..."
            />
            <kbd className="search-kbd-hint" aria-hidden="true">
              ⌘K
            </kbd>
          </div>
        </div>

        {/* Compact Dismissible System Health Pill (replaces giant red page banner) */}
        {hasHealthIssue && (
          <div ref={healthRef} className="system-health-wrap">
            <button
              ref={healthBtnRef}
              type="button"
              className="system-health-pill"
              aria-expanded={healthOpen}
              onClick={() => setHealthOpen((prev) => !prev)}
            >
              <IconActivity size={14} />
              <span>System Health: {!configStatus.valid ? 'Missing Config' : 'Alert'}</span>
            </button>

            {healthOpen && (
              <div className="system-health-popover glass-surface" role="alert">
                <div className="system-health-popover__header">
                  <strong>System Health Notice</strong>
                  <button
                    type="button"
                    className="system-health-popover__close"
                    onClick={() => {
                      setHealthOpen(false);
                      if (!configStatus.valid) setConfigDismissed(true);
                      if (errorMessage) onDismissErrorMessage();
                    }}
                    aria-label="Dismiss system health notice"
                  >
                    <IconClose size={14} />
                  </button>
                </div>

                {!configStatus.valid && (
                  <p className="system-health-popover__item">
                    <strong>Missing Firebase credentials:</strong>{' '}
                    <span className="mono-metric">{configStatus.missingKeys.join(', ')}</span>.
                    Cloud calls will fail until configured in <code>.env.local</code>.
                  </p>
                )}

                {errorMessage && (
                  <p className="system-health-popover__item">{errorMessage}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 90/9/1 Action Toolbar */}
      <div className="action-toolbar">
        <TactileButton variant="primary" size="sm" onClick={onLoadSamples}>
          <IconSparkles size={14} />
          <span>+ Load 20 Synthetic Samples</span>
        </TactileButton>

        <TactileButton variant="secondary" size="sm" onClick={onOpenAddModal}>
          <IconUpload size={14} />
          <span>+ Add / Import Comments</span>
        </TactileButton>

        <TactileButton
          variant="secondary"
          size="sm"
          onClick={onExportCsv}
          title="Exports queue data safely sanitized against CSV formula injection"
        >
          <IconDownload size={14} />
          <span>Export CSV</span>
        </TactileButton>

        <TactileButton variant="secondary" size="sm" onClick={onTogglePause}>
          {isPaused ? <IconPlay size={14} /> : <IconPause size={14} />}
          <span>{isPaused ? 'Resume Queue' : 'Pause Queue'}</span>
        </TactileButton>

        {failedCount > 0 && (
          <TactileButton variant="danger" size="sm" onClick={onRetryFailed}>
            <IconRotate size={14} />
            <span>Retry Failed ({failedCount})</span>
          </TactileButton>
        )}

        <TactileButton variant="secondary" size="sm" onClick={onOpenClearConfirm}>
          <IconTrash size={14} />
          <span>Clear All</span>
        </TactileButton>
      </div>
    </motion.header>
  );
};

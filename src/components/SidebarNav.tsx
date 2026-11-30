import React, { useEffect, useRef, useState } from 'react';
import { TactileButton } from './TactileButton';
import { HybridEngineCore3D, EngineCoreState } from './HybridEngineCore3D';
import {
  IconBenchmark,
  IconCheck,
  IconChevron,
  IconClose,
  IconKeyboard,
  IconLayers,
  IconLock,
  IconRules,
  IconShieldCheck
} from './Icons';

export interface SidebarNavProps {
  currentView: 'queue' | 'eval';
  onChangeView: (view: 'queue' | 'eval') => void;
  engineCoreState: EngineCoreState;
  engineCoreLabel: string;
  isOnline: boolean;
  hasConsented: boolean;
  onOpenConsent: () => void;
  hasLocalSupport: boolean;
  isDeviceReady: boolean;
  deviceAvailability: 'unavailable' | 'downloadable' | 'downloading' | 'ready';
  isInitializingDevice: boolean;
  deviceDownloadProgress: number | null;
  onInitDevice: () => void;
  rules: string[];
  rulesVersion: number;
  newRuleInput: string;
  onNewRuleInputChange: (value: string) => void;
  onAddRule: () => void;
  onDeleteRule: (idx: number) => void;
  onOpenRehearsal: () => void;
  isRulesPanelOpen: boolean;
  onToggleRulesPanel: () => void;
  onOpenShortcuts: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  currentView,
  onChangeView,
  engineCoreState,
  engineCoreLabel,
  isOnline,
  hasConsented,
  onOpenConsent,
  hasLocalSupport,
  isDeviceReady,
  deviceAvailability,
  isInitializingDevice,
  deviceDownloadProgress,
  onInitDevice,
  rules,
  rulesVersion,
  newRuleInput,
  onNewRuleInputChange,
  onAddRule,
  onDeleteRule,
  onOpenRehearsal,
  isRulesPanelOpen,
  onToggleRulesPanel,
  onOpenShortcuts,
  isMobileOpen,
  onCloseMobile
}) => {
  const [guardrailOpen, setGuardrailOpen] = useState(false);
  const guardrailRef = useRef<HTMLDivElement | null>(null);
  const guardrailBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const previousMobileFocusRef = useRef<HTMLElement | null>(null);
  const onCloseMobileRef = useRef(onCloseMobile);
  onCloseMobileRef.current = onCloseMobile;

  useEffect(() => {
    if (!guardrailOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (guardrailRef.current && !guardrailRef.current.contains(e.target as Node)) {
        setGuardrailOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setGuardrailOpen(false);
        guardrailBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc, true);
    };
  }, [guardrailOpen]);

  useEffect(() => {
    if (!isMobileOpen) return;

    const FOCUSABLE_SELECTOR =
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

    previousMobileFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rafId = window.requestAnimationFrame(() => {
      const drawer = mobileDrawerRef.current;
      if (!drawer) return;
      const closeBtn = drawer.querySelector<HTMLElement>('.sidebar-mobile-close');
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
        onCloseMobileRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const drawer = mobileDrawerRef.current;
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
      const prev = previousMobileFocusRef.current;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [isMobileOpen]);

  const onDeviceLabel =
    deviceAvailability === 'unavailable'
      ? 'Unavailable'
      : isDeviceReady || deviceAvailability === 'ready'
        ? 'Ready'
        : deviceAvailability === 'downloading' || isInitializingDevice
          ? 'Downloading'
          : 'Downloadable';

  const sidebarContent = (
    <div className="sidebar-inner">
      {/* 1. Brand & 3D Neural Core */}
      <div className="sidebar-brand">
        <HybridEngineCore3D state={engineCoreState} label={engineCoreLabel} />
        <div className="sidebar-brand__text">
          {currentView === 'queue' ? (
            <h1 className="app-title">MQuen Local</h1>
          ) : (
            <p className="app-title">MQuen Local</p>
          )}
          <span className="sidebar-brand__badge mono-metric">Release A</span>
        </div>
        {isMobileOpen && (
          <button
            type="button"
            className="sidebar-mobile-close"
            onClick={onCloseMobile}
            aria-label="Close navigation drawer"
          >
            <IconClose size={16} />
          </button>
        )}
      </div>

      {/* 2. Primary Navigation */}
      <nav className="sidebar-nav" aria-label="Primary navigation">
        <button
          type="button"
          className={`sidebar-nav-item ${currentView === 'queue' ? 'is-active' : ''}`}
          onClick={() => {
            onChangeView('queue');
            onCloseMobile();
          }}
        >
          <IconLayers size={15} />
          <span>Moderation Queue</span>
        </button>

        <button
          type="button"
          className={`sidebar-nav-item ${currentView === 'eval' ? 'is-active' : ''}`}
          onClick={() => {
            onChangeView('eval');
            onCloseMobile();
          }}
        >
          <IconBenchmark size={15} />
          <span>Eval Benchmark (/eval)</span>
        </button>
      </nav>

      {/* 3. Engine & Consent Control Card */}
      <section className="sidebar-module" aria-label="Inference Engine & Consent">
        <div className="sidebar-module__row">
          <span
            className={`status-pill ${isOnline ? 'status-pill--online' : 'status-pill--offline'}`}
          >
            <span aria-hidden="true">●</span>
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </span>

          <span
            className={`status-pill ${
              deviceAvailability === 'unavailable'
                ? 'status-pill--gemma-unsupported'
                : isDeviceReady || deviceAvailability === 'ready'
                  ? 'status-pill--gemma-ready'
                  : 'status-pill--gemma-idle'
            }`}
            title={
              deviceAvailability === 'unavailable'
                ? 'On-device Prompt API not available. Enable chrome://flags/#gemma4-for-built-in-ai in Chrome 158+.'
                : isDeviceReady || deviceAvailability === 'ready'
                  ? 'On-device model initialized and ready.'
                  : deviceAvailability === 'downloading' || isInitializingDevice
                    ? 'On-device model is currently downloading.'
                    : 'On-device model available for download.'
            }
          >
            On-Device: {onDeviceLabel}
          </span>
        </div>

        {hasLocalSupport && !isDeviceReady && (
          <TactileButton
            variant="info"
            size="sm"
            className="sidebar-full-btn"
            onClick={onInitDevice}
            disabled={isInitializingDevice}
          >
            {isInitializingDevice
              ? `Loading ${deviceDownloadProgress || 0}%`
              : 'Initialize On-Device Model'}
          </TactileButton>
        )}

        <div className="sidebar-consent-block">
          <TactileButton
            variant={hasConsented ? 'ghost' : 'secondary'}
            size="sm"
            className={`sidebar-full-btn ${hasConsented ? 'tactile-btn--consent-granted' : ''}`}
            onClick={onOpenConsent}
            title="View and configure cloud consent"
          >
            {hasConsented && <IconCheck size={14} />}
            <span>Cloud Consent: {hasConsented ? 'Granted' : 'Off (Local Only)'}</span>
          </TactileButton>

          <button
            type="button"
            className="sidebar-link-btn"
            onClick={onOpenConsent}
          >
            Review Cloud Consent
          </button>
        </div>
      </section>

      {/* 4. Collapsible Community Rules (v1) */}
      <section className="rules-accordion sidebar-rules" aria-label="Community Rules">
        <button
          type="button"
          className="rules-accordion-trigger"
          aria-expanded={isRulesPanelOpen}
          aria-controls="community-rules-panel"
          onClick={onToggleRulesPanel}
        >
          <span className="rules-accordion-title">
            <IconRules size={15} />
            <span className="rules-accordion-text">
              Community Rules (v{rulesVersion}): {rules.length} active (max 5)
            </span>
          </span>
          <span className="rules-accordion-chevron" aria-hidden="true">
            <span>{isRulesPanelOpen ? 'Hide' : 'Manage'}</span>
            <IconChevron size={14} />
          </span>
        </button>

        <div
          id="community-rules-panel"
          className={`rules-accordion-body ${isRulesPanelOpen ? 'is-open' : ''}`}
          aria-hidden={!isRulesPanelOpen}
        >
          <div className="rules-accordion-inner">
            <div className="rules-accordion-content">
              <p style={{ margin: '0 0 10px 0', fontSize: '11.5px', color: '#94a3b8' }}>
                Violations suggest <code>rule_break</code> (max 5 rules, 160 chars).
              </p>

              <ul className="rule-list">
                {rules.map((rule, idx) => (
                  <li key={idx} className="rule-item">
                    <span className="rule-item__text">
                      <strong>R{idx + 1}:</strong> {rule}
                    </span>
                    <TactileButton
                      variant="ghost"
                      size="sm"
                      className="tactile-btn--rule-remove sidebar-rule-del"
                      onClick={() => onDeleteRule(idx)}
                      aria-label={`Delete rule ${idx + 1}: ${rule}`}
                      disabled={!isRulesPanelOpen}
                    >
                      <IconClose size={13} />
                    </TactileButton>
                  </li>
                ))}
              </ul>

              {rules.length < 5 && (
                <div className="rule-form-stack">
                  <label htmlFor="new-rule-input" className="field-label">
                    Add custom rule
                  </label>
                  <input
                    id="new-rule-input"
                    className="control-input control-input--sm"
                    type="text"
                    maxLength={160}
                    value={newRuleInput}
                    onChange={(e) => onNewRuleInputChange(e.target.value)}
                    placeholder="e.g. No telegram links"
                    disabled={!isRulesPanelOpen}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onAddRule();
                    }}
                  />
                  <TactileButton
                    variant="info"
                    size="sm"
                    onClick={onAddRule}
                    disabled={!isRulesPanelOpen || !newRuleInput.trim()}
                  >
                    + Add Rule
                  </TactileButton>
                </div>
              )}

              <TactileButton
                variant="secondary"
                size="sm"
                className="sidebar-full-btn"
                style={{ marginTop: '8px' }}
                onClick={onOpenRehearsal}
                disabled={!isRulesPanelOpen}
                title="Replay draft rules against your past moderation decisions on-device"
              >
                <IconRules size={14} />
                <span>Rehearse a Rule</span>
              </TactileButton>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Sidebar Footer (Guardrail Popover + Shortcuts) */}
      <div className="sidebar-footer">
        <div
          ref={guardrailRef}
          className="guardrail-anchor"
          onMouseEnter={() => setGuardrailOpen(true)}
          onMouseLeave={() => setGuardrailOpen(false)}
        >
          <button
            ref={guardrailBtnRef}
            type="button"
            className="guardrail-badge-btn"
            aria-expanded={guardrailOpen}
            onClick={() => setGuardrailOpen((prev) => !prev)}
          >
            <IconShieldCheck size={15} />
            <span>Synthetic Data Guardrail</span>
          </button>

          {guardrailOpen && (
            <div className="guardrail-popover glass-surface" role="region" aria-label="Synthetic Data Guardrail Notice">
              <div className="guardrail-popover__title">
                <IconLock size={14} />
                <strong>Synthetic Comments Only</strong>
              </div>
              <p className="guardrail-popover__body">
                Never ingest real personal data, private user messages, or sensitive PII. A human
                moderator makes every final decision.
              </p>
              <p className="guardrail-popover__meta">
                PII regex masking scrubs emails, international phones, and @handles before any cloud
                request.
              </p>
            </div>
          )}
        </div>

        <TactileButton
          variant="secondary"
          size="sm"
          className="sidebar-shortcuts-btn"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          <span className="sidebar-shortcuts-btn__left">
            <IconKeyboard size={15} />
            <span>Shortcuts</span>
          </span>
          <span className="sidebar-shortcuts-btn__keys">
            <kbd className="kbd-key kbd-key--sm">⌘K</kbd>
            <kbd className="kbd-key kbd-key--sm">?</kbd>
          </span>
        </TactileButton>
      </div>
    </div>
  );

  return (
    <>
      <aside className="app-sidebar" aria-label="Application Sidebar">
        {sidebarContent}
      </aside>

      {isMobileOpen && (
        <div
          className="mobile-drawer-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <aside
            ref={mobileDrawerRef}
            className="app-sidebar app-sidebar--drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation Drawer"
            tabIndex={-1}
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
};

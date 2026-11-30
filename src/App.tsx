import React, { useState, useEffect, useRef, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { validateFirebaseConfig } from './ai/config';
import {
  classifyComment,
  explainComment,
  initializeOnDeviceModel,
  hasLocalLanguageModelSupport
} from './ai/moderation';
import { Comment, Label } from './core/types';
import { ModerationQueue } from './core/queue';
import { cloudConsent } from './core/consent';
import { createSyntheticComments } from './core/syntheticSamples';
import { getAllComments, saveComment, saveComments, clearAllComments } from './store/db';
import { exportCommentsToCsv, parseCommentsCsv, validateImportPayload } from './core/csv';
import { APP_ERRORS, AppErrorCode, AppErrorDetails, mapErrorToAppError } from './core/errors';
import { EvalPage } from './EvalPage';
import { TactileButton } from './components/TactileButton';
import { AccessibleModal } from './components/AccessibleModal';
import { RuleRehearsalModal } from './components/RuleRehearsalModal';
import { ToastBanner, ToastItem } from './components/ToastBanner';
import { EngineCoreState } from './components/HybridEngineCore3D';
import { ModerationCard } from './components/ModerationCard';
import { SidebarNav } from './components/SidebarNav';
import { StickyCommandDock } from './components/StickyCommandDock';
import { BentoKpiStrip } from './components/BentoKpiStrip';
import { InspectorDrawer } from './components/InspectorDrawer';
import { AnimatedCounter } from './components/AnimatedCounter';
import {
  IconClose,
  IconCopy,
  IconLightbulb,
  IconShieldAlert,
  IconSparkles,
  IconUpload
} from './components/Icons';

export type QueueFilter = 'all' | 'needs_review' | 'flagged' | 'approved' | 'removed';

interface RepeatedSystemErrorGroup {
  details: AppErrorDetails;
  count: number;
  signature: string;
}

function isFlaggedComment(comment: Comment): boolean {
  return (
    (comment.modelLabel === 'spam' ||
      comment.modelLabel === 'insult' ||
      comment.modelLabel === 'rule_break') &&
    comment.status !== 'approved' &&
    comment.status !== 'removed'
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function resolveErrorDetails(errorCode?: string): AppErrorDetails | null {
  if (!errorCode) return null;
  return APP_ERRORS[errorCode as AppErrorCode] || mapErrorToAppError(errorCode);
}

export function App() {
  const reducedMotion = useReducedMotion();
  const [currentView, setCurrentView] = useState<'queue' | 'eval'>('queue');
  const [configStatus, setConfigStatus] = useState<{ valid: boolean; missingKeys: string[] }>({
    valid: true,
    missingKeys: []
  });

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  // Section 1.8: Cloud consent is off by default on every new page load (not restored from localStorage)
  const [hasConsented, setHasConsented] = useState<boolean>(false);
  const [showConsentModal, setShowConsentModal] = useState<boolean>(false);

  // Moderator Community Rules State
  const [rules, setRules] = useState<string[]>(() => {
    const saved = localStorage.getItem('mquen_rules');
    if (!saved) {
      return ['No cryptocurrency, forex or get-rich-quick promotions'];
    }
    try {
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  });
  const [rulesVersion, setRulesVersion] = useState<number>(() => {
    return Number(localStorage.getItem('mquen_rules_version') || '1');
  });
  const [newRuleInput, setNewRuleInput] = useState<string>('');
  const [showRulesOffer, setShowRulesOffer] = useState<boolean>(false);
  const [isRulesPanelOpen, setIsRulesPanelOpen] = useState<boolean>(false);

  const [isDeviceReady, setIsDeviceReady] = useState(false);
  const [deviceAvailability, setDeviceAvailability] = useState<
    'unavailable' | 'downloadable' | 'downloading' | 'ready'
  >('unavailable');
  const [isInitializingDevice, setIsInitializingDevice] = useState(false);
  const [deviceDownloadProgress, setDeviceDownloadProgress] = useState<number | null>(null);

  const [comments, setComments] = useState<Comment[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dismissedErrorSignatures, setDismissedErrorSignatures] = useState<Set<string>>(
    () => new Set()
  );

  // Modals, Drawer & Non-blocking Toast State
  const [showAddModal, setShowAddModal] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showRehearsalModal, setShowRehearsalModal] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [inspectedCommentId, setInspectedCommentId] = useState<string | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [toast, setToast] = useState<ToastItem | null>(null);

  // Queue Filtering, Search, Batch Triage & Keyboard Focus State
  const [statusFilter, setStatusFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [focusedCommentId, setFocusedCommentId] = useState<string | null>(null);
  const [recentDecisionId, setRecentDecisionId] = useState<string | null>(null);

  // Per-card loading state
  const [explainingIds, setExplainingIds] = useState<Record<string, boolean>>({});
  const [checkingCloudIds, setCheckingCloudIds] = useState<Record<string, boolean>>({});

  const queueRef = useRef<ModerationQueue | null>(null);
  const rulesRef = useRef<string[]>(rules);
  rulesRef.current = rules;
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const decisionTimerRef = useRef<number | null>(null);
  const workspaceScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const hasLocalSupport = hasLocalLanguageModelSupport();

  const updateCloudConsent = (next: boolean) => {
    cloudConsent.setConsent(next);
    setHasConsented(next);
  };

  const showToast = (tone: ToastItem['tone'], message: string) => {
    setToast({ id: `${Date.now()}-${Math.random()}`, tone, message });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Section 1.8: Query LanguageModel.availability() with exact options
  useEffect(() => {
    let active = true;
    const checkAvailability = async () => {
      if (typeof window === 'undefined' || !('LanguageModel' in window)) {
        if (active) {
          setDeviceAvailability('unavailable');
          setIsDeviceReady(false);
        }
        return;
      }
      try {
        const LM = (
          window as unknown as { LanguageModel: { availability: (opts: unknown) => Promise<string> } }
        ).LanguageModel;
        if (typeof LM.availability === 'function') {
          const avail = await LM.availability({
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }]
          });
          if (!active) return;
          if (avail === 'readily') {
            setDeviceAvailability('ready');
            setIsDeviceReady(true);
          } else if (avail === 'after-download') {
            setDeviceAvailability('downloadable');
            setIsDeviceReady(false);
          } else if (avail === 'downloading') {
            setDeviceAvailability('downloading');
            setIsDeviceReady(false);
          } else {
            setDeviceAvailability('unavailable');
            setIsDeviceReady(false);
          }
        } else {
          if (active) {
            setDeviceAvailability('ready');
            setIsDeviceReady(true);
          }
        }
      } catch {
        if (active) {
          setDeviceAvailability('unavailable');
          setIsDeviceReady(false);
        }
      }
    };
    checkAvailability();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (decisionTimerRef.current !== null) {
        window.clearTimeout(decisionTimerRef.current);
      }
    };
  }, []);

  const flashDecisionCard = (id: string) => {
    setRecentDecisionId(id);
    if (decisionTimerRef.current !== null) {
      window.clearTimeout(decisionTimerRef.current);
    }
    decisionTimerRef.current = window.setTimeout(() => {
      setRecentDecisionId(null);
      decisionTimerRef.current = null;
    }, 380);
  };

  // Initialize Queue and load from IndexedDB
  useEffect(() => {
    cloudConsent.setConsent(false);
    const validation = validateFirebaseConfig();
    setConfigStatus({
      valid: validation.valid,
      missingKeys: [...validation.missingKeys, ...validation.invalidKeys]
    });

    const handleOnline = () => {
      setIsOnline(true);
      queueRef.current?.updateContext({ isOnline: true });
    };
    const handleOffline = () => {
      setIsOnline(false);
      queueRef.current?.updateContext({ isOnline: false });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const queue = new ModerationQueue({
      consentManager: cloudConsent,
      classifier: async (comment, route, consented, activeRules, options) => {
        try {
          const res = await classifyComment(comment.text, route, activeRules, consented, {
            signal: options?.signal,
            isConsented: options?.isConsented ?? (() => cloudConsent.hasConsented())
          });
          return {
            modelLabel: res.label,
            source: res.source,
            latencyMs: res.latencyMs
          };
        } catch (err: unknown) {
          if (options?.signal?.aborted) {
            throw err;
          }
          const mapped = mapErrorToAppError(err);
          return {
            modelLabel: 'invalid',
            source: route === 'only_cloud' ? 'in_cloud' : 'on_device',
            latencyMs: 0,
            errorCode: mapped.code
          };
        }
      },
      initialContext: {
        isOnline: navigator.onLine,
        hasConsented: false,
        rules,
        rulesVersion
      },
      onCommentUpdated: (updated) => {
        saveComment(updated).catch(console.error);
        setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      },
      onQueueChanged: (all) => {
        setComments([...all]);
      }
    });

    queueRef.current = queue;

    let isCancelled = false;

    getAllComments()
      .then((loaded) => {
        if (!isCancelled && loaded.length > 0) {
          queue.loadComments(loaded);
        }
      })
      .catch((err) => {
        console.error('Failed to load from IndexedDB:', err);
      });

    return () => {
      isCancelled = true;
      queue.dispose();
      cloudConsent.abortAllCloudRequests();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Sync consent and rules changes with queue context
  useEffect(() => {
    queueRef.current?.updateContext({
      isOnline,
      hasConsented,
      rules,
      rulesVersion
    });
  }, [isOnline, hasConsented, rules, rulesVersion]);

  // Prune stale selected IDs & inspected ID when comments change
  useEffect(() => {
    const validIds = new Set(comments.map((c) => c.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setInspectedCommentId((prev) => (prev && !validIds.has(prev) ? null : prev));
  }, [comments]);

  // Handle device initialization
  const handleInitDevice = async () => {
    setIsInitializingDevice(true);
    setDeviceDownloadProgress(0);
    setErrorMessage(null);

    try {
      await initializeOnDeviceModel((progress) => {
        setDeviceDownloadProgress(Math.round(progress * 100));
      });
      setIsDeviceReady(true);
      setDeviceAvailability('ready');
      showToast('success', 'On-device model initialized and ready.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(`Device initialization failed: ${msg}`);
    } finally {
      setIsInitializingDevice(false);
    }
  };

  // Seed 20 synthetic sample comments
  const handleLoadSamples = async () => {
    const samples = createSyntheticComments();
    await saveComments(samples);
    queueRef.current?.addComments(samples);
  };

  // Add custom comments from pasted text (enforces Section 1.6 limits)
  const handleAddPastedComments = async () => {
    const lines = pastedText.split('\n');
    const validated = validateImportPayload(lines);

    if (validated.validTexts.length === 0) {
      showToast('warning', 'No valid comments entered.');
      return;
    }

    const now = Date.now();
    const newComments: Comment[] = validated.validTexts.map((line, idx) => ({
      id: `user-${now}-${idx}`,
      text: line,
      status: 'queued',
      attempts: 0,
      rulesVersion,
      createdAt: now + idx
    }));

    await saveComments(newComments);
    queueRef.current?.addComments(newComments);
    setPastedText('');
    setShowAddModal(false);
    showToast('success', validated.message);
  };

  // File Import (.txt or .csv) (enforces Section 1.6 limits: 1MB, 500 comments, 5000 chars)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 1024 * 1024) {
      showToast(
        'error',
        `File size exceeds 1 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB). Import rejected.`
      );
      e.target.value = '';
      return;
    }

    const text = await file.text();
    let rawTexts: string[] = [];

    if (file.name.endsWith('.csv')) {
      const parsed = parseCommentsCsv(text);
      rawTexts = parsed.items.map((item) => item.text);
    } else {
      rawTexts = text.split('\n');
    }

    const validated = validateImportPayload(rawTexts, file.size);
    if (validated.validTexts.length === 0) {
      showToast('warning', validated.message || 'No valid comments found in file.');
      e.target.value = '';
      return;
    }

    const now = Date.now();
    const newComments: Comment[] = validated.validTexts.map((itemText, idx) => ({
      id: `import-${now}-${idx}`,
      text: itemText,
      status: 'queued',
      attempts: 0,
      rulesVersion,
      createdAt: now + idx
    }));

    await saveComments(newComments);
    queueRef.current?.addComments(newComments);
    setShowAddModal(false);
    e.target.value = '';
    showToast('success', `${file.name}: ${validated.message}`);
  };

  // Export CSV Safe against Formula Injection
  const handleExportCsv = () => {
    if (comments.length === 0) {
      showToast('warning', 'Queue is empty. Nothing to export.');
      return;
    }

    const csvContent = exportCommentsToCsv(comments);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'mquen_moderation_export.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('success', `Exported ${comments.length} comment(s) to CSV.`);
  };

  const handleTogglePause = () => {
    if (!queueRef.current) return;
    if (isPaused) {
      queueRef.current.resume();
      setIsPaused(false);
    } else {
      queueRef.current.pause();
      setIsPaused(true);
    }
  };

  const handleRetryFailed = () => {
    setDismissedErrorSignatures(new Set());
    queueRef.current?.retryFailed();
  };

  const handleConfirmClearAll = async () => {
    await clearAllComments();
    queueRef.current?.clearAll();
    setComments([]);
    setSelectedIds(new Set());
    setFocusedCommentId(null);
    setInspectedCommentId(null);
    setDismissedErrorSignatures(new Set());
    setShowClearConfirm(false);
    showToast('info', 'Cleared all comments from local IndexedDB.');
  };

  const handleApprove = (id: string) => {
    queueRef.current?.makeHumanDecision(id, 'approved');
    flashDecisionCard(id);
  };

  const handleRemove = (id: string) => {
    queueRef.current?.makeHumanDecision(id, 'removed');
    flashDecisionCard(id);
  };

  const handleRelabel = (id: string, newLabel: Label) => {
    queueRef.current?.relabelHumanDecision(id, newLabel);
    flashDecisionCard(id);
  };

  const toggleSelectComment = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleBatchApprove = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    for (const id of ids) {
      queueRef.current?.makeHumanDecision(id, 'approved');
    }
    setSelectedIds(new Set());
    showToast('success', `Approved ${ids.length} selected comment(s).`);
  };

  const handleBatchRemove = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    for (const id of ids) {
      queueRef.current?.makeHumanDecision(id, 'removed');
    }
    setSelectedIds(new Set());
    showToast('info', `Removed ${ids.length} selected comment(s) in this app only.`);
  };

  // Rules management
  const handleAddRule = () => {
    const trimmed = newRuleInput.trim();
    if (!trimmed || rules.length >= 5) return;

    const updated = [...rules, trimmed.slice(0, 160)];
    const newVersion = rulesVersion + 1;
    setRules(updated);
    setRulesVersion(newVersion);
    setNewRuleInput('');
    localStorage.setItem('mquen_rules', JSON.stringify(updated));
    localStorage.setItem('mquen_rules_version', String(newVersion));
    queueRef.current?.updateContext({ rules: updated, rulesVersion: newVersion });
    setShowRulesOffer(true);
  };

  const handleDeleteRule = (idx: number) => {
    const updated = rules.filter((_, i) => i !== idx);
    const newVersion = rulesVersion + 1;
    setRules(updated);
    setRulesVersion(newVersion);
    localStorage.setItem('mquen_rules', JSON.stringify(updated));
    localStorage.setItem('mquen_rules_version', String(newVersion));
    queueRef.current?.updateContext({ rules: updated, rulesVersion: newVersion });
    setShowRulesOffer(true);
  };

  const handleApplyRehearsedRules = (newRules: string[]) => {
    const newVersion = rulesVersion + 1;
    setRules(newRules);
    setRulesVersion(newVersion);
    localStorage.setItem('mquen_rules', JSON.stringify(newRules));
    localStorage.setItem('mquen_rules_version', String(newVersion));
    queueRef.current?.updateContext({ rules: newRules, rulesVersion: newVersion });
    setShowRulesOffer(true);
    showToast('success', `Applied rehearsed rules (v${newVersion}).`);
  };

  const handleReRunUnreviewed = () => {
    setDismissedErrorSignatures(new Set());
    queueRef.current?.reRunUnreviewed();
    setShowRulesOffer(false);
  };

  // On-demand Explanation
  const handleExplain = async (comment: Comment) => {
    const consentedAtStart = cloudConsent.hasConsented();
    if (!hasLocalSupport && !consentedAtStart) {
      showToast(
        'warning',
        'Explanation unavailable: on-device model is not supported and Cloud Consent is off.'
      );
      return;
    }

    const tracked = consentedAtStart ? cloudConsent.trackCloudController() : { controller: new AbortController(), release: () => {} };
    setExplainingIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      const res = await explainComment(
        comment.text,
        comment.modelLabel || 'ok',
        rulesRef.current,
        comment.route || 'prefer_device',
        cloudConsent.hasConsented(),
        {
          signal: tracked.controller.signal,
          isConsented: () => cloudConsent.hasConsented()
        }
      );

      if (res.source === 'in_cloud' && !cloudConsent.hasConsented()) {
        showToast(
          'error',
          'Cloud consent was revoked while explanation was running. Result discarded.'
        );
        return;
      }

      const explanationText = `${res.sentence} (${res.source === 'on_device' ? 'Local' : 'Cloud'}, ${res.latencyMs}ms)`;
      const merged = queueRef.current?.mergeCommentFields(comment.id, {
        explanation: explanationText
      });

      if (merged) {
        await saveComment(merged);
        setComments((prev) => prev.map((c) => (c.id === merged.id ? merged : c)));
      }
    } catch (err: unknown) {
      if (!cloudConsent.hasConsented() && String(err).includes('consent_revoked')) {
        showToast('info', 'Cloud explanation cancelled after consent revocation.');
      } else {
        const mapped = mapErrorToAppError(err);
        showToast('error', `Explanation failed: ${mapped.message}`);
      }
    } finally {
      tracked.release();
      setExplainingIds((prev) => ({ ...prev, [comment.id]: false }));
    }
  };

  // Check in Cloud
  const handleCheckInCloud = async (comment: Comment) => {
    if (!cloudConsent.hasConsented()) {
      setShowConsentModal(true);
      return;
    }

    if (!isOnline) {
      showToast('warning', 'Browser is offline. Cloud checks pause until connectivity returns.');
      return;
    }

    const tracked = cloudConsent.trackCloudController();
    setCheckingCloudIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      const res = await classifyComment(
        comment.text,
        'only_cloud',
        rulesRef.current,
        cloudConsent.hasConsented(),
        {
          signal: tracked.controller.signal,
          isConsented: () => cloudConsent.hasConsented()
        }
      );

      if (!cloudConsent.hasConsented()) {
        showToast(
          'error',
          'Cloud consent was revoked while cloud check was in flight. Result discarded.'
        );
        return;
      }

      const merged = queueRef.current?.mergeCommentFields(comment.id, {
        modelLabel: res.label,
        source: res.source,
        latencyMs: res.latencyMs,
        routeReason: 'Re-checked in cloud on demand'
      });

      if (merged) {
        await saveComment(merged);
        setComments((prev) => prev.map((c) => (c.id === merged.id ? merged : c)));
      }
    } catch (err: unknown) {
      if (!cloudConsent.hasConsented() && String(err).includes('consent_revoked')) {
        showToast('info', 'Cloud check cancelled after consent revocation.');
      } else {
        const mapped = mapErrorToAppError(err);
        showToast('error', `Cloud verification failed: ${mapped.message}`);
      }
    } finally {
      tracked.release();
      setCheckingCloudIds((prev) => ({ ...prev, [comment.id]: false }));
    }
  };

  const handleCopyErrorTroubleshooting = async (group: RepeatedSystemErrorGroup) => {
    const payload = [
      `MQuen Local System Alert: ${group.details.code}`,
      `Affected Items: ${group.count}`,
      `Message: ${group.details.message}`,
      `Next Step: ${group.details.nextStep}`
    ].join('\n');
    try {
      await navigator.clipboard.writeText(payload);
      showToast('success', `Copied ${group.details.code} troubleshooting steps.`);
    } catch {
      showToast('error', 'Clipboard access denied while copying troubleshooting steps.');
    }
  };

  // Metrics & Stats
  const stats = useMemo(() => {
    const total = comments.length;
    const queued = comments.filter((c) => c.status === 'queued').length;
    const running = comments.filter((c) => c.status === 'running').length;
    const waitingNetwork = comments.filter((c) => c.status === 'waiting_network').length;
    const needsReview = comments.filter((c) => c.status === 'needs_review').length;
    const approved = comments.filter((c) => c.status === 'approved').length;
    const removed = comments.filter((c) => c.status === 'removed').length;
    const failed = comments.filter((c) => c.status === 'failed').length;
    const flagged = comments.filter(isFlaggedComment).length;

    const completed = approved + removed + needsReview + failed;
    const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

    const latencies = comments
      .map((c) => c.latencyMs)
      .filter((l): l is number => l !== undefined && l > 0);
    const avgLatency =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 8000;
    const etaSeconds = Math.round((queued * avgLatency) / 1000);

    return {
      total,
      queued,
      running,
      waitingNetwork,
      needsReview,
      approved,
      removed,
      failed,
      flagged,
      completed,
      progressPercent,
      avgLatency,
      etaSeconds
    };
  }, [comments]);

  // Deduplicate repeated system errors across failed items (>= 2 items sharing the same error code)
  const { repeatedSystemErrors, deduplicatedErrorCodes } = useMemo(() => {
    const grouped = new Map<string, { details: AppErrorDetails; count: number }>();

    for (const c of comments) {
      if (c.status !== 'failed' || !c.errorCode) continue;
      const details = resolveErrorDetails(c.errorCode);
      if (!details) continue;
      const existing = grouped.get(details.code);
      if (existing) {
        existing.count += 1;
      } else {
        grouped.set(details.code, { details, count: 1 });
      }
    }

    const groups: RepeatedSystemErrorGroup[] = [];
    const dedupedCodes = new Set<string>();

    for (const { details, count } of grouped.values()) {
      if (count >= 2) {
        dedupedCodes.add(details.code);
        groups.push({
          details,
          count,
          signature: `${details.code}:${count}`
        });
      }
    }

    return { repeatedSystemErrors: groups, deduplicatedErrorCodes: dedupedCodes };
  }, [comments]);

  const visibleSystemAlerts = repeatedSystemErrors.filter(
    (group) => !dismissedErrorSignatures.has(group.signature)
  );

  // Priority sorting: Flagged violations first -> pending -> ok -> finalized
  const sortedComments = useMemo(() => {
    const priority = (c: Comment): number => {
      if (c.status === 'approved' || c.status === 'removed') return 4;
      if (c.modelLabel === 'spam' || c.modelLabel === 'insult' || c.modelLabel === 'rule_break') {
        return 1;
      }
      if (c.status === 'needs_review' || c.modelLabel === 'unsure' || c.modelLabel === 'invalid') {
        return 2;
      }
      if (c.modelLabel === 'ok') return 3;
      return 2;
    };

    return [...comments].sort((a, b) => priority(a) - priority(b));
  }, [comments]);

  const filteredComments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sortedComments.filter((comment) => {
      if (statusFilter === 'needs_review' && comment.status !== 'needs_review') return false;
      if (statusFilter === 'flagged' && !isFlaggedComment(comment)) return false;
      if (statusFilter === 'approved' && comment.status !== 'approved') return false;
      if (statusFilter === 'removed' && comment.status !== 'removed') return false;

      if (!query) return true;
      return (
        comment.text.toLowerCase().includes(query) ||
        comment.id.toLowerCase().includes(query) ||
        (comment.modelLabel && comment.modelLabel.toLowerCase().includes(query)) ||
        (comment.humanLabel && comment.humanLabel.toLowerCase().includes(query))
      );
    });
  }, [sortedComments, statusFilter, searchQuery]);

  const inspectedComment = useMemo(
    () => (inspectedCommentId ? comments.find((c) => c.id === inspectedCommentId) || null : null),
    [comments, inspectedCommentId]
  );

  const resetFilters = () => {
    setStatusFilter('all');
    setSearchQuery('');
  };

  // Keyboard Triage & Cmd+K Search Focus Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd+K / Ctrl+K focuses search in queue view
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (currentView === 'queue') {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
        return;
      }

      if (currentView !== 'queue') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        showAddModal ||
        showConsentModal ||
        showClearConfirm ||
        showShortcutsModal ||
        showRehearsalModal
      ) {
        return;
      }
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;

      if (e.key === 'Escape' && inspectedCommentId) {
        e.preventDefault();
        setInspectedCommentId(null);
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
        return;
      }

      if (filteredComments.length === 0) return;

      const currentIdx = focusedCommentId
        ? filteredComments.findIndex((c) => c.id === focusedCommentId)
        : -1;

      const reduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (e.key === 'j') {
        e.preventDefault();
        const nextIdx = currentIdx < filteredComments.length - 1 ? currentIdx + 1 : 0;
        const nextId = filteredComments[nextIdx].id;
        setFocusedCommentId(nextId);
        cardRefs.current[nextId]?.scrollIntoView({
          block: 'nearest',
          behavior: reduced ? 'auto' : 'smooth'
        });
        return;
      }

      if (e.key === 'k') {
        e.preventDefault();
        const prevIdx = currentIdx > 0 ? currentIdx - 1 : filteredComments.length - 1;
        const prevId = filteredComments[prevIdx].id;
        setFocusedCommentId(prevId);
        cardRefs.current[prevId]?.scrollIntoView({
          block: 'nearest',
          behavior: reduced ? 'auto' : 'smooth'
        });
        return;
      }

      if (currentIdx === -1) return;
      const focusedComment = filteredComments[currentIdx];

      if (e.key === 'a') {
        e.preventDefault();
        if (focusedComment.status !== 'approved') {
          handleApprove(focusedComment.id);
        }
        return;
      }

      if (e.key === 'r') {
        e.preventDefault();
        if (focusedComment.status !== 'removed') {
          handleRemove(focusedComment.id);
        }
        return;
      }

      if (e.key === 'e') {
        e.preventDefault();
        if (focusedComment.modelLabel && !explainingIds[focusedComment.id]) {
          handleExplain(focusedComment);
        }
        return;
      }

      if (e.key === 'i') {
        e.preventDefault();
        setInspectedCommentId((prev) =>
          prev === focusedComment.id ? null : focusedComment.id
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentView,
    showAddModal,
    showConsentModal,
    showClearConfirm,
    showShortcutsModal,
    showRehearsalModal,
    inspectedCommentId,
    filteredComments,
    focusedCommentId,
    explainingIds
  ]);

  const filterChips: Array<{ key: QueueFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: stats.total },
    { key: 'needs_review', label: 'Needs Review', count: stats.needsReview },
    { key: 'flagged', label: 'Flagged', count: stats.flagged },
    { key: 'approved', label: 'Approved', count: stats.approved },
    { key: 'removed', label: 'Removed', count: stats.removed }
  ];

  const isFiltered = statusFilter !== 'all' || searchQuery.trim().length > 0;

  const hasCheckingCloud = Object.values(checkingCloudIds).some(Boolean);
  const hasExplaining = Object.values(explainingIds).some(Boolean);
  const engineCoreState: EngineCoreState =
    hasCheckingCloud || (stats.running > 0 && hasConsented && !isDeviceReady)
      ? 'cloud'
      : stats.running > 0 ||
          isInitializingDevice ||
          deviceAvailability === 'downloading' ||
          hasExplaining
        ? 'running'
        : stats.failed > 0 ||
            Boolean(errorMessage) ||
            !configStatus.valid ||
            (deviceAvailability === 'unavailable' && !hasConsented)
          ? 'error'
          : 'ready';

  const engineCoreLabel = `Hybrid Engine Core: ${
    engineCoreState === 'cloud'
      ? 'Cloud Inference Active'
      : engineCoreState === 'running'
        ? 'Processing Active'
        : engineCoreState === 'error'
          ? 'Attention or Missing Config'
          : 'Ready'
  }`;

  return (
    <div className="app-shell-grid">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Left Navigation & Engine Control Sidebar */}
      <SidebarNav
        currentView={currentView}
        onChangeView={setCurrentView}
        engineCoreState={engineCoreState}
        engineCoreLabel={engineCoreLabel}
        isOnline={isOnline}
        hasConsented={hasConsented}
        onOpenConsent={() => setShowConsentModal(true)}
        hasLocalSupport={hasLocalSupport}
        isDeviceReady={isDeviceReady}
        deviceAvailability={deviceAvailability}
        isInitializingDevice={isInitializingDevice}
        deviceDownloadProgress={deviceDownloadProgress}
        onInitDevice={handleInitDevice}
        rules={rules}
        rulesVersion={rulesVersion}
        newRuleInput={newRuleInput}
        onNewRuleInputChange={setNewRuleInput}
        onAddRule={handleAddRule}
        onDeleteRule={handleDeleteRule}
        onOpenRehearsal={() => setShowRehearsalModal(true)}
        isRulesPanelOpen={isRulesPanelOpen}
        onToggleRulesPanel={() => setIsRulesPanelOpen((prev) => !prev)}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Right Main Workspace */}
      <div className="main-workspace">
        {currentView === 'eval' ? (
          <main id="main-content" tabIndex={-1} className="workspace-scroll workspace-scroll--eval">
            <EvalPage
              onBackToQueue={() => setCurrentView('queue')}
              hasConsented={hasConsented}
              onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
            />
          </main>
        ) : (
          <div className="workspace-scroll" ref={workspaceScrollRef}>
            {/* Sticky Collapsing Command Header */}
            <StickyCommandDock
              scrollContainerRef={workspaceScrollRef}
              searchInputRef={searchInputRef}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              isPaused={isPaused}
              failedCount={stats.failed}
              configStatus={configStatus}
              errorMessage={errorMessage}
              onDismissErrorMessage={() => setErrorMessage(null)}
              onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
              onLoadSamples={handleLoadSamples}
              onOpenAddModal={() => setShowAddModal(true)}
              onExportCsv={handleExportCsv}
              onTogglePause={handleTogglePause}
              onRetryFailed={handleRetryFailed}
              onOpenClearConfirm={() => setShowClearConfirm(true)}
            />

            <main id="main-content" tabIndex={-1} className="workspace-body">
              <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

              {/* Deduplicated System Alert Bar (when >=2 items share the same error code) */}
              {visibleSystemAlerts.map((group) => (
                <div key={group.signature} className="system-alert-banner" role="alert">
                  <div className="system-alert-banner__main">
                    <div className="system-alert-banner__header">
                      <span className="system-alert-banner__badge">
                        <IconShieldAlert size={15} />
                        <span>System Alert</span>
                      </span>
                      <code className="mono-chip mono-chip--danger">{group.details.code}</code>
                      <span className="mono-chip mono-chip--subtle">
                        <AnimatedCounter value={group.count} /> items affected
                      </span>
                    </div>
                    <p className="system-alert-banner__message">{group.details.message}</p>
                    <p className="system-alert-banner__next">
                      <IconLightbulb size={14} />
                      <span>
                        <strong>Next Step:</strong> {group.details.nextStep}
                      </span>
                    </p>
                  </div>
                  <div className="system-alert-banner__actions">
                    <TactileButton
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopyErrorTroubleshooting(group)}
                    >
                      <IconCopy size={14} />
                      <span>Copy Troubleshooting</span>
                    </TactileButton>
                    <TactileButton
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setDismissedErrorSignatures((prev) => new Set(prev).add(group.signature))
                      }
                      aria-label={`Dismiss ${group.details.code} system alert`}
                    >
                      <IconClose size={14} />
                      <span>Dismiss</span>
                    </TactileButton>
                  </div>
                </div>
              ))}

              {/* Rules Update Re-run Offer Banner */}
              {showRulesOffer && (
                <div className="rules-offer-banner">
                  <div>
                    <strong style={{ color: '#a5b4fc' }}>Rules updated (v{rulesVersion}):</strong>{' '}
                    <span style={{ color: '#e2e8f0', fontSize: '13px' }}>
                      Would you like to re-run classification for unreviewed items using the new
                      rules?
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <TactileButton variant="indigo" size="sm" onClick={handleReRunUnreviewed}>
                      Re-run Unreviewed
                    </TactileButton>
                    <TactileButton
                      variant="secondary"
                      size="sm"
                      className="tactile-btn--dismiss-indigo"
                      onClick={() => setShowRulesOffer(false)}
                    >
                      Dismiss
                    </TactileButton>
                  </div>
                </div>
              )}

              {/* 4-Card Bento KPI Strip */}
              <BentoKpiStrip stats={stats} />

              {/* Animated Filter Bar */}
              <div className="filter-bar" role="region" aria-label="Queue Filters">
                <div
                  className="filter-chips-group"
                  role="group"
                  aria-label="Filter comments by status"
                >
                  {filterChips.map((chip) => {
                    const isActive = statusFilter === chip.key;
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        className="filter-chip"
                        aria-pressed={isActive}
                        onClick={() => setStatusFilter(chip.key)}
                      >
                        {isActive && (
                          <motion.span
                            layoutId={reducedMotion ? undefined : 'activeFilterPill'}
                            className="filter-chip__active-bg"
                            aria-hidden="true"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          />
                        )}
                        <span className="filter-chip__content">
                          <span>{chip.label}</span>
                          <span className="mono-metric">({chip.count})</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <span className="filter-bar__meta">
                  {isFiltered
                    ? `Filtered from ${sortedComments.length} total items`
                    : 'Sorted: Flagged violations first, then pending, OK, finalized'}
                </span>
              </div>

              {/* Human-Initiated Batch Triage Bar (mounted ONLY when selectedIds.size > 0) */}
              {selectedIds.size > 0 && (
                <div
                  className="batch-triage-bar"
                  role="region"
                  aria-label="Batch Triage Actions"
                >
                  <span className="batch-triage-bar__count">
                    {selectedIds.size} comment{selectedIds.size === 1 ? '' : 's'} selected
                  </span>
                  <div className="batch-triage-bar__actions">
                    <TactileButton variant="success" size="sm" onClick={handleBatchApprove}>
                      Approve Selected
                    </TactileButton>
                    <TactileButton variant="danger" size="sm" onClick={handleBatchRemove}>
                      Remove Selected (in this app only)
                    </TactileButton>
                    <TactileButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      Clear Selection
                    </TactileButton>
                  </div>
                </div>
              )}

              {/* Split-Pane Master-Detail Queue */}
              <div
                className={`split-pane-layout ${
                  inspectedComment ? 'split-pane-layout--has-inspector' : ''
                }`}
              >
                <section className="split-pane-master" aria-labelledby="queue-heading">
                  <div className="queue-section-header">
                    <h2 id="queue-heading" className="queue-section-title">
                      Moderation Queue ({filteredComments.length})
                    </h2>
                    {filteredComments.length > 0 && (
                      <span className="queue-section-hint">
                        Click any card to inspect PII masking &amp; rationale
                      </span>
                    )}
                  </div>

                  {sortedComments.length === 0 ? (
                    <div className="empty-state-box">
                      <div className="empty-state-glow" aria-hidden="true" />
                      <h3 className="empty-state-title">Moderation Queue Ready</h3>
                      <p className="empty-state-desc">
                        Load the 20 synthetic sample comments to benchmark local + hybrid routing, or
                        import your own test lines.
                      </p>
                      <div className="empty-state-actions">
                        <TactileButton variant="primary" onClick={handleLoadSamples}>
                          <IconSparkles size={15} />
                          <span>+ Load 20 Synthetic Samples</span>
                        </TactileButton>
                        <TactileButton variant="secondary" onClick={() => setShowAddModal(true)}>
                          <IconUpload size={15} />
                          <span>+ Add / Import Comments</span>
                        </TactileButton>
                      </div>
                    </div>
                  ) : filteredComments.length === 0 ? (
                    <div className="empty-state-box">
                      <p style={{ margin: 0 }}>
                        No comments match the current filter or search query.
                      </p>
                      <TactileButton variant="info" onClick={resetFilters}>
                        Reset Filters
                      </TactileButton>
                    </div>
                  ) : (
                    <div className="queue-list">
                      <AnimatePresence mode="popLayout">
                        {filteredComments.map((comment) => {
                          const errorDetails = resolveErrorDetails(comment.errorCode);
                          const isErrorDeduplicated = Boolean(
                            errorDetails && deduplicatedErrorCodes.has(errorDetails.code)
                          );

                          return (
                            <ModerationCard
                              key={comment.id}
                              ref={(el) => {
                                cardRefs.current[comment.id] = el;
                              }}
                              comment={comment}
                              isSelected={selectedIds.has(comment.id)}
                              isFocused={focusedCommentId === comment.id}
                              isInspected={inspectedCommentId === comment.id}
                              isFlashing={recentDecisionId === comment.id}
                              isExplaining={explainingIds[comment.id] || false}
                              isCheckingCloud={checkingCloudIds[comment.id] || false}
                              isOnline={isOnline}
                              hasConsented={hasConsented}
                              errorDetails={errorDetails}
                              isErrorDeduplicated={isErrorDeduplicated}
                              onInspect={(id) =>
                                setInspectedCommentId((prev) => (prev === id ? null : id))
                              }
                              onToggleSelect={toggleSelectComment}
                              onApprove={handleApprove}
                              onRemove={handleRemove}
                              onExplain={handleExplain}
                              onCheckInCloud={handleCheckInCloud}
                              onRelabel={handleRelabel}
                            />
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  )}
                </section>

                {/* Right Slide-Over Inspector Drawer */}
                <AnimatePresence>
                  {inspectedComment && (
                    <InspectorDrawer
                      comment={inspectedComment}
                      errorDetails={resolveErrorDetails(inspectedComment.errorCode)}
                      isExplaining={explainingIds[inspectedComment.id] || false}
                      isCheckingCloud={checkingCloudIds[inspectedComment.id] || false}
                      isOnline={isOnline}
                      hasConsented={hasConsented}
                      onClose={() => setInspectedCommentId(null)}
                      onApprove={handleApprove}
                      onRemove={handleRemove}
                      onExplain={handleExplain}
                      onCheckInCloud={handleCheckInCloud}
                      onRelabel={handleRelabel}
                    />
                  )}
                </AnimatePresence>
              </div>
            </main>
          </div>
        )}
      </div>

      {/* Add / Import Comments Modal */}
      <AccessibleModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        titleId="add-comments-title"
        title="Add or Import Comments"
        maxWidth="600px"
        footer={
          <>
            <TactileButton variant="secondary" onClick={() => setShowAddModal(false)}>
              Cancel
            </TactileButton>
            <TactileButton
              variant="primary"
              onClick={handleAddPastedComments}
              disabled={!pastedText.trim()}
            >
              Add to Queue
            </TactileButton>
          </>
        }
      >
        <p style={{ margin: '0 0 14px 0', fontSize: '13px', color: '#94a3b8' }}>
          Paste one or multiple comments below (one per line), or upload a <code>.txt</code> or{' '}
          <code>.csv</code> file. All ingested comments are treated as untrusted text.
        </p>

        <div style={{ marginBottom: '16px' }}>
          <label
            htmlFor="paste-comments-textarea"
            className="field-label"
            style={{ marginBottom: '6px' }}
          >
            Comments (one per line):
          </label>
          <textarea
            id="paste-comments-textarea"
            className="control-textarea"
            rows={5}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder="Paste comments here (one per line)..."
          />
        </div>

        <div>
          <label
            htmlFor="import-comments-file"
            className="field-label"
            style={{ marginBottom: '6px' }}
          >
            Or import from file (.txt or .csv):
          </label>
          <input
            id="import-comments-file"
            type="file"
            accept=".txt,.csv"
            className="control-file"
            onChange={handleFileUpload}
          />
        </div>
      </AccessibleModal>

      {/* Cloud Consent Modal */}
      <AccessibleModal
        isOpen={showConsentModal}
        onClose={() => setShowConsentModal(false)}
        titleId="consent-title"
        title="Cloud AI Consent & Terms"
        maxWidth="520px"
        footer={
          <>
            {hasConsented ? (
              <TactileButton
                variant="danger"
                onClick={() => {
                  updateCloudConsent(false);
                  setShowConsentModal(false);
                  showToast(
                    'info',
                    'Cloud consent revoked. Queued and active cloud items moved to manual review.'
                  );
                }}
              >
                Revoke Cloud Consent
              </TactileButton>
            ) : (
              <TactileButton
                variant="primary"
                onClick={() => {
                  updateCloudConsent(true);
                  setShowConsentModal(false);
                  showToast('success', 'Cloud consent enabled for fallback classification.');
                }}
              >
                I Agree & Enable Cloud
              </TactileButton>
            )}

            <TactileButton variant="secondary" onClick={() => setShowConsentModal(false)}>
              Close
            </TactileButton>
          </>
        }
      >
        <p style={{ margin: '0 0 14px 0', fontSize: '14px', lineHeight: '1.5', color: '#cbd5e1' }}>
          MQuen Local runs strictly on-device by default. Enabling cloud fallback transmits
          non-Latin or complex text to Google&apos;s Gemini 3.5 Flash Lite via Firebase AI Logic.
        </p>

        <div
          style={{
            backgroundColor: 'rgba(5, 7, 10, 0.72)',
            padding: '14px',
            borderRadius: '8px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            marginBottom: '16px',
            fontSize: '13px',
            color: '#cbd5e1',
            lineHeight: '1.5'
          }}
        >
          <strong style={{ color: '#fbbf24' }}>Please confirm the following three criteria:</strong>
          <ul style={{ margin: '8px 0 0 0', paddingLeft: '20px' }}>
            <li>Free-tier content sent to cloud may be used by Google and read by human reviewers.</li>
            <li>You are moderating synthetic or non-personal text only (no real personal data).</li>
            <li>
              You are <strong>not</strong> located in the EEA, UK, or Switzerland.
            </li>
          </ul>
        </div>

        <p style={{ margin: 0, fontSize: '12px', color: '#94a3b8' }}>
          <em>
            Consent is off by default and revocable at any time. Revoking consent immediately stops
            all queued cloud processing.
          </em>
        </p>
      </AccessibleModal>

      {/* Clear All Confirmation Modal (replaces window.confirm) */}
      <AccessibleModal
        isOpen={showClearConfirm}
        onClose={() => setShowClearConfirm(false)}
        titleId="clear-confirm-title"
        title="Clear All Comments?"
        maxWidth="460px"
        footer={
          <>
            <TactileButton variant="secondary" onClick={() => setShowClearConfirm(false)}>
              Cancel
            </TactileButton>
            <TactileButton variant="danger" onClick={handleConfirmClearAll}>
              Confirm Clear All
            </TactileButton>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: '14px', color: '#cbd5e1', lineHeight: '1.5' }}>
          This removes all <span className="mono-metric">{comments.length}</span> queued and reviewed
          comment(s) from local IndexedDB storage in this browser.
        </p>
      </AccessibleModal>

      {/* Keyboard Shortcuts Modal (?) */}
      <AccessibleModal
        isOpen={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
        titleId="shortcuts-title"
        title="Keyboard Triage Shortcuts"
        maxWidth="480px"
        footer={
          <TactileButton variant="secondary" onClick={() => setShowShortcutsModal(false)}>
            Close
          </TactileButton>
        }
      >
        <p style={{ margin: '0 0 14px 0', fontSize: '13px', color: '#94a3b8' }}>
          Shortcuts work when no text field or dialog is focused. Decisions always require explicit
          human input.
        </p>
        <ul className="shortcuts-list">
          <li className="shortcut-row">
            <span>Focus search input</span>
            <kbd className="kbd-key">⌘K</kbd>
          </li>
          <li className="shortcut-row">
            <span>Focus next visible comment</span>
            <kbd className="kbd-key">j</kbd>
          </li>
          <li className="shortcut-row">
            <span>Focus previous visible comment</span>
            <kbd className="kbd-key">k</kbd>
          </li>
          <li className="shortcut-row">
            <span>Approve focused comment</span>
            <kbd className="kbd-key">a</kbd>
          </li>
          <li className="shortcut-row">
            <span>Remove focused comment (in this app only)</span>
            <kbd className="kbd-key">r</kbd>
          </li>
          <li className="shortcut-row">
            <span>Explain focused comment</span>
            <kbd className="kbd-key">e</kbd>
          </li>
          <li className="shortcut-row">
            <span>Inspect focused comment</span>
            <kbd className="kbd-key">i</kbd>
          </li>
          <li className="shortcut-row">
            <span>Toggle this shortcuts dialog</span>
            <kbd className="kbd-key">?</kbd>
          </li>
          <li className="shortcut-row">
            <span>Close active dialog or inspector</span>
            <kbd className="kbd-key">Esc</kbd>
          </li>
        </ul>
      </AccessibleModal>

      {/* Rule Rehearsal Modal */}
      <RuleRehearsalModal
        isOpen={showRehearsalModal}
        onClose={() => setShowRehearsalModal(false)}
        comments={comments}
        currentRules={rules}
        currentRulesVersion={rulesVersion}
        hasLocalSupport={hasLocalSupport}
        queue={queueRef.current}
        onApplyRules={handleApplyRehearsedRules}
      />
    </div>
  );
}

export default App;

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { validateFirebaseConfig } from './ai/config';
import {
  classifyComment,
  explainComment,
  initializeOnDeviceModel,
  hasLocalLanguageModelSupport
} from './ai/moderation';
import { Comment, Label, VALID_LABELS, Status } from './core/types';
import { ModerationQueue } from './core/queue';
import { createSyntheticComments } from './core/syntheticSamples';
import { getAllComments, saveComment, saveComments, clearAllComments } from './store/db';
import { exportCommentsToCsv, parseCommentsCsv, validateImportPayload } from './core/csv';
import { APP_ERRORS, mapErrorToAppError, AppErrorCode } from './core/errors';
import { EvalPage } from './EvalPage';
import { TactileButton } from './components/TactileButton';
import { AccessibleModal } from './components/AccessibleModal';
import { RuleRehearsalModal } from './components/RuleRehearsalModal';
import { ToastBanner, ToastItem } from './components/ToastBanner';
import {
  IconAlert,
  IconBenchmark,
  IconCheck,
  IconChevron,
  IconClock,
  IconClose,
  IconCloud,
  IconCpu,
  IconDownload,
  IconInfo,
  IconKeyboard,
  IconLightbulb,
  IconLock,
  IconMessage,
  IconPause,
  IconPlay,
  IconRules,
  IconSearch
} from './components/Icons';

export type QueueFilter = 'all' | 'needs_review' | 'flagged' | 'approved' | 'removed';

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

export function App() {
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
  const [deviceAvailability, setDeviceAvailability] = useState<'unavailable' | 'downloadable' | 'downloading' | 'ready'>('unavailable');
  const [isInitializingDevice, setIsInitializingDevice] = useState(false);
  const [deviceDownloadProgress, setDeviceDownloadProgress] = useState<number | null>(null);

  const [comments, setComments] = useState<Comment[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modals & Non-blocking Toast State
  const [showAddModal, setShowAddModal] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showRehearsalModal, setShowRehearsalModal] = useState(false);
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

  const hasLocalSupport = hasLocalLanguageModelSupport();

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
        const LM = (window as unknown as { LanguageModel: { availability: (opts: unknown) => Promise<string> } }).LanguageModel;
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
    const validation = validateFirebaseConfig();
    setConfigStatus({
      valid: validation.valid,
      missingKeys: validation.missingKeys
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
      classifier: async (comment, route, consented, activeRules) => {
        try {
          const res = await classifyComment(comment.text, route, activeRules, consented);
          return {
            modelLabel: res.label,
            source: res.source,
            latencyMs: res.latencyMs
          };
        } catch (err: unknown) {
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
        hasConsented,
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

    // Load persisted comments from IndexedDB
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
      queue.pause();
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

  // Prune stale selected IDs when comments change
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
      showToast('error', `File size exceeds 1 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB). Import rejected.`);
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
    queueRef.current?.retryFailed();
  };

  const handleConfirmClearAll = async () => {
    await clearAllComments();
    queueRef.current?.clearAll();
    setComments([]);
    setSelectedIds(new Set());
    setFocusedCommentId(null);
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
    queueRef.current?.reRunUnreviewed();
    setShowRulesOffer(false);
  };

  // On-demand Explanation
  const handleExplain = async (comment: Comment) => {
    // Section 1.8: If no local model and consent is off, show unavailable without saving
    if (!hasLocalSupport && !hasConsented) {
      showToast('warning', 'Explanation unavailable: on-device model is not supported and Cloud Consent is off.');
      return;
    }

    setExplainingIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      const res = await explainComment(
        comment.text,
        comment.modelLabel || 'ok',
        rulesRef.current,
        comment.route || 'prefer_device',
        hasConsented
      );

      // Section 1.3: Re-check consent upon return
      if (res.source === 'in_cloud' && !hasConsented) {
        showToast('error', 'Cloud consent was revoked while explanation was running. Result discarded.');
        return;
      }

      // Section 1.3: Merge ONLY explanation field into current comment - never touch status or human decision
      const explanationText = `${res.sentence} (${res.source === 'on_device' ? 'Local' : 'Cloud'}, ${res.latencyMs}ms)`;
      const merged = queueRef.current?.mergeCommentFields(comment.id, {
        explanation: explanationText
      });

      if (merged) {
        await saveComment(merged);
        setComments((prev) => prev.map((c) => (c.id === merged.id ? merged : c)));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Explanation failed: ${msg}`);
    } finally {
      setExplainingIds((prev) => ({ ...prev, [comment.id]: false }));
    }
  };

  // Check in Cloud
  const handleCheckInCloud = async (comment: Comment) => {
    if (!hasConsented) {
      setShowConsentModal(true);
      return;
    }

    if (!isOnline) {
      showToast('warning', 'Browser is offline. Cloud checks pause until connectivity returns.');
      return;
    }

    setCheckingCloudIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      const res = await classifyComment(comment.text, 'only_cloud', rulesRef.current, hasConsented);

      // Section 1.3: Re-check consent upon return
      if (!hasConsented) {
        showToast('error', 'Cloud consent was revoked while cloud check was in flight. Result discarded.');
        return;
      }

      // Section 1.3: Merge only classification fields into current comment - never touch status or human decision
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
      const msg = err instanceof Error ? err.message : String(err);
      showToast('error', `Cloud verification failed: ${msg}`);
    } finally {
      setCheckingCloudIds((prev) => ({ ...prev, [comment.id]: false }));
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

  const resetFilters = () => {
    setStatusFilter('all');
    setSearchQuery('');
  };

  // Keyboard Triage Shortcuts (j / k / a / r / e / ?)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (currentView !== 'queue') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (showAddModal || showConsentModal || showClearConfirm || showShortcutsModal) return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;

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
    filteredComments,
    focusedCommentId,
    explainingIds
  ]);

  const getStatusBadge = (status: Status) => {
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
  };

  const getLabelColor = (label?: string) => {
    switch (label) {
      case 'ok':
        return '#34d399';
      case 'spam':
        return '#f87171';
      case 'insult':
        return '#fb7185';
      case 'rule_break':
        return '#fbbf24';
      case 'unsure':
        return '#c084fc';
      default:
        return '#94a3b8';
    }
  };

  const filterChips: Array<{ key: QueueFilter; label: string; count: number }> = [
    { key: 'all', label: 'All', count: stats.total },
    { key: 'needs_review', label: 'Needs Review', count: stats.needsReview },
    { key: 'flagged', label: 'Flagged', count: stats.flagged },
    { key: 'approved', label: 'Approved', count: stats.approved },
    { key: 'removed', label: 'Removed', count: stats.removed }
  ];

  const isFiltered = statusFilter !== 'all' || searchQuery.trim().length > 0;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Header Bar */}
      <header className="app-header">
        <div>
          {currentView === 'queue' ? (
            <h1 className="app-title">MQuen Local</h1>
          ) : (
            <p className="app-title" style={{ fontWeight: 700 }}>
              MQuen Local
            </p>
          )}
          <p className="app-subtitle">In-browser hybrid comment moderation queue (Release A).</p>
        </div>

        {/* Status Indicators & View Switch */}
        <div className="header-status-group">
          <span
            className={`status-pill ${isOnline ? 'status-pill--online' : 'status-pill--offline'}`}
          >
            <span aria-hidden="true">●</span>
            <span>{isOnline ? 'Online' : 'Offline'}</span>
          </span>

          <TactileButton
            variant={hasConsented ? 'ghost' : 'secondary'}
            size="sm"
            className={hasConsented ? 'tactile-btn--consent-granted' : ''}
            onClick={() => setShowConsentModal(true)}
            title="View and configure cloud consent"
          >
            {hasConsented && <IconCheck size={14} />}
            <span>Cloud Consent: {hasConsented ? 'Granted' : 'Off (Local Only)'}</span>
          </TactileButton>

          {/* Section 1.8: Accurate On-Device Model Status */}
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
                    : 'On-device model available for download. Click Initialize to download and load.'
            }
          >
            On-Device:{' '}
            {deviceAvailability === 'unavailable'
              ? 'Unavailable'
              : isDeviceReady || deviceAvailability === 'ready'
                ? 'Ready'
                : deviceAvailability === 'downloading' || isInitializingDevice
                  ? 'Downloading'
                  : 'Downloadable'}
          </span>

          {hasLocalSupport && !isDeviceReady && (
            <TactileButton
              variant="primary"
              size="sm"
              onClick={handleInitDevice}
              disabled={isInitializingDevice}
            >
              {isInitializingDevice
                ? `Loading ${deviceDownloadProgress || 0}%`
                : 'Initialize On-Device Model'}
            </TactileButton>
          )}

          {currentView === 'queue' && (
            <TactileButton
              variant="secondary"
              size="sm"
              onClick={() => setShowShortcutsModal(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <IconKeyboard size={15} />
              <span>Shortcuts (?)</span>
            </TactileButton>
          )}

          <TactileButton
            variant={currentView === 'eval' ? 'info' : 'secondary'}
            size="sm"
            onClick={() => setCurrentView(currentView === 'queue' ? 'eval' : 'queue')}
          >
            {currentView === 'queue' ? (
              <>
                <IconBenchmark size={15} />
                <span>Eval Benchmark (/eval)</span>
              </>
            ) : (
              <span>← Back to Queue</span>
            )}
          </TactileButton>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {currentView === 'eval' ? (
          <EvalPage onBackToQueue={() => setCurrentView('queue')} hasConsented={hasConsented} />
        ) : (
          <>
            <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

            {/* Synthetic Text Banner */}
            <div className="synthetic-banner">
              <div>
                <strong className="synthetic-banner__title">
                  <IconAlert size={15} />
                  <span>Synthetic Comments Only:</span>
                </strong>{' '}
                In accordance with project guardrails, never ingest real personal data, private user
                messages, or sensitive PII. A human moderator makes every final decision.
              </div>
              <div className="synthetic-banner__meta">
                <IconLock size={14} />
                <span>
                  PII regex masking is applied to cloud payloads (emails, international phones,
                  @handles masked).
                </span>
              </div>
            </div>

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

            {/* Collapsible Moderator Rules Panel */}
            <div className="rules-accordion">
              <button
                type="button"
                className="rules-accordion-trigger"
                aria-expanded={isRulesPanelOpen}
                aria-controls="community-rules-panel"
                onClick={() => setIsRulesPanelOpen((prev) => !prev)}
              >
                <span className="rules-accordion-title">
                  <IconRules size={16} />
                  <span>
                    Community Rules (v{rulesVersion}): {rules.length} active (max 5)
                  </span>
                </span>
                <span className="rules-accordion-chevron" aria-hidden="true">
                  <span>{isRulesPanelOpen ? 'Hide' : 'Manage'}</span>
                  <IconChevron size={16} />
                </span>
              </button>

              <div
                id="community-rules-panel"
                className={`rules-accordion-body ${isRulesPanelOpen ? 'is-open' : ''}`}
                aria-hidden={!isRulesPanelOpen}
              >
                <div className="rules-accordion-inner">
                  <div className="rules-accordion-content">
                    <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#94a3b8' }}>
                      Custom rules refine model classification. If violation occurs, comments are
                      suggested as <code>rule_break</code>. (Max 5 rules, up to 160 characters
                      each).
                    </p>

                    <ul className="rule-list">
                      {rules.map((rule, idx) => (
                        <li key={idx} className="rule-item">
                          <span className="rule-item__text">
                            <strong>Rule {idx + 1}:</strong> {rule}
                          </span>
                          <TactileButton
                            variant="ghost"
                            size="sm"
                            className="tactile-btn--rule-remove"
                            onClick={() => handleDeleteRule(idx)}
                            aria-label={`Delete rule ${idx + 1}: ${rule}`}
                            disabled={!isRulesPanelOpen}
                          >
                            <IconClose size={14} />
                            <span>Delete Rule</span>
                          </TactileButton>
                        </li>
                      ))}
                    </ul>

                    {rules.length < 5 && (
                      <div className="rule-form-row">
                        <div className="rule-input-group">
                          <label htmlFor="new-rule-input" className="field-label">
                            Add custom moderation rule
                          </label>
                          <input
                            id="new-rule-input"
                            className="control-input"
                            type="text"
                            maxLength={160}
                            value={newRuleInput}
                            onChange={(e) => setNewRuleInput(e.target.value)}
                            placeholder="e.g. No advertising discord or telegram channel links"
                            disabled={!isRulesPanelOpen}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddRule();
                            }}
                          />
                        </div>
                        <TactileButton
                          variant="primary"
                          onClick={handleAddRule}
                          disabled={!isRulesPanelOpen || !newRuleInput.trim()}
                        >
                          + Add Rule
                        </TactileButton>
                      </div>
                    )}

                    <div style={{ marginTop: '12px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <TactileButton
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowRehearsalModal(true)}
                        disabled={!isRulesPanelOpen}
                        title="Replay draft rules against your past moderation decisions on-device"
                      >
                        <IconRules size={14} />
                        <span>Rehearse a Rule</span>
                      </TactileButton>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Config Error Banner */}
            {!configStatus.valid && (
              <div className="alert-banner" role="alert">
                <strong>Configuration Warning:</strong> Missing Firebase credentials (
                {configStatus.missingKeys.join(', ')}). Cloud calls will fail. Check{' '}
                <code>.env.local</code>.
              </div>
            )}

            {errorMessage && (
              <div className="alert-banner" role="alert">
                {errorMessage}
              </div>
            )}

            {/* Action Toolbar */}
            <div className="action-toolbar">
              <TactileButton variant="primary" onClick={handleLoadSamples}>
                + Load 20 Synthetic Samples
              </TactileButton>

              <TactileButton variant="info" onClick={() => setShowAddModal(true)}>
                + Add / Import Comments
              </TactileButton>

              <TactileButton
                variant="success"
                onClick={handleExportCsv}
                title="Exports queue data safely sanitized against CSV formula injection"
              >
                <IconDownload size={15} />
                <span>Export CSV</span>
              </TactileButton>

              <TactileButton
                variant={isPaused ? 'success' : 'warning'}
                onClick={handleTogglePause}
              >
                {isPaused ? <IconPlay size={15} /> : <IconPause size={15} />}
                <span>{isPaused ? 'Resume Queue' : 'Pause Queue'}</span>
              </TactileButton>

              {stats.failed > 0 && (
                <TactileButton variant="danger" onClick={handleRetryFailed}>
                  Retry Failed ({stats.failed})
                </TactileButton>
              )}

              <TactileButton variant="secondary" onClick={() => setShowClearConfirm(true)}>
                Clear All
              </TactileButton>
            </div>

            {/* Progress & Metrics Card */}
            <div
              className="queue-status-card"
              role="region"
              aria-label="Moderation Queue Status"
            >
              <div className="queue-status-header" aria-live="polite" aria-atomic="true">
                <span>
                  Queue Progress: <strong>{stats.completed}</strong> / {stats.total} processed (
                  {stats.progressPercent}%)
                </span>
                {stats.queued > 0 && (
                  <span style={{ color: '#38bdf8' }}>
                    Estimated time remaining: ~{stats.etaSeconds}s (based on ~
                    {(stats.avgLatency / 1000).toFixed(1)}s avg)
                  </span>
                )}
              </div>

              {/* Progress Bar */}
              <div
                className="progress-track"
                role="progressbar"
                aria-label="Moderation queue progress"
                aria-valuenow={stats.progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="progress-fill" style={{ width: `${stats.progressPercent}%` }} />
              </div>

              {/* Quick Stats Grid */}
              <div className="quick-stats-row">
                <span>
                  Queued: <strong style={{ color: '#f8fafc' }}>{stats.queued}</strong>
                </span>
                <span>
                  Running: <strong style={{ color: '#38bdf8' }}>{stats.running}</strong>
                </span>
                <span>
                  Needs Review: <strong style={{ color: '#fb923c' }}>{stats.needsReview}</strong>
                </span>
                <span>
                  Approved: <strong style={{ color: '#34d399' }}>{stats.approved}</strong>
                </span>
                <span>
                  Removed: <strong style={{ color: '#f87171' }}>{stats.removed}</strong>
                </span>
                {stats.waitingNetwork > 0 && (
                  <span>
                    Waiting Net: <strong style={{ color: '#fbbf24' }}>{stats.waitingNetwork}</strong>
                  </span>
                )}
                {stats.failed > 0 && (
                  <span>
                    Failed: <strong style={{ color: '#f87171' }}>{stats.failed}</strong>
                  </span>
                )}
              </div>

              {/* Inline Cloud & Network Gate Clarity */}
              <div className="gate-guidance-strip">
                {!isOnline ? (
                  <span style={{ color: '#fecaca' }}>
                    Browser is offline. On-device checks continue when ready; cloud checks pause
                    until connectivity returns.
                  </span>
                ) : !hasConsented ? (
                  <>
                    <span>
                      Cloud fallback is off (local-only mode). Non-Latin or uncertain items route
                      to manual review unless consent is enabled.
                    </span>
                    <TactileButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowConsentModal(true)}
                    >
                      Review Cloud Consent
                    </TactileButton>
                  </>
                ) : (
                  <span>
                    Cloud fallback is enabled for non-Latin, long (&gt;1000 chars), or uncertain
                    comments after PII regex masking.
                  </span>
                )}
              </div>
            </div>

            {/* Filter Chips & Search Bar */}
            <div className="queue-controls-bar" role="region" aria-label="Queue Filters and Search">
              <div className="filter-chips-group" role="group" aria-label="Filter comments by status">
                {filterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    className="filter-chip"
                    aria-pressed={statusFilter === chip.key}
                    onClick={() => setStatusFilter(chip.key)}
                  >
                    <span>{chip.label}</span>
                    <span>({chip.count})</span>
                  </button>
                ))}
              </div>

              <div className="queue-search-group">
                <label htmlFor="queue-search" className="field-label">
                  Search:
                </label>
                <div className="queue-search-input-wrap">
                  <span className="queue-search-icon" aria-hidden="true">
                    <IconSearch size={15} />
                  </span>
                  <input
                    id="queue-search"
                    type="search"
                    aria-label="Search comments"
                    className="control-input queue-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Text, ID, or label..."
                  />
                </div>
              </div>
            </div>

            {/* Human-Initiated Batch Triage Bar (mounted ONLY when selectedIds.size > 0) */}
            {selectedIds.size > 0 && (
              <div className="batch-triage-bar" role="region" aria-label="Batch Triage Actions">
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

            {/* Queue Items */}
            <section aria-labelledby="queue-heading">
              <div className="queue-section-header">
                <h2 id="queue-heading" style={{ margin: 0, fontSize: '18px', color: '#f8fafc' }}>
                  Moderation Queue ({filteredComments.length})
                </h2>
                <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                  {isFiltered
                    ? `Filtered from ${sortedComments.length} total items`
                    : 'Sorted: Flagged violations first, then pending, OK, finalized'}
                </span>
              </div>

              {sortedComments.length === 0 ? (
                <div className="empty-state-box">
                  <p style={{ margin: 0 }}>
                    No comments in queue. Click <strong>&quot;+ Load 20 Synthetic Samples&quot;</strong>{' '}
                    or <strong>&quot;+ Add / Import Comments&quot;</strong> to start.
                  </p>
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
                  {filteredComments.map((comment) => {
                    const isFinalized =
                      comment.status === 'approved' || comment.status === 'removed';
                    const isExplaining = explainingIds[comment.id] || false;
                    const isCheckingCloud = checkingCloudIds[comment.id] || false;
                    const isFocused = focusedCommentId === comment.id;
                    const isFlashing = recentDecisionId === comment.id;
                    const errorDetails = comment.errorCode
                      ? APP_ERRORS[comment.errorCode as AppErrorCode] ||
                        mapErrorToAppError(comment.errorCode)
                      : null;

                    const cardClasses = [
                      'comment-card',
                      isFinalized ? 'comment-card--finalized' : '',
                      comment.status === 'approved' ? 'comment-card--approved' : '',
                      comment.status === 'removed' ? 'comment-card--removed' : '',
                      isFocused ? 'comment-card--focused' : '',
                      isFlashing ? 'comment-card--decision-flash' : ''
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <div
                        key={comment.id}
                        ref={(el) => {
                          cardRefs.current[comment.id] = el;
                        }}
                        className={cardClasses}
                        data-focused={isFocused ? 'true' : undefined}
                      >
                        {/* Card Header */}
                        <div className="comment-card-header">
                          <div className="comment-card-id-row">
                            <label
                              htmlFor={`select-${comment.id}`}
                              className="card-select-label"
                              title={`Select comment ${comment.id}`}
                            >
                              <input
                                id={`select-${comment.id}`}
                                type="checkbox"
                                className="card-select-checkbox"
                                checked={selectedIds.has(comment.id)}
                                onChange={() => toggleSelectComment(comment.id)}
                              />
                              <span className="sr-only">Select comment {comment.id}</span>
                            </label>
                            <span>
                              ID: {comment.id} (Rules: v{comment.rulesVersion})
                            </span>
                          </div>
                          <div>{getStatusBadge(comment.status)}</div>
                        </div>

                        {/* Comment Text (Rendered strictly as untrusted plain text) */}
                        <div className="comment-body-text">{comment.text}</div>

                        {/* Route Reason Banner */}
                        {comment.routeReason && (
                          <div className="comment-route-reason">
                            <IconInfo size={14} />
                            <span>{comment.routeReason}</span>
                          </div>
                        )}

                        {/* Error Details Banner */}
                        {errorDetails && (
                          <div className="comment-error-box" role="alert">
                            <div>
                              <strong style={{ color: '#fca5a5' }}>
                                Error ({errorDetails.code}):
                              </strong>{' '}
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

                        {/* Inference AI Suggestion Details */}
                        {comment.modelLabel && comment.modelLabel !== 'invalid' && (
                          <div className="comment-ai-meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span style={{ color: '#94a3b8' }}>Suggested Label:</span>
                              <span
                                style={{
                                  fontWeight: 700,
                                  color: getLabelColor(comment.modelLabel),
                                  textTransform: 'uppercase'
                                }}
                              >
                                {comment.modelLabel}
                              </span>
                            </div>

                            <div className="comment-ai-meta__stats">
                              {comment.source && (
                                <span>
                                  Source:{' '}
                                  {comment.source === 'on_device' ? 'On-Device Model' : 'Cloud Gemini'}
                                </span>
                              )}
                              {comment.latencyMs !== undefined && (
                                <span>Latency: {comment.latencyMs}ms</span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* On-Demand Explanation Display */}
                        {comment.explanation && (
                          <div className="comment-explanation-box">
                            <strong style={{ color: '#38bdf8' }}>Reason:</strong>{' '}
                            {comment.explanation}
                          </div>
                        )}

                        {/* Moderator Decision Controls */}
                        <div className="comment-actions">
                          <div className="comment-actions__buttons">
                            <TactileButton
                              variant="success"
                              size="sm"
                              onClick={() => handleApprove(comment.id)}
                              disabled={comment.status === 'approved'}
                            >
                              ✓ Approve
                            </TactileButton>

                            <TactileButton
                              variant="danger"
                              size="sm"
                              onClick={() => handleRemove(comment.id)}
                              disabled={comment.status === 'removed'}
                              title="Removes comment in this application moderation view only"
                            >
                              <span>✕ Remove</span>
                              <span className="btn-subtext">(in this app only)</span>
                            </TactileButton>

                            {/* On-demand Explain Button */}
                            {comment.modelLabel && (
                              <TactileButton
                                variant="secondary"
                                size="sm"
                                onClick={() => handleExplain(comment)}
                                disabled={isExplaining}
                              >
                                <IconMessage size={14} />
                                <span>{isExplaining ? 'Explaining...' : 'Explain'}</span>
                              </TactileButton>
                            )}

                            {/* Check in Cloud Button */}
                            <TactileButton
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCheckInCloud(comment)}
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
                              <span>
                                {isCheckingCloud ? 'Checking Cloud...' : 'Check in Cloud'}
                              </span>
                            </TactileButton>
                          </div>

                          {/* Relabel human action */}
                          <div className="comment-relabel-group">
                            <label htmlFor={`relabel-${comment.id}`} className="field-label">
                              Relabel:
                            </label>
                            <select
                              id={`relabel-${comment.id}`}
                              className="control-select control-select--compact"
                              value={comment.humanLabel || comment.modelLabel || 'ok'}
                              onChange={(e) =>
                                handleRelabel(comment.id, e.target.value as Label)
                              }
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
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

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
                  setHasConsented(false);
                  localStorage.setItem('mquen_cloud_consent', 'false');
                  setShowConsentModal(false);
                  showToast('info', 'Cloud consent revoked. Queued cloud items moved to manual review.');
                }}
              >
                Revoke Cloud Consent
              </TactileButton>
            ) : (
              <TactileButton
                variant="primary"
                onClick={() => {
                  setHasConsented(true);
                  localStorage.setItem('mquen_cloud_consent', 'true');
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
            backgroundColor: '#0f172a',
            padding: '14px',
            borderRadius: '6px',
            border: '1px solid #334155',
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
          This removes all {comments.length} queued and reviewed comment(s) from local IndexedDB
          storage in this browser.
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
            <span>Toggle this shortcuts dialog</span>
            <kbd className="kbd-key">?</kbd>
          </li>
          <li className="shortcut-row">
            <span>Close active dialog</span>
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

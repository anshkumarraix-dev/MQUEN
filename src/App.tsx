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
import { exportCommentsToCsv, parseCommentsCsv } from './core/csv';
import { APP_ERRORS, mapErrorToAppError, AppErrorCode } from './core/errors';
import { EvalPage } from './EvalPage';

export function App() {
  const [currentView, setCurrentView] = useState<'queue' | 'eval'>('queue');
  const [configStatus, setConfigStatus] = useState<{ valid: boolean; missingKeys: string[] }>({
    valid: true,
    missingKeys: []
  });

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [hasConsented, setHasConsented] = useState<boolean>(() => {
    return localStorage.getItem('mquen_cloud_consent') === 'true';
  });
  const [showConsentModal, setShowConsentModal] = useState<boolean>(false);

  // Moderator Community Rules State
  const [rules, setRules] = useState<string[]>(() => {
    const saved = localStorage.getItem('mquen_rules');
    return saved ? JSON.parse(saved) : ['No cryptocurrency, forex or get-rich-quick promotions'];
  });
  const [rulesVersion, setRulesVersion] = useState<number>(() => {
    return Number(localStorage.getItem('mquen_rules_version') || '1');
  });
  const [newRuleInput, setNewRuleInput] = useState<string>('');
  const [showRulesOffer, setShowRulesOffer] = useState<boolean>(false);
  const [isRulesPanelOpen, setIsRulesPanelOpen] = useState<boolean>(false);

  const [isDeviceReady, setIsDeviceReady] = useState(false);
  const [isInitializingDevice, setIsInitializingDevice] = useState(false);
  const [deviceDownloadProgress, setDeviceDownloadProgress] = useState<number | null>(null);

  const [comments, setComments] = useState<Comment[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Add/Paste & Import Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [pastedText, setPastedText] = useState('');

  // Per-card explanation loading state
  const [explainingIds, setExplainingIds] = useState<Record<string, boolean>>({});
  const [checkingCloudIds, setCheckingCloudIds] = useState<Record<string, boolean>>({});

  const queueRef = useRef<ModerationQueue | null>(null);
  const rulesRef = useRef<string[]>(rules);
  rulesRef.current = rules;

  const hasLocalSupport = hasLocalLanguageModelSupport();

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

    // Load persisted comments from IndexedDB
    getAllComments()
      .then((loaded) => {
        if (loaded.length > 0) {
          queue.loadComments(loaded);
          setComments(loaded);
        }
      })
      .catch((err) => {
        console.error('Failed to load from IndexedDB:', err);
      });

    return () => {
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

  // Add custom comments from pasted text
  const handleAddPastedComments = async () => {
    const lines = pastedText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) return;

    const now = Date.now();
    const newComments: Comment[] = lines.map((line, idx) => ({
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
  };

  // File Import (.txt or .csv)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const text = await file.text();
    const now = Date.now();
    let importedTexts: string[] = [];

    if (file.name.endsWith('.csv')) {
      const parsed = parseCommentsCsv(text);
      importedTexts = parsed.items.map((item) => item.text);
    } else {
      importedTexts = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
    }

    if (importedTexts.length === 0) {
      alert('No valid comments found in file.');
      return;
    }

    const newComments: Comment[] = importedTexts.map((itemText, idx) => ({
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
  };

  // Export CSV Safe against Formula Injection
  const handleExportCsv = () => {
    if (comments.length === 0) {
      alert('Queue is empty. Nothing to export.');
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

  const handleClearAll = async () => {
    if (!window.confirm('Clear all comments from IndexedDB?')) return;
    await clearAllComments();
    queueRef.current?.clearAll();
    setComments([]);
  };

  const handleApprove = (id: string) => {
    queueRef.current?.makeHumanDecision(id, 'approved');
  };

  const handleRemove = (id: string) => {
    queueRef.current?.makeHumanDecision(id, 'removed');
  };

  const handleRelabel = (id: string, newLabel: Label) => {
    queueRef.current?.relabelHumanDecision(id, newLabel);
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

  const handleReRunUnreviewed = () => {
    queueRef.current?.reRunUnreviewed();
    setShowRulesOffer(false);
  };

  // On-demand Explanation
  const handleExplain = async (comment: Comment) => {
    setExplainingIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      const res = await explainComment(
        comment.text,
        comment.modelLabel || 'ok',
        rulesRef.current,
        comment.route || 'prefer_device',
        hasConsented
      );
      const updated: Comment = {
        ...comment,
        explanation: `${res.sentence} (${res.source === 'on_device' ? 'Local' : 'Cloud'}, ${res.latencyMs}ms)`
      };
      await saveComment(updated);
      queueRef.current?.updateComment(updated);
      setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert(`Explanation failed: ${msg}`);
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

    setCheckingCloudIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      const res = await classifyComment(comment.text, 'only_cloud', rulesRef.current, hasConsented);
      const updated: Comment = {
        ...comment,
        modelLabel: res.label,
        source: res.source,
        latencyMs: res.latencyMs,
        routeReason: 'Re-checked in cloud on demand'
      };
      await saveComment(updated);
      queueRef.current?.updateComment(updated);
      setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert(`Cloud verification failed: ${msg}`);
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

    const completed = approved + removed + needsReview + failed;
    const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

    const latencies = comments.map((c) => c.latencyMs).filter((l): l is number => l !== undefined && l > 0);
    const avgLatency = latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 8000;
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
      if (c.modelLabel === 'spam' || c.modelLabel === 'insult' || c.modelLabel === 'rule_break') return 1;
      if (c.status === 'needs_review' || c.modelLabel === 'unsure' || c.modelLabel === 'invalid') return 2;
      if (c.modelLabel === 'ok') return 3;
      return 2; // running, queued
    };

    return [...comments].sort((a, b) => priority(a) - priority(b));
  }, [comments]);

  const getStatusBadge = (status: Status) => {
    switch (status) {
      case 'queued':
        return <span style={{ color: '#94a3b8', fontSize: '12px' }}>⏳ Queued</span>;
      case 'running':
        return <span style={{ color: '#38bdf8', fontSize: '12px' }}>⚙️ Running...</span>;
      case 'waiting_network':
        return <span style={{ color: '#f59e0b', fontSize: '12px' }}>⏸ Waiting Network</span>;
      case 'needs_review':
        return <span style={{ color: '#f97316', fontSize: '12px', fontWeight: 600 }}>⚠️ Needs Review</span>;
      case 'approved':
        return <span style={{ color: '#10b981', fontSize: '12px', fontWeight: 600 }}>✓ APPROVED</span>;
      case 'removed':
        return <span style={{ color: '#ef4444', fontSize: '12px', fontWeight: 600 }}>✕ REMOVED</span>;
      case 'failed':
        return <span style={{ color: '#ef4444', fontSize: '12px', fontWeight: 600 }}>⚠️ FAILED</span>;
    }
  };

  const getLabelColor = (label?: string) => {
    switch (label) {
      case 'ok':
        return '#10b981';
      case 'spam':
        return '#ef4444';
      case 'insult':
        return '#f43f5e';
      case 'rule_break':
        return '#f59e0b';
      case 'unsure':
        return '#a855f7';
      default:
        return '#94a3b8';
    }
  };

  return (
    <div
      style={{
        maxWidth: '1000px',
        margin: '0 auto',
        padding: '24px 16px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#f8fafc',
        backgroundColor: '#0f172a',
        minHeight: '100vh'
      }}
    >
      {/* Header Bar */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
          borderBottom: '1px solid #334155',
          paddingBottom: '16px',
          marginBottom: '20px'
        }}
      >
        <div>
          <h1 style={{ margin: '0 0 6px 0', fontSize: '26px', color: '#38bdf8' }}>MQuen Local</h1>
          <p style={{ margin: 0, color: '#94a3b8', fontSize: '14px' }}>
            In-browser hybrid comment moderation queue (Release A).
          </p>
        </div>

        {/* Status Indicators */}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', fontSize: '13px' }}>
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: isOnline ? '#064e3b' : '#450a0a',
              color: isOnline ? '#6ee7b7' : '#fecaca',
              fontWeight: 500
            }}
          >
            ● {isOnline ? 'Online' : 'Offline'}
          </span>

          <span
            style={{
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: hasConsented ? '#0c4a6e' : '#334155',
              color: hasConsented ? '#38bdf8' : '#94a3b8',
              cursor: 'pointer',
              border: '1px solid',
              borderColor: hasConsented ? '#0284c7' : '#475569'
            }}
            onClick={() => setShowConsentModal(true)}
            title="Click to view and configure cloud consent"
          >
            Cloud Consent: {hasConsented ? 'Granted ✓' : 'Off (Local Only)'}
          </span>

          {/* Accurate Gemma Status */}
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '9999px',
              backgroundColor: !hasLocalSupport ? '#3f1d24' : isDeviceReady ? '#064e3b' : '#1e293b',
              color: !hasLocalSupport ? '#fda4af' : isDeviceReady ? '#6ee7b7' : '#cbd5e1',
              border: '1px solid',
              borderColor: !hasLocalSupport ? '#9f1239' : '#475569'
            }}
            title={
              !hasLocalSupport
                ? 'Prompt API not detected. Enable chrome://flags/#gemma4-for-built-in-ai in Chrome 158+.'
                : isDeviceReady
                  ? 'Gemma 4 model initialized and ready.'
                  : 'Gemma 4 detected. Click Init Local Gemma to initialize.'
            }
          >
            Gemma: {!hasLocalSupport ? 'Unsupported' : isDeviceReady ? 'Ready' : 'Not Initialized'}
          </span>

          {hasLocalSupport && !isDeviceReady && (
            <button
              onClick={handleInitDevice}
              disabled={isInitializingDevice}
              style={{
                fontSize: '12px',
                padding: '4px 10px',
                backgroundColor: '#2563eb',
                color: '#fff',
                border: 'none',
                borderRadius: '6px',
                cursor: isInitializingDevice ? 'not-allowed' : 'pointer',
                fontWeight: 600
              }}
            >
              {isInitializingDevice
                ? `Loading ${deviceDownloadProgress || 0}%`
                : 'Init Local Gemma'}
            </button>
          )}

          <button
            onClick={() => setCurrentView(currentView === 'queue' ? 'eval' : 'queue')}
            style={{
              fontSize: '12px',
              padding: '4px 10px',
              backgroundColor: currentView === 'eval' ? '#0284c7' : '#334155',
              color: '#f8fafc',
              border: '1px solid #475569',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: 500
            }}
          >
            {currentView === 'queue' ? '🔬 Eval Benchmark (/eval)' : '← Back to Queue'}
          </button>
        </div>
      </header>

      {currentView === 'eval' ? (
        <EvalPage onBackToQueue={() => setCurrentView('queue')} />
      ) : (
        <>
          {/* Synthetic Text Banner */}
          <div
            style={{
              backgroundColor: '#1e293b',
              borderLeft: '4px solid #f59e0b',
              padding: '10px 14px',
              borderRadius: '4px',
              marginBottom: '20px',
              fontSize: '13px',
              color: '#cbd5e1'
            }}
          >
            <strong style={{ color: '#f59e0b' }}>⚠️ Synthetic Comments Only:</strong> In accordance with project guardrails,
            never ingest real personal data, private user messages, or sensitive PII. A human moderator makes every final decision.
            <span style={{ display: 'block', marginTop: '4px', color: '#94a3b8', fontSize: '12px' }}>
              🔒 PII regex masking is applied to cloud payloads (emails, international phones, @handles masked).
            </span>
          </div>

          {/* Rules Update Re-run Offer Banner */}
          {showRulesOffer && (
            <div
              style={{
                backgroundColor: '#1e1b4b',
                border: '1px solid #6366f1',
                padding: '12px 16px',
                borderRadius: '6px',
                marginBottom: '20px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px'
              }}
            >
              <div>
                <strong style={{ color: '#a5b4fc' }}>Rules updated (v{rulesVersion}):</strong>{' '}
                <span style={{ color: '#cbd5e1', fontSize: '13px' }}>
                  Would you like to re-run classification for unreviewed items using the new rules?
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={handleReRunUnreviewed}
                  style={{
                    backgroundColor: '#4f46e5',
                    color: '#fff',
                    border: 'none',
                    padding: '6px 14px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: 600
                  }}
                >
                  Re-run Unreviewed
                </button>
                <button
                  onClick={() => setShowRulesOffer(false)}
                  style={{
                    backgroundColor: 'transparent',
                    color: '#94a3b8',
                    border: '1px solid #475569',
                    padding: '6px 12px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '13px'
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Moderator Rules Panel */}
          <div
            style={{
              backgroundColor: '#1e293b',
              borderRadius: '8px',
              border: '1px solid #334155',
              marginBottom: '20px',
              overflow: 'hidden'
            }}
          >
            <div
              onClick={() => setIsRulesPanelOpen(!isRulesPanelOpen)}
              style={{
                padding: '14px 18px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                cursor: 'pointer',
                backgroundColor: '#1e293b'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '16px' }}>📜</span>
                <span style={{ fontWeight: 600, fontSize: '14px', color: '#f8fafc' }}>
                  Community Rules (v{rulesVersion}) — {rules.length} active (max 5)
                </span>
              </div>
              <span style={{ color: '#94a3b8', fontSize: '13px' }}>{isRulesPanelOpen ? '▲ Hide' : '▼ Manage'}</span>
            </div>

            {isRulesPanelOpen && (
              <div style={{ padding: '16px 18px', borderTop: '1px solid #334155', backgroundColor: '#0f172a' }}>
                <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#94a3b8' }}>
                  Custom rules refine model classification. If violation occurs, comments are suggested as <code>rule_break</code>.
                  (Max 5 rules, up to 160 characters each).
                </p>

                <ul style={{ margin: '0 0 16px 0', padding: 0, listStyle: 'none' }}>
                  {rules.map((rule, idx) => (
                    <li
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        backgroundColor: '#1e293b',
                        borderRadius: '6px',
                        marginBottom: '8px',
                        fontSize: '13px'
                      }}
                    >
                      <span>
                        <strong>Rule {idx + 1}:</strong> {rule}
                      </span>
                      <button
                        onClick={() => handleDeleteRule(idx)}
                        style={{
                          backgroundColor: 'transparent',
                          color: '#ef4444',
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: '12px'
                        }}
                      >
                        ✕ Remove
                      </button>
                    </li>
                  ))}
                </ul>

                {rules.length < 5 && (
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="text"
                      maxLength={160}
                      value={newRuleInput}
                      onChange={(e) => setNewRuleInput(e.target.value)}
                      placeholder="e.g. No advertising discord or telegram channel links"
                      style={{
                        flex: 1,
                        padding: '8px 12px',
                        backgroundColor: '#1e293b',
                        border: '1px solid #475569',
                        borderRadius: '6px',
                        color: '#f8fafc',
                        fontSize: '13px'
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddRule();
                      }}
                    />
                    <button
                      onClick={handleAddRule}
                      disabled={!newRuleInput.trim()}
                      style={{
                        backgroundColor: '#2563eb',
                        color: '#fff',
                        border: 'none',
                        padding: '8px 16px',
                        borderRadius: '6px',
                        cursor: newRuleInput.trim() ? 'pointer' : 'not-allowed',
                        fontSize: '13px',
                        fontWeight: 600
                      }}
                    >
                      + Add Rule
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Config Error Banner */}
          {!configStatus.valid && (
            <div
              style={{
                backgroundColor: '#450a0a',
                border: '1px solid #dc2626',
                padding: '12px',
                borderRadius: '6px',
                marginBottom: '20px',
                color: '#fecaca',
                fontSize: '13px'
              }}
            >
              <strong>Configuration Warning:</strong> Missing Firebase credentials ({configStatus.missingKeys.join(', ')}).
              Cloud calls will fail. Check <code>.env.local</code>.
            </div>
          )}

          {errorMessage && (
            <div
              style={{
                backgroundColor: '#450a0a',
                border: '1px solid #dc2626',
                padding: '12px',
                borderRadius: '6px',
                marginBottom: '20px',
                color: '#fecaca',
                fontSize: '13px'
              }}
            >
              {errorMessage}
            </div>
          )}

          {/* Action Toolbar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '20px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                onClick={handleLoadSamples}
                style={{
                  backgroundColor: '#3b82f6',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '13px'
                }}
              >
                + Load 20 Synthetic Samples
              </button>

              <button
                onClick={() => setShowAddModal(true)}
                style={{
                  backgroundColor: '#0284c7',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '13px'
                }}
              >
                + Add / Import Comments
              </button>

              <button
                onClick={handleExportCsv}
                style={{
                  backgroundColor: '#059669',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '13px'
                }}
                title="Exports queue data safely sanitized against CSV formula injection"
              >
                📥 Export CSV
              </button>

              <button
                onClick={handleTogglePause}
                style={{
                  backgroundColor: isPaused ? '#10b981' : '#f59e0b',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '13px'
                }}
              >
                {isPaused ? '▶ Resume Queue' : '⏸ Pause Queue'}
              </button>

              {stats.failed > 0 && (
                <button
                  onClick={handleRetryFailed}
                  style={{
                    backgroundColor: '#dc2626',
                    color: '#fff',
                    border: 'none',
                    padding: '8px 14px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: '13px'
                  }}
                >
                  Retry Failed ({stats.failed})
                </button>
              )}

              <button
                onClick={handleClearAll}
                style={{
                  backgroundColor: '#334155',
                  color: '#94a3b8',
                  border: 'none',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '13px'
                }}
              >
                Clear All
              </button>
            </div>
          </div>

          {/* Progress & Metrics Card */}
          <div
            role="region"
            aria-label="Moderation Queue Status"
            style={{
              backgroundColor: '#1e293b',
              padding: '16px',
              borderRadius: '8px',
              border: '1px solid #334155',
              marginBottom: '24px'
            }}
          >
            <div
              aria-live="polite"
              aria-atomic="true"
              style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '14px' }}
            >
              <span>
                Queue Progress: <strong>{stats.completed}</strong> / {stats.total} processed ({stats.progressPercent}%)
              </span>
              {stats.queued > 0 && (
                <span style={{ color: '#38bdf8' }}>
                  Estimated time remaining: ~{stats.etaSeconds}s (based on ~{(stats.avgLatency / 1000).toFixed(1)}s avg)
                </span>
              )}
            </div>

            {/* Progress Bar */}
            <div style={{ width: '100%', height: '8px', backgroundColor: '#0f172a', borderRadius: '4px', overflow: 'hidden', marginBottom: '12px' }}>
              <div
                style={{
                  width: `${stats.progressPercent}%`,
                  height: '100%',
                  backgroundColor: '#38bdf8',
                  transition: 'width 0.3s ease'
                }}
              />
            </div>

            {/* Quick Stats Grid */}
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '13px', color: '#94a3b8' }}>
              <span>Queued: <strong style={{ color: '#f8fafc' }}>{stats.queued}</strong></span>
              <span>Running: <strong style={{ color: '#38bdf8' }}>{stats.running}</strong></span>
              <span>Needs Review: <strong style={{ color: '#f97316' }}>{stats.needsReview}</strong></span>
              <span>Approved: <strong style={{ color: '#10b981' }}>{stats.approved}</strong></span>
              <span>Removed: <strong style={{ color: '#ef4444' }}>{stats.removed}</strong></span>
              {stats.waitingNetwork > 0 && (
                <span>Waiting Net: <strong style={{ color: '#f59e0b' }}>{stats.waitingNetwork}</strong></span>
              )}
              {stats.failed > 0 && (
                <span>Failed: <strong style={{ color: '#ef4444' }}>{stats.failed}</strong></span>
              )}
            </div>
          </div>

          {/* Queue Items */}
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', color: '#f8fafc' }}>
                Moderation Queue ({sortedComments.length})
              </h2>
              <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                Sorted: Flagged violations first → Pending → OK → Finalized
              </span>
            </div>

            {sortedComments.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '40px 20px',
                  backgroundColor: '#1e293b',
                  borderRadius: '8px',
                  border: '1px dashed #475569',
                  color: '#94a3b8'
                }}
              >
                No comments in queue. Click <strong>"+ Load 20 Synthetic Samples"</strong> or <strong>"+ Add / Import Comments"</strong> to start.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {sortedComments.map((comment) => {
                  const isFinalized = comment.status === 'approved' || comment.status === 'removed';
                  const isExplaining = explainingIds[comment.id] || false;
                  const isCheckingCloud = checkingCloudIds[comment.id] || false;
                  const errorDetails = comment.errorCode ? (APP_ERRORS[comment.errorCode as AppErrorCode] || mapErrorToAppError(comment.errorCode)) : null;

                  return (
                    <div
                      key={comment.id}
                      style={{
                        backgroundColor: '#1e293b',
                        borderRadius: '8px',
                        border: '1px solid #334155',
                        padding: '16px',
                        opacity: isFinalized ? 0.75 : 1
                      }}
                    >
                      {/* Card Header */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '12px' }}>
                        <span style={{ color: '#64748b' }}>ID: {comment.id} (Rules: v{comment.rulesVersion})</span>
                        <div>{getStatusBadge(comment.status)}</div>
                      </div>

                      {/* Comment Text (Rendered as untrusted plain text) */}
                      <div
                        style={{
                          fontSize: '15px',
                          color: '#f8fafc',
                          marginBottom: '12px',
                          lineHeight: '1.4',
                          wordBreak: 'break-word',
                          whiteSpace: 'pre-wrap'
                        }}
                      >
                        {comment.text}
                      </div>

                      {/* Route Reason Banner */}
                      {comment.routeReason && (
                        <div style={{ fontSize: '12px', color: '#f59e0b', marginBottom: '8px' }}>
                          ℹ️ {comment.routeReason}
                        </div>
                      )}

                      {/* Error Details Banner */}
                      {errorDetails && (
                        <div
                          style={{
                            backgroundColor: '#450a0a',
                            borderLeft: '3px solid #ef4444',
                            padding: '8px 12px',
                            borderRadius: '4px',
                            fontSize: '13px',
                            color: '#fecaca',
                            marginBottom: '12px'
                          }}
                        >
                          <div>
                            <strong style={{ color: '#f87171' }}>Error ({errorDetails.code}):</strong> {errorDetails.message}
                          </div>
                          <div style={{ marginTop: '4px', fontSize: '12px', color: '#fca5a5' }}>
                            💡 <strong>Next Step:</strong> {errorDetails.nextStep}
                          </div>
                        </div>
                      )}

                      {/* Inference AI Suggestion Details */}
                      {comment.modelLabel && comment.modelLabel !== 'invalid' && (
                        <div
                          style={{
                            backgroundColor: '#0f172a',
                            padding: '10px 12px',
                            borderRadius: '6px',
                            marginBottom: '12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '8px',
                            fontSize: '13px'
                          }}
                        >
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

                          <div style={{ display: 'flex', gap: '12px', color: '#64748b', fontSize: '12px' }}>
                            {comment.source && (
                              <span>Source: {comment.source === 'on_device' ? 'Local Gemma' : 'Cloud Gemini'}</span>
                            )}
                            {comment.latencyMs !== undefined && <span>Latency: {comment.latencyMs}ms</span>}
                          </div>
                        </div>
                      )}

                      {/* On-Demand Explanation Display */}
                      {comment.explanation && (
                        <div
                          style={{
                            backgroundColor: '#0f172a',
                            borderLeft: '3px solid #38bdf8',
                            padding: '8px 12px',
                            borderRadius: '4px',
                            fontSize: '13px',
                            color: '#cbd5e1',
                            marginBottom: '12px'
                          }}
                        >
                          <strong style={{ color: '#38bdf8' }}>Reason:</strong> {comment.explanation}
                        </div>
                      )}

                      {/* Moderator Decision Controls */}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '10px',
                          paddingTop: '8px',
                          borderTop: '1px solid #334155'
                        }}
                      >
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            onClick={() => handleApprove(comment.id)}
                            disabled={comment.status === 'approved'}
                            style={{
                              backgroundColor: comment.status === 'approved' ? '#064e3b' : '#10b981',
                              color: '#fff',
                              border: 'none',
                              padding: '6px 12px',
                              borderRadius: '6px',
                              cursor: comment.status === 'approved' ? 'default' : 'pointer',
                              fontSize: '13px',
                              fontWeight: 600
                            }}
                          >
                            ✓ Approve
                          </button>

                          <button
                            onClick={() => handleRemove(comment.id)}
                            disabled={comment.status === 'removed'}
                            title="Removes comment in this application moderation view only"
                            style={{
                              backgroundColor: comment.status === 'removed' ? '#450a0a' : '#ef4444',
                              color: '#fff',
                              border: 'none',
                              padding: '6px 12px',
                              borderRadius: '6px',
                              cursor: comment.status === 'removed' ? 'default' : 'pointer',
                              fontSize: '13px',
                              fontWeight: 600
                            }}
                          >
                            ✕ Remove <span style={{ fontSize: '10px', opacity: 0.8 }}>(in this app only)</span>
                          </button>

                          {/* On-demand Explain Button */}
                          {comment.modelLabel && (
                            <button
                              onClick={() => handleExplain(comment)}
                              disabled={isExplaining}
                              style={{
                                backgroundColor: '#334155',
                                color: '#cbd5e1',
                                border: '1px solid #475569',
                                padding: '6px 10px',
                                borderRadius: '6px',
                                cursor: isExplaining ? 'not-allowed' : 'pointer',
                                fontSize: '12px'
                              }}
                            >
                              {isExplaining ? 'Explaining...' : '💬 Explain'}
                            </button>
                          )}

                          {/* Check in Cloud Button */}
                          <button
                            onClick={() => handleCheckInCloud(comment)}
                            disabled={isCheckingCloud}
                            title="Evaluates comment in cloud (obeys consent)"
                            style={{
                              backgroundColor: '#1e293b',
                              color: '#38bdf8',
                              border: '1px solid #0284c7',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              cursor: isCheckingCloud ? 'not-allowed' : 'pointer',
                              fontSize: '12px'
                            }}
                          >
                            {isCheckingCloud ? 'Checking Cloud...' : '☁️ Check in Cloud'}
                          </button>
                        </div>

                        {/* Relabel human action */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <label style={{ fontSize: '12px', color: '#94a3b8' }}>Relabel:</label>
                          <select
                            value={comment.humanLabel || comment.modelLabel || 'ok'}
                            onChange={(e) => handleRelabel(comment.id, e.target.value as Label)}
                            style={{
                              backgroundColor: '#0f172a',
                              color: '#f8fafc',
                              border: '1px solid #475569',
                              padding: '4px 8px',
                              borderRadius: '4px',
                              fontSize: '12px'
                            }}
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

      {/* Add / Import Comments Modal */}
      {showAddModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1000,
            padding: '20px'
          }}
        >
          <div
            style={{
              backgroundColor: '#1e293b',
              borderRadius: '8px',
              border: '1px solid #475569',
              maxWidth: '600px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
            }}
          >
            <h2 style={{ margin: '0 0 12px 0', fontSize: '18px', color: '#38bdf8' }}>Add or Import Comments</h2>
            <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: '#94a3b8' }}>
              Paste one or multiple comments below (one per line), or upload a <code>.txt</code> or <code>.csv</code> file.
              All ingested comments are treated as untrusted text.
            </p>

            <textarea
              rows={5}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste comments here (one per line)..."
              style={{
                width: '100%',
                padding: '10px',
                backgroundColor: '#0f172a',
                border: '1px solid #475569',
                borderRadius: '6px',
                color: '#f8fafc',
                fontSize: '13px',
                marginBottom: '16px',
                boxSizing: 'border-box'
              }}
            />

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '13px', color: '#cbd5e1', marginBottom: '6px' }}>
                Or import from file (.txt or .csv):
              </label>
              <input
                type="file"
                accept=".txt,.csv"
                onChange={handleFileUpload}
                style={{ fontSize: '13px', color: '#94a3b8' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                onClick={() => setShowAddModal(false)}
                style={{
                  backgroundColor: '#334155',
                  color: '#cbd5e1',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '13px'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleAddPastedComments}
                disabled={!pastedText.trim()}
                style={{
                  backgroundColor: '#2563eb',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  cursor: pastedText.trim() ? 'pointer' : 'not-allowed',
                  fontSize: '13px',
                  fontWeight: 600
                }}
              >
                Add to Queue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cloud Consent Modal */}
      {showConsentModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="consent-title"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1000,
            padding: '20px'
          }}
        >
          <div
            style={{
              backgroundColor: '#1e293b',
              borderRadius: '8px',
              border: '1px solid #475569',
              maxWidth: '520px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
            }}
          >
            <h2 id="consent-title" style={{ margin: '0 0 12px 0', fontSize: '20px', color: '#38bdf8' }}>
              Cloud AI Consent & Terms
            </h2>

            <p style={{ margin: '0 0 14px 0', fontSize: '14px', lineHeight: '1.5', color: '#cbd5e1' }}>
              MQuen Local runs strictly on-device by default. Enabling cloud fallback transmits non-Latin or complex
              text to Google&apos;s Gemini 3.5 Flash Lite via Firebase AI Logic.
            </p>

            <div
              style={{
                backgroundColor: '#0f172a',
                padding: '14px',
                borderRadius: '6px',
                marginBottom: '16px',
                fontSize: '13px',
                color: '#cbd5e1',
                lineHeight: '1.5'
              }}
            >
              <strong style={{ color: '#f59e0b' }}>Please confirm the following three criteria:</strong>
              <ul style={{ margin: '8px 0 0 0', paddingLeft: '20px' }}>
                <li>Free-tier content sent to cloud may be used by Google and read by human reviewers.</li>
                <li>You are moderating synthetic or non-personal text only (no real personal data).</li>
                <li>You are <strong>not</strong> located in the EEA, UK, or Switzerland.</li>
              </ul>
            </div>

            <p style={{ margin: '0 0 20px 0', fontSize: '12px', color: '#94a3b8' }}>
              <em>Consent is off by default and revocable at any time. Revoking consent immediately stops all queued cloud processing.</em>
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              {hasConsented ? (
                <button
                  onClick={() => {
                    setHasConsented(false);
                    localStorage.setItem('mquen_cloud_consent', 'false');
                    setShowConsentModal(false);
                  }}
                  style={{
                    backgroundColor: '#dc2626',
                    color: '#fff',
                    border: 'none',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: 600
                  }}
                >
                  Revoke Cloud Consent
                </button>
              ) : (
                <button
                  onClick={() => {
                    setHasConsented(true);
                    localStorage.setItem('mquen_cloud_consent', 'true');
                    setShowConsentModal(false);
                  }}
                  style={{
                    backgroundColor: '#2563eb',
                    color: '#fff',
                    border: 'none',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: 600
                  }}
                >
                  I Agree & Enable Cloud
                </button>
              )}

              <button
                onClick={() => setShowConsentModal(false)}
                style={{
                  backgroundColor: '#334155',
                  color: '#cbd5e1',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '13px'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;

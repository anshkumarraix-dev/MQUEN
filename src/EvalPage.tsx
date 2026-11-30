import React, { useState, useEffect, useRef } from 'react';
import { InferenceMode } from 'firebase/ai';
import { motion, useReducedMotion } from 'framer-motion';
import { classifyComment } from './ai/moderation';
import { cloudConsent } from './core/consent';
import { Route } from './core/types';
import { parseCommentsCsv } from './core/csv';
import {
  computeEvaluationMetrics,
  generateResultsMarkdown,
  EVAL_DATASET_VERSION,
  EVAL_PROMPT_VERSION,
  EvalItem,
  EvalPrediction,
  EvalReport
} from './core/metrics';
import { TactileButton } from './components/TactileButton';
import { ToastBanner, ToastItem } from './components/ToastBanner';
import { IconCopy, IconDownload, IconMenu, IconPlay } from './components/Icons';

// Import raw CSV string from eval/comments.csv using Vite raw loader
import rawCsv from '../eval/comments.csv?raw';
import rawRules from '../eval/rules.txt?raw';

export interface EvalPageProps {
  onBackToQueue: () => void;
  hasConsented: boolean;
  onOpenMobileSidebar?: () => void;
}

export const EvalPage: React.FC<EvalPageProps> = ({
  onBackToQueue,
  hasConsented,
  onOpenMobileSidebar
}) => {
  const reducedMotion = useReducedMotion();
  const [items, setItems] = useState<EvalItem[]>([]);
  const [rules, setRules] = useState<string[]>([]);
  const [selectedSplit, setSelectedSplit] = useState<'tune' | 'test' | 'all'>('test');
  const [mode, setMode] = useState<InferenceMode>(InferenceMode.PREFER_ON_DEVICE);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ current: number; total: number; lastItem?: string }>({
    current: 0,
    total: 0
  });
  const [report, setReport] = useState<EvalReport | null>(null);
  const [markdownOutput, setMarkdownOutput] = useState<string | null>(null);
  const [errorLog, setErrorLog] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const showToast = (tone: ToastItem['tone'], message: string) => {
    setToast({ id: `${Date.now()}-${Math.random()}`, tone, message });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Parse CSV dataset and rules on mount
  useEffect(() => {
    const { items: parsedItems, errors } = parseCommentsCsv(rawCsv);
    if (errors.length > 0) {
      setErrorLog(errors);
    } else {
      setItems(parsedItems);
    }

    const parsedRules = rawRules
      .split('\n')
      .map((r) => r.trim())
      .filter((r) => r.length > 0 && !r.startsWith('#'));
    setRules(parsedRules);
  }, []);

  const filteredItems = items.filter((item) => {
    if (selectedSplit === 'all') return true;
    return item.split === selectedSplit;
  });

  const needsCloudConsent = mode !== InferenceMode.ONLY_ON_DEVICE && !hasConsented;
  const activeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (mode !== InferenceMode.ONLY_ON_DEVICE && !cloudConsent.hasConsented() && activeAbortRef.current) {
      activeAbortRef.current.abort(new Error('consent_revoked: Cloud consent was revoked.'));
    }
  }, [hasConsented, mode]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort(new Error('eval_unmounted: Evaluation page unmounted.'));
    };
  }, []);

  const runBenchmark = async () => {
    if (filteredItems.length === 0) return;
    if (mode !== InferenceMode.ONLY_ON_DEVICE && !cloudConsent.hasConsented()) return;

    setIsRunning(true);
    setReport(null);
    setMarkdownOutput(null);
    setErrorLog([]);

    const predictions: EvalPrediction[] = [];
    const total = filteredItems.length;
    const isCloudEligibleMode = mode !== InferenceMode.ONLY_ON_DEVICE;
    const tracked = isCloudEligibleMode
      ? cloudConsent.trackCloudController()
      : { controller: new AbortController(), release: () => {} };
    activeAbortRef.current = tracked.controller;

    try {
      for (let i = 0; i < total; i++) {
        if (tracked.controller.signal.aborted) break;
        if (isCloudEligibleMode && !cloudConsent.hasConsented()) break;

        const item = filteredItems[i];
        setProgress({
          current: i + 1,
          total,
          lastItem: `Processing #${item.id}...`
        });

        let route: Route = 'prefer_device';
        if (mode === InferenceMode.ONLY_ON_DEVICE) route = 'only_device';
        if (mode === InferenceMode.ONLY_IN_CLOUD) route = 'only_cloud';

        try {
          const res = await classifyComment(
            item.text,
            route,
            rules,
            isCloudEligibleMode ? cloudConsent.hasConsented() : false,
            {
              signal: tracked.controller.signal,
              isConsented: () => (isCloudEligibleMode ? cloudConsent.hasConsented() : false)
            }
          );

          if (res.source === 'in_cloud' && !cloudConsent.hasConsented()) {
            setErrorLog((prev) => [...prev, `[Item ${item.id}]: Cloud consent revoked; result discarded.`]);
            break;
          }

          predictions.push({
            id: item.id,
            text: item.text,
            expected: item.expected,
            predicted: res.label,
            source: res.source,
            latencyMs: res.latencyMs
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          if (tracked.controller.signal.aborted || msg.includes('consent_revoked')) {
            setErrorLog((prev) => [...prev, `[Item ${item.id}]: Cloud benchmark cancelled (${msg}).`]);
            break;
          }
          predictions.push({
            id: item.id,
            text: item.text,
            expected: item.expected,
            predicted: 'invalid',
            source: route === 'only_cloud' ? 'in_cloud' : 'on_device',
            latencyMs: 0
          });
          setErrorLog((prev) => [...prev, `[Item ${item.id}]: ${msg}`]);
        }

        await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      tracked.release();
      if (activeAbortRef.current === tracked.controller) {
        activeAbortRef.current = null;
      }
    }

    const computedReport = computeEvaluationMetrics(predictions);
    setReport(computedReport);

    const chromeMatch = navigator.userAgent.match(/Chrome\/(\d+(\.\d+)*)/);
    const detectedChrome = chromeMatch
      ? chromeMatch[1]
      : navigator.userAgent.includes('Chrome')
        ? 'Detected Chrome'
        : 'Non-Chrome';
    const commitStr = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'dev';

    const deviceCount = predictions.filter((p) => p.source === 'on_device').length;
    const cloudCount = predictions.filter((p) => p.source === 'in_cloud').length;
    const observedSummary = `observed: ${deviceCount} on-device, ${cloudCount} in-cloud`;

    const modelDesc =
      mode === InferenceMode.ONLY_IN_CLOUD
        ? `gemini-3.5-flash-lite (Cloud) [${observedSummary}]`
        : mode === InferenceMode.ONLY_ON_DEVICE
          ? `on-device model (Built-in AI) [${observedSummary}]`
          : `hybrid (on-device preferred / Gemini cloud) [${observedSummary}]`;

    const generatedMd = generateResultsMarkdown(computedReport, {
      date: new Date().toISOString().split('T')[0],
      commit: commitStr,
      chromeVersion: detectedChrome,
      model: modelDesc,
      mode,
      split: selectedSplit,
      datasetVersion: EVAL_DATASET_VERSION,
      promptVersion: EVAL_PROMPT_VERSION
    });

    setMarkdownOutput(generatedMd);
    setIsRunning(false);
    showToast('success', `Benchmark finished for ${total} comments.`);
  };

  const handleDownloadResults = () => {
    if (!markdownOutput) return;
    const blob = new Blob([markdownOutput], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'RESULTS.md';
    link.click();
    URL.revokeObjectURL(url);
    showToast('success', 'Downloaded RESULTS.md.');
  };

  const handleCopyResults = async () => {
    if (!markdownOutput) return;
    try {
      await navigator.clipboard.writeText(markdownOutput);
      showToast('success', 'RESULTS.md copied to clipboard.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Clipboard access denied.';
      showToast('error', `Copy failed: ${msg}`);
    }
  };

  const progressPercent =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <section className="eval-shell" aria-labelledby="eval-page-title">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <div className="eval-header-bar">
        <div className="eval-header-bar__left">
          {onOpenMobileSidebar && (
            <button
              type="button"
              className="mobile-menu-trigger"
              onClick={onOpenMobileSidebar}
              aria-label="Open navigation sidebar"
            >
              <IconMenu size={18} />
            </button>
          )}
          <div>
            <h1 id="eval-page-title" className="app-title">
              In-Browser Evaluation Benchmark (/eval)
            </h1>
            <p className="app-subtitle">
              Desktop Chrome benchmark evaluating hybrid moderation against <code>eval/comments.csv</code>.
            </p>
          </div>
        </div>
        <TactileButton variant="secondary" size="sm" onClick={onBackToQueue}>
          ← Back to Queue
        </TactileButton>
      </div>

      {/* Benchmark Configuration Bar */}
      <div className="eval-config-bar">
        <div className="eval-config-field">
          <label htmlFor="eval-split-select" className="field-label">
            Dataset Split:
          </label>
          <select
            id="eval-split-select"
            className="control-select"
            value={selectedSplit}
            onChange={(e) => setSelectedSplit(e.target.value as 'tune' | 'test' | 'all')}
          >
            <option value="test">Test Split (Held-out Benchmark: 30 comments)</option>
            <option value="tune">Tune Split (Calibration: 30 comments)</option>
            <option value="all">All (Full Dataset: 60 comments)</option>
          </select>
        </div>

        <div className="eval-config-field">
          <label htmlFor="eval-mode-select" className="field-label">
            Inference Mode:
          </label>
          <select
            id="eval-mode-select"
            className="control-select"
            value={mode}
            onChange={(e) => setMode(e.target.value as InferenceMode)}
          >
            <option value={InferenceMode.PREFER_ON_DEVICE}>
              PREFER_ON_DEVICE (Hybrid Gemma + Cloud)
            </option>
            <option value={InferenceMode.ONLY_ON_DEVICE}>ONLY_ON_DEVICE (Local CPU Gemma)</option>
            <option value={InferenceMode.ONLY_IN_CLOUD}>ONLY_IN_CLOUD (Cloud Gemini)</option>
          </select>
        </div>

        <TactileButton
          variant="primary"
          onClick={runBenchmark}
          disabled={isRunning || filteredItems.length === 0 || needsCloudConsent}
        >
          {!isRunning && <IconPlay size={15} />}
          <span>{isRunning ? `Running (${progress.current}/${progress.total})...` : 'Run Benchmark'}</span>
        </TactileButton>
      </div>

      {needsCloudConsent && (
        <div className="eval-consent-warning">
          <strong>Cloud Consent Required:</strong> The selected mode (
          {mode === InferenceMode.ONLY_IN_CLOUD ? 'ONLY_IN_CLOUD' : 'PREFER_ON_DEVICE'}) requires
          cloud access, but Cloud Consent is currently OFF. Enable Cloud Consent in the sidebar, or
          select ONLY_ON_DEVICE.
        </div>
      )}

      {/* Progress Indicator */}
      {isRunning && (
        <div
          className="bento-card"
          style={{ borderColor: 'rgba(56, 189, 248, 0.4)', marginBottom: '20px' }}
          role="region"
          aria-label="Evaluation Progress"
        >
          <div className="bento-card__sub-row" aria-live="polite" aria-atomic="true">
            <span>
              Evaluating <span className="mono-metric">{progress.current}</span> of{' '}
              <span className="mono-metric">{progress.total}</span> comments in desktop Chrome...
            </span>
            <span className="mono-metric" style={{ color: '#38bdf8', fontWeight: 700 }}>
              {progressPercent}%
            </span>
          </div>
          <div
            className="progress-track"
            role="progressbar"
            aria-label="Evaluation benchmark progress"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>
          {progress.lastItem && (
            <div className="mono-metric" style={{ fontSize: '12px', color: '#94a3b8' }}>
              {progress.lastItem}
            </div>
          )}
        </div>
      )}

      {/* Error Log */}
      {errorLog.length > 0 && (
        <div className="alert-banner" role="alert">
          <strong>Errors during evaluation:</strong>
          <ul style={{ margin: '6px 0 0 0', paddingLeft: '20px' }}>
            {errorLog.map((err, i) => (
              <li key={i} className="mono-metric" style={{ fontSize: '12px' }}>
                {err}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Report Summary Cards */}
      {report && (
        <motion.div
          style={{ marginBottom: '30px' }}
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
        >
          <div className="eval-summary-grid">
            <div className="eval-stat-card">
              <div className="eval-stat-card__label">Accuracy (95% Wilson)</div>
              <div className="eval-stat-card__value mono-metric" style={{ color: '#34d399' }}>
                {report.accuracyInterval.formatted}
              </div>
              <div className="eval-stat-card__sub mono-metric">
                {report.correctCount} / {report.sampleSize} correct (Target: &gt;= 80.0%)
              </div>
            </div>

            <div className="eval-stat-card">
              <div className="eval-stat-card__label">Median Latency</div>
              <div className="eval-stat-card__value mono-metric" style={{ color: '#38bdf8' }}>
                {(report.medianLatencyMs / 1000).toFixed(2)} s
              </div>
              <div className="eval-stat-card__sub mono-metric">
                Target: &lt;= 10.0 s (p95 nearest-rank: {(report.p95LatencyMs / 1000).toFixed(2)}s)
              </div>
            </div>

            <div className="eval-stat-card">
              <div className="eval-stat-card__label">Local vs Cloud Accuracy</div>
              <div className="eval-stat-card__value mono-metric" style={{ color: '#fbbf24' }}>
                {report.localSharePercent}% local
              </div>
              <div className="eval-stat-card__sub mono-metric">
                Device: {report.onDeviceMetrics.correctCount}/{report.onDeviceCount} • Cloud:{' '}
                {report.inCloudMetrics.correctCount}/{report.inCloudCount}
              </div>
            </div>

            <div className="eval-stat-card">
              <div className="eval-stat-card__label">Harmless Wrongly Flagged</div>
              <div
                className="eval-stat-card__value mono-metric"
                style={{
                  color: report.harmlessWronglyFlagged === 0 ? '#34d399' : '#fb7185'
                }}
              >
                {report.harmlessWronglyFlagged}
              </div>
              <div className="eval-stat-card__sub">False positive violations on benign text</div>
            </div>
          </div>

          <div className="eval-export-actions">
            <TactileButton variant="primary" onClick={handleDownloadResults}>
              <IconDownload size={16} />
              <span>Download RESULTS.md</span>
            </TactileButton>
            <TactileButton variant="secondary" onClick={handleCopyResults}>
              <IconCopy size={16} />
              <span>Copy Markdown to Clipboard</span>
            </TactileButton>
          </div>

          <div className="eval-preview-box">
            <h2 style={{ margin: '0 0 12px 0', fontSize: '16px', color: '#e2e8f0' }}>
              Generated RESULTS.md Preview
            </h2>
            <pre className="eval-preview-pre">{markdownOutput}</pre>
          </div>
        </motion.div>
      )}
    </section>
  );
};

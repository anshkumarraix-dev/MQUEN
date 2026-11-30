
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

  // Hybrid is the default. The user can select another mode manually.
  const [mode, setMode] = useState<InferenceMode>(
    InferenceMode.PREFER_ON_DEVICE
  );

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    lastItem?: string;
  }>({
    current: 0,
    total: 0
  });

  const [report, setReport] = useState<EvalReport | null>(null);
  const [markdownOutput, setMarkdownOutput] = useState<string | null>(null);
  const [errorLog, setErrorLog] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastItem | null>(null);

  const activeAbortRef = useRef<AbortController | null>(null);

  const showToast = (tone: ToastItem['tone'], message: string) => {
    setToast({
      id: `${Date.now()}-${Math.random()}`,
      tone,
      message
    });
  };

  useEffect(() => {
    if (!toast) return;

    const timer = window.setTimeout(() => setToast(null), 5000);

    return () => window.clearTimeout(timer);
  }, [toast]);

  // Load evaluation dataset and moderation rules.
  useEffect(() => {
    const { items: parsedItems, errors } = parseCommentsCsv(rawCsv);

    if (errors.length > 0) {
      setErrorLog(errors);
    } else {
      setItems(parsedItems);
    }

    const parsedRules = rawRules
      .split('\n')
      .map((rule) => rule.trim())
      .filter((rule) => rule.length > 0 && !rule.startsWith('#'));

    setRules(parsedRules);
  }, []);

  const testCount = items.filter((item) => item.split === 'test').length;
  const tuneCount = items.filter((item) => item.split === 'tune').length;
  const allCount = items.length;

  const filteredItems = items.filter((item) => {
    if (selectedSplit === 'all') return true;
    return item.split === selectedSplit;
  });

  const isCloudMode = mode !== InferenceMode.ONLY_ON_DEVICE;
  const needsCloudConsent = isCloudMode && !hasConsented;

  // Cancel cloud evaluation if consent is revoked.
  useEffect(() => {
    if (
      mode !== InferenceMode.ONLY_ON_DEVICE &&
      !cloudConsent.hasConsented() &&
      activeAbortRef.current
    ) {
      activeAbortRef.current.abort(
        new Error('consent_revoked: Cloud consent was revoked.')
      );
    }
  }, [hasConsented, mode]);

  // Cancel evaluation when leaving this page.
  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort(
        new Error('eval_unmounted: Evaluation page unmounted.')
      );
    };
  }, []);

  const runBenchmark = async () => {
    if (filteredItems.length === 0 || isRunning) return;

    const cloudRequired = mode !== InferenceMode.ONLY_ON_DEVICE;

    if (cloudRequired && !cloudConsent.hasConsented()) {
      showToast(
        'error',
        'Enable Cloud Consent before running this inference mode.'
      );
      return;
    }

    setIsRunning(true);
    setReport(null);
    setMarkdownOutput(null);
    setErrorLog([]);
    setProgress({
      current: 0,
      total: filteredItems.length
    });

    const predictions: EvalPrediction[] = [];
    const total = filteredItems.length;
    let errorCount = 0;

    const tracked = cloudRequired
      ? cloudConsent.trackCloudController()
      : {
        controller: new AbortController(),
        release: () => { }
      };

    activeAbortRef.current = tracked.controller;

    // Map the selected UI mode to the application route.
    let route: Route;

    switch (mode) {
      case InferenceMode.ONLY_ON_DEVICE:
        route = 'only_device';
        break;

      case InferenceMode.ONLY_IN_CLOUD:
        route = 'only_cloud';
        break;

      case InferenceMode.PREFER_ON_DEVICE:
      default:
        route = 'prefer_device';
        break;
    }

    try {
      for (let i = 0; i < total; i++) {
        if (tracked.controller.signal.aborted) break;

        if (cloudRequired && !cloudConsent.hasConsented()) {
          errorCount += 1;
          setErrorLog((previous) => [
            ...previous,
            'Cloud consent was revoked. Evaluation stopped.'
          ]);
          break;
        }

        const item = filteredItems[i];

        setProgress({
          current: i + 1,
          total,
          lastItem: `Processing #${item.id}...`
        });

        try {
          const result = await classifyComment(
            item.text,
            route,
            rules,
            cloudRequired ? cloudConsent.hasConsented() : false,
            {
              signal: tracked.controller.signal,
              isConsented: () =>
                cloudRequired
                  ? cloudConsent.hasConsented()
                  : false
            }
          );

          if (
            result.source === 'in_cloud' &&
            !cloudConsent.hasConsented()
          ) {
            errorCount += 1;
            setErrorLog((previous) => [
              ...previous,
              `[Item ${item.id}]: Cloud consent revoked; result discarded.`
            ]);
            break;
          }

          // Cloud-only mode must never accept an on-device result.
          if (
            mode === InferenceMode.ONLY_IN_CLOUD &&
            result.source !== 'in_cloud'
          ) {
            throw new Error(
              'cloud_source_mismatch: Expected Gemini Cloud, but the response was not identified as cloud inference.'
            );
          }

          // Device-only mode must never accept a cloud result.
          if (
            mode === InferenceMode.ONLY_ON_DEVICE &&
            result.source !== 'on_device'
          ) {
            throw new Error(
              'device_source_mismatch: Expected on-device inference, but the response was not identified as local inference.'
            );
          }

          predictions.push({
            id: item.id,
            text: item.text,
            expected: item.expected,
            predicted: result.label,
            source: result.source,
            latencyMs: result.latencyMs
          });
        } catch (error: unknown) {
          const message =
            error instanceof Error ? error.message : String(error);

          if (
            tracked.controller.signal.aborted ||
            message.includes('consent_revoked')
          ) {
            errorCount += 1;
            setErrorLog((previous) => [
              ...previous,
              `[Item ${item.id}]: Evaluation cancelled (${message}).`
            ]);
            break;
          }

          // Failed inference is logged, not counted as a prediction.
          errorCount += 1;
          setErrorLog((previous) => [
            ...previous,
            `[Item ${item.id}]: ${message}`
          ]);
        }

        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : String(error);

      errorCount += 1;
      setErrorLog((previous) => [
        ...previous,
        `Benchmark error: ${message}`
      ]);
    } finally {
      tracked.release();

      if (activeAbortRef.current === tracked.controller) {
        activeAbortRef.current = null;
      }

      setIsRunning(false);
    }

    const computedReport = computeEvaluationMetrics(predictions);
    setReport(computedReport);

    const chromeMatch = navigator.userAgent.match(/Chrome\/(\d+(\.\d+)*)/);

    const detectedChrome = chromeMatch
      ? chromeMatch[1]
      : navigator.userAgent.includes('Chrome')
        ? 'Detected Chrome'
        : 'Non-Chrome';

    const commitStr =
      typeof __APP_COMMIT__ !== 'undefined'
        ? __APP_COMMIT__
        : 'dev';

    const deviceCount = predictions.filter(
      (prediction) => prediction.source === 'on_device'
    ).length;

    const cloudCount = predictions.filter(
      (prediction) => prediction.source === 'in_cloud'
    ).length;

    const observedSummary =
      `observed: ${deviceCount} on-device, ${cloudCount} in-cloud`;

    const modelDesc =
      mode === InferenceMode.ONLY_IN_CLOUD
        ? `gemini-3.5-flash-lite (Cloud) [${observedSummary}]`
        : mode === InferenceMode.ONLY_ON_DEVICE
          ? `on-device model (Built-in AI) [${observedSummary}]`
          : `hybrid (on-device preferred / Gemini cloud) [${observedSummary}]`;

    const generatedMarkdown = generateResultsMarkdown(
      computedReport,
      {
        date: new Date().toISOString().split('T')[0],
        commit: commitStr,
        chromeVersion: detectedChrome,
        model: modelDesc,
        mode,
        split: selectedSplit,
        datasetVersion: EVAL_DATASET_VERSION,
        promptVersion: EVAL_PROMPT_VERSION
      }
    );

    setMarkdownOutput(generatedMarkdown);

    const toastTone: ToastItem['tone'] =
      predictions.length === 0 && errorCount > 0
        ? 'warning'
        : errorCount > 0
          ? 'warning'
          : 'success';

    showToast(
      toastTone,
      `Evaluation finished: ${predictions.length} successful results out of ${total} comments.`
    );
  };

  const handleDownloadResults = () => {
    if (!markdownOutput) return;

    const blob = new Blob(
      [markdownOutput],
      { type: 'text/markdown;charset=utf-8' }
    );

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
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Clipboard access denied.';

      showToast('error', `Copy failed: ${message}`);
    }
  };

  const progressPercent =
    progress.total > 0
      ? Math.min(
        100,
        Math.round((progress.current / progress.total) * 100)
      )
      : 0;

  return (
    <section
      className="eval-shell"
      aria-labelledby="eval-page-title"
    >
      <ToastBanner
        toast={toast}
        onDismiss={() => setToast(null)}
      />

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
            <h1
              id="eval-page-title"
              className="app-title"
            >
              In-Browser Evaluation Benchmark (/eval)
            </h1>

            <p className="app-subtitle">
              Evaluation benchmark with selectable local, cloud and hybrid inference.
            </p>
          </div>
        </div>

        <TactileButton
          variant="secondary"
          size="sm"
          onClick={onBackToQueue}
        >
          ← Back to Queue
        </TactileButton>
      </div>

      <div className="eval-config-bar">
        <div className="eval-config-field">
          <label
            htmlFor="eval-split-select"
            className="field-label"
          >
            Dataset Split:
          </label>

          <select
            id="eval-split-select"
            className="control-select"
            value={selectedSplit}
            onChange={(event) =>
              setSelectedSplit(
                event.target.value as 'tune' | 'test' | 'all'
              )
            }
          >
            <option value="test">
              Test Split (Held-out Benchmark: {testCount} comments)
            </option>

            <option value="tune">
              Tune Split (Calibration: {tuneCount} comments)
            </option>

            <option value="all">
              All (Full Dataset: {allCount} comments)
            </option>
          </select>
        </div>

        <div className="eval-config-field">
          <label
            htmlFor="eval-mode-select"
            className="field-label"
          >
            Inference Mode:
          </label>

          <select
            id="eval-mode-select"
            className="control-select"
            value={mode}
            onChange={(event) =>
              setMode(event.target.value as InferenceMode)
            }
            disabled={isRunning}
          >
            <option value={InferenceMode.ONLY_ON_DEVICE}>
              ONLY_ON_DEVICE (Local Gemma)
            </option>

            <option value={InferenceMode.ONLY_IN_CLOUD}>
              ONLY_IN_CLOUD (Cloud Gemini)
            </option>

            <option value={InferenceMode.PREFER_ON_DEVICE}>
              PREFER_ON_DEVICE (Hybrid Gemma + Cloud)
            </option>
          </select>
        </div>

        <TactileButton
          variant="primary"
          onClick={runBenchmark}
          disabled={
            isRunning ||
            filteredItems.length === 0 ||
            needsCloudConsent
          }
        >
          {!isRunning && <IconPlay size={15} />}

          <span>
            {isRunning
              ? `Running (${progress.current}/${progress.total})...`
              : 'Run Benchmark'}
          </span>
        </TactileButton>
      </div>

      {needsCloudConsent && (
        <div className="eval-consent-warning">
          <strong>Cloud Consent Required:</strong>{' '}
          The selected mode requires cloud access, but Cloud Consent
          is currently OFF. Enable Cloud Consent in the sidebar,
          or select ONLY_ON_DEVICE.
        </div>
      )}

      {isRunning && (
        <div
          className="bento-card"
          style={{
            borderColor: 'rgba(56, 189, 248, 0.4)',
            marginBottom: '20px'
          }}
          role="region"
          aria-label="Evaluation Progress"
        >
          <div
            className="bento-card__sub-row"
            aria-live="polite"
            aria-atomic="true"
          >
            <span>
              Evaluating{' '}
              <span className="mono-metric">
                {progress.current}
              </span>{' '}
              of{' '}
              <span className="mono-metric">
                {progress.total}
              </span>{' '}
              comments...
            </span>

            <span
              className="mono-metric"
              style={{
                color: '#38bdf8',
                fontWeight: 700
              }}
            >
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
            <div
              className="progress-fill"
              style={{
                width: `${progressPercent}%`
              }}
            />
          </div>

          {progress.lastItem && (
            <div
              className="mono-metric"
              style={{
                fontSize: '12px',
                color: '#94a3b8'
              }}
            >
              {progress.lastItem}
            </div>
          )}
        </div>
      )}

      {errorLog.length > 0 && (
        <div
          className="alert-banner"
          role="alert"
        >
          <strong>Errors during evaluation:</strong>

          <ul
            style={{
              margin: '6px 0 0 0',
              paddingLeft: '20px'
            }}
          >
            {errorLog.map((error, index) => (
              <li
                key={index}
                className="mono-metric"
                style={{ fontSize: '12px' }}
              >
                {error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {report && (
        <motion.div
          style={{ marginBottom: '30px' }}
          initial={
            reducedMotion
              ? false
              : { opacity: 0, y: 10 }
          }
          animate={
            reducedMotion
              ? undefined
              : { opacity: 1, y: 0 }
          }
          transition={{ duration: 0.22 }}
        >
          <div className="eval-summary-grid">
            <div className="eval-stat-card">
              <div className="eval-stat-card__label">
                Accuracy (95% Wilson)
              </div>

              <div
                className="eval-stat-card__value mono-metric"
                style={{ color: '#34d399' }}
              >
                {report.accuracyInterval.formatted}
              </div>

              <div className="eval-stat-card__sub mono-metric">
                {report.correctCount} / {report.sampleSize} correct
                (Target: &gt;= 80.0%)
              </div>
            </div>

            <div className="eval-stat-card">
              <div className="eval-stat-card__label">
                Median Latency
              </div>

              <div
                className="eval-stat-card__value mono-metric"
                style={{ color: '#38bdf8' }}
              >
                {(report.medianLatencyMs / 1000).toFixed(2)} s
              </div>

              <div className="eval-stat-card__sub mono-metric">
                Target: &lt;= 10.0 s (p95 nearest-rank:{' '}
                {(report.p95LatencyMs / 1000).toFixed(2)}s)
              </div>
            </div>

            <div className="eval-stat-card">
              <div className="eval-stat-card__label">
                Local vs Cloud Accuracy
              </div>

              <div
                className="eval-stat-card__value mono-metric"
                style={{ color: '#fbbf24' }}
              >
                {report.localSharePercent}% local
              </div>

              <div className="eval-stat-card__sub mono-metric">
                Device: {report.onDeviceMetrics.correctCount}/
                {report.onDeviceCount} • Cloud:{' '}
                {report.inCloudMetrics.correctCount}/
                {report.inCloudCount}
              </div>
            </div>

            <div className="eval-stat-card">
              <div className="eval-stat-card__label">
                Harmless Wrongly Flagged
              </div>

              <div
                className="eval-stat-card__value mono-metric"
                style={{
                  color:
                    report.harmlessWronglyFlagged === 0
                      ? '#34d399'
                      : '#fb7185'
                }}
              >
                {report.harmlessWronglyFlagged}
              </div>

              <div className="eval-stat-card__sub">
                False positive violations on benign text
              </div>
            </div>
          </div>

          <div className="eval-export-actions">
            <TactileButton
              variant="primary"
              onClick={handleDownloadResults}
            >
              <IconDownload size={16} />
              <span>Download RESULTS.md</span>
            </TactileButton>

            <TactileButton
              variant="secondary"
              onClick={handleCopyResults}
            >
              <IconCopy size={16} />
              <span>Copy Markdown to Clipboard</span>
            </TactileButton>
          </div>

          <div className="eval-preview-box">
            <h2
              style={{
                margin: '0 0 12px 0',
                fontSize: '16px',
                color: '#e2e8f0'
              }}
            >
              Generated RESULTS.md Preview
            </h2>

            <pre className="eval-preview-pre">
              {markdownOutput}
            </pre>
          </div>
        </motion.div>
      )}
    </section>
  );
};

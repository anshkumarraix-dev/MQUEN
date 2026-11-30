import React, { useState, useEffect } from 'react';
import { InferenceMode } from 'firebase/ai';
import { classifyComment } from './ai/moderation';
import { Route } from './core/types';
import { parseCommentsCsv } from './core/csv';
import {
  computeEvaluationMetrics,
  generateResultsMarkdown,
  EvalItem,
  EvalPrediction,
  EvalReport
} from './core/metrics';

// Import raw CSV string from eval/comments.csv using Vite raw loader
import rawCsv from '../eval/comments.csv?raw';
import rawRules from '../eval/rules.txt?raw';

export const EvalPage: React.FC<{ onBackToQueue: () => void }> = ({ onBackToQueue }) => {
  const [items, setItems] = useState<EvalItem[]>([]);
  const [rules, setRules] = useState<string[]>([]);
  const [selectedSplit, setSelectedSplit] = useState<'tune' | 'test' | 'all'>('test');
  const [mode, setMode] = useState<InferenceMode>(InferenceMode.PREFER_ON_DEVICE);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ current: number; total: number; lastItem?: string }>({ current: 0, total: 0 });
  const [report, setReport] = useState<EvalReport | null>(null);
  const [markdownOutput, setMarkdownOutput] = useState<string | null>(null);
  const [errorLog, setErrorLog] = useState<string[]>([]);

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

  const runBenchmark = async () => {
    if (filteredItems.length === 0) return;

    setIsRunning(true);
    setReport(null);
    setMarkdownOutput(null);
    setErrorLog([]);

    const predictions: EvalPrediction[] = [];
    const total = filteredItems.length;

    for (let i = 0; i < total; i++) {
      const item = filteredItems[i];
      setProgress({
        current: i + 1,
        total,
        lastItem: `Processing #${item.id}...`
      });

      // Map InferenceMode to Route
      let route: Route = 'prefer_device';
      if (mode === InferenceMode.ONLY_ON_DEVICE) route = 'only_device';
      if (mode === InferenceMode.ONLY_IN_CLOUD) route = 'only_cloud';

      const consentAllowed = mode !== InferenceMode.ONLY_ON_DEVICE;

      try {
        const res = await classifyComment(item.text, route, rules, consentAllowed);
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

      // Allow UI to breathe
      await new Promise((r) => setTimeout(r, 20));
    }

    const computedReport = computeEvaluationMetrics(predictions);
    setReport(computedReport);

    const generatedMd = generateResultsMarkdown(computedReport, {
      date: new Date().toISOString().split('T')[0],
      commit: 'release-a-p4',
      chromeVersion: navigator.userAgent.includes('Chrome') ? '158' : 'Unknown',
      model: mode === InferenceMode.ONLY_IN_CLOUD ? 'gemini-3.5-flash-lite (Cloud)' : 'Gemma 4 (Local CPU / Built-in AI)',
      mode,
      split: selectedSplit
    });

    setMarkdownOutput(generatedMd);
    setIsRunning(false);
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
  };

  const handleCopyResults = () => {
    if (!markdownOutput) return;
    navigator.clipboard.writeText(markdownOutput);
    alert('RESULTS.md copied to clipboard!');
  };

  return (
    <div style={{ maxWidth: '960px', margin: '30px auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #334155', paddingBottom: '16px' }}>
        <div>
          <h1 style={{ margin: '0 0 6px 0', fontSize: '26px', color: '#38bdf8' }}>
            In-Browser Evaluation Benchmark (/eval)
          </h1>
          <p style={{ margin: 0, color: '#94a3b8', fontSize: '14px' }}>
            Desktop Chrome benchmark evaluating hybrid moderation against <code>eval/comments.csv</code>.
          </p>
        </div>
        <button
          onClick={onBackToQueue}
          style={{
            backgroundColor: '#334155',
            color: '#cbd5e1',
            border: 'none',
            padding: '8px 16px',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '13px',
            fontWeight: 600
          }}
        >
          ← Back to Queue
        </button>
      </header>

      {/* Benchmark Configuration Bar */}
      <div style={{ backgroundColor: '#1e293b', padding: '16px', borderRadius: '8px', border: '1px solid #334155', marginBottom: '24px', display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>Dataset Split:</label>
          <select
            value={selectedSplit}
            onChange={(e) => setSelectedSplit(e.target.value as 'tune' | 'test' | 'all')}
            style={{ backgroundColor: '#0f172a', color: '#f8fafc', border: '1px solid #475569', padding: '6px 12px', borderRadius: '6px', fontSize: '13px' }}
          >
            <option value="test">Test Split (Held-out Benchmark: 30 comments)</option>
            <option value="tune">Tune Split (Calibration: 30 comments)</option>
            <option value="all">All (Full Dataset: 60 comments)</option>
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>Inference Mode:</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as InferenceMode)}
            style={{ backgroundColor: '#0f172a', color: '#f8fafc', border: '1px solid #475569', padding: '6px 12px', borderRadius: '6px', fontSize: '13px' }}
          >
            <option value={InferenceMode.PREFER_ON_DEVICE}>PREFER_ON_DEVICE (Hybrid Gemma + Cloud)</option>
            <option value={InferenceMode.ONLY_ON_DEVICE}>ONLY_ON_DEVICE (Local CPU Gemma)</option>
            <option value={InferenceMode.ONLY_IN_CLOUD}>ONLY_IN_CLOUD (Cloud Gemini)</option>
          </select>
        </div>

        <div style={{ alignSelf: 'flex-end' }}>
          <button
            onClick={runBenchmark}
            disabled={isRunning || filteredItems.length === 0}
            style={{
              backgroundColor: '#059669',
              color: '#fff',
              border: 'none',
              padding: '8px 20px',
              borderRadius: '6px',
              cursor: isRunning ? 'not-allowed' : 'pointer',
              fontWeight: 600,
              fontSize: '14px'
            }}
          >
            {isRunning ? `Running (${progress.current}/${progress.total})...` : '▶ Run Benchmark'}
          </button>
        </div>
      </div>

      {/* Progress Indicator */}
      {isRunning && (
        <div style={{ backgroundColor: '#1e293b', padding: '16px', borderRadius: '8px', border: '1px solid #0284c7', marginBottom: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '14px' }}>
            <span>Evaluating {progress.current} of {progress.total} comments in desktop Chrome...</span>
            <span style={{ color: '#38bdf8' }}>{Math.round((progress.current / progress.total) * 100)}%</span>
          </div>
          <div style={{ width: '100%', height: '8px', backgroundColor: '#0f172a', borderRadius: '4px', overflow: 'hidden' }}>
            <div style={{ width: `${(progress.current / progress.total) * 100}%`, height: '100%', backgroundColor: '#38bdf8', transition: 'width 0.2s' }} />
          </div>
          {progress.lastItem && <div style={{ marginTop: '8px', fontSize: '12px', color: '#94a3b8' }}>{progress.lastItem}</div>}
        </div>
      )}

      {/* Error Log */}
      {errorLog.length > 0 && (
        <div style={{ backgroundColor: '#450a0a', border: '1px solid #ef4444', padding: '14px', borderRadius: '8px', marginBottom: '24px', color: '#fecaca', fontSize: '13px' }}>
          <strong>Errors during evaluation:</strong>
          <ul style={{ margin: '6px 0 0 0', paddingLeft: '20px' }}>
            {errorLog.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Report Summary Cards */}
      {report && (
        <div style={{ marginBottom: '30px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px', marginBottom: '20px' }}>
            <div style={{ backgroundColor: '#1e293b', padding: '14px', borderRadius: '6px', border: '1px solid #334155' }}>
              <div style={{ fontSize: '12px', color: '#94a3b8', textTransform: 'uppercase' }}>Accuracy (95% Wilson)</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: '#10b981', marginTop: '4px' }}>
                {report.accuracyInterval.formatted}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                {report.correctCount} / {report.sampleSize} correct (Target: $\ge 24/30$)
              </div>
            </div>

            <div style={{ backgroundColor: '#1e293b', padding: '14px', borderRadius: '6px', border: '1px solid #334155' }}>
              <div style={{ fontSize: '12px', color: '#94a3b8', textTransform: 'uppercase' }}>Median Latency</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: '#38bdf8', marginTop: '4px' }}>
                {(report.medianLatencyMs / 1000).toFixed(2)} s
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                Target: $\le 10.0$ s (p95: {(report.p95LatencyMs / 1000).toFixed(2)}s)
              </div>
            </div>

            <div style={{ backgroundColor: '#1e293b', padding: '14px', borderRadius: '6px', border: '1px solid #334155' }}>
              <div style={{ fontSize: '12px', color: '#94a3b8', textTransform: 'uppercase' }}>Local Share</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: '#f59e0b', marginTop: '4px' }}>
                {report.localSharePercent}%
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                {report.onDeviceCount} device / {report.inCloudCount} cloud
              </div>
            </div>

            <div style={{ backgroundColor: '#1e293b', padding: '14px', borderRadius: '6px', border: '1px solid #334155' }}>
              <div style={{ fontSize: '12px', color: '#94a3b8', textTransform: 'uppercase' }}>Harmless Wrongly Flagged</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: report.harmlessWronglyFlagged === 0 ? '#10b981' : '#f87171', marginTop: '4px' }}>
                {report.harmlessWronglyFlagged}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                False positive violations on benign text
              </div>
            </div>
          </div>

          {/* Action Buttons to Export RESULTS.md */}
          <div style={{ display: 'flex', gap: '10px', marginBottom: '24px' }}>
            <button
              onClick={handleDownloadResults}
              style={{
                backgroundColor: '#2563eb',
                color: '#fff',
                border: 'none',
                padding: '10px 18px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '13px'
              }}
            >
              📥 Download RESULTS.md
            </button>
            <button
              onClick={handleCopyResults}
              style={{
                backgroundColor: '#334155',
                color: '#cbd5e1',
                border: '1px solid #475569',
                padding: '10px 18px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '13px'
              }}
            >
              📋 Copy Markdown to Clipboard
            </button>
          </div>

          {/* Markdown Preview */}
          <div style={{ backgroundColor: '#0f172a', padding: '20px', borderRadius: '8px', border: '1px solid #334155', overflowX: 'auto' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '16px', color: '#94a3b8' }}>Generated RESULTS.md Preview</h3>
            <pre style={{ margin: 0, fontSize: '12px', color: '#cbd5e1', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>
              {markdownOutput}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

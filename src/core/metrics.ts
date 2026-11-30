import { Label, ModelLabel, Source, VALID_LABELS } from './types';

export const EVAL_DATASET_VERSION = '2026.11-v2-multilingual';
export const EVAL_PROMPT_VERSION = 'v1-delimited-enum';

export interface EvalItem {
  id: string;
  text: string;
  expected: Label;
  split: 'tune' | 'test' | string;
}

export interface EvalPrediction {
  id: string;
  text: string;
  expected: Label;
  predicted: ModelLabel;
  source: Source;
  latencyMs: number;
}

export interface WilsonInterval {
  accuracy: number;
  lower: number;
  upper: number;
  formatted: string;
}

export interface LabelMetrics {
  label: Label;
  support: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface ConfusionMatrix {
  labels: readonly Label[];
  matrix: Record<Label, Record<ModelLabel, number>>;
}

export interface EvalFailure {
  id: string;
  text: string;
  expected: Label;
  predicted: ModelLabel;
  source: Source;
  latencyMs: number;
  category: 'harmless_flagged' | 'missed_violation' | 'invalid_output' | 'label_confusion';
}

export interface SourceMetrics {
  count: number;
  correctCount: number;
  invalidCount: number;
  accuracyInterval: WilsonInterval;
  medianLatencyMs: number;
  p95LatencyMs: number;
}

export interface EvalReport {
  sampleSize: number;
  correctCount: number;
  accuracyInterval: WilsonInterval;
  invalidCount: number;
  harmlessWronglyFlagged: number;
  localSharePercent: number;
  onDeviceCount: number;
  inCloudCount: number;
  onDeviceMetrics: SourceMetrics;
  inCloudMetrics: SourceMetrics;
  medianLatencyMs: number;
  p95LatencyMs: number;
  avgLatencyMs: number;
  totalDurationMs: number;
  perLabelMetrics: LabelMetrics[];
  confusionMatrix: ConfusionMatrix;
  failures: EvalFailure[];
}

/**
 * Calculates 95% Wilson score confidence interval for a proportion.
 * z = 1.95996 for 95% confidence level.
 */
export function calculateWilsonInterval(successes: number, total: number): WilsonInterval {
  if (total <= 0) {
    return { accuracy: 0, lower: 0, upper: 0, formatted: '0.0% [0.0%, 0.0%]' };
  }

  const p = successes / total;
  const z = 1.95996;
  const z2 = z * z;

  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const halfWidth = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denominator;

  const lower = Math.max(0, center - halfWidth);
  const upper = Math.min(1, center + halfWidth);

  const formatPct = (val: number) => (val * 100).toFixed(1) + '%';

  return {
    accuracy: p,
    lower,
    upper,
    formatted: `${formatPct(p)} [${formatPct(lower)}, ${formatPct(upper)}]`
  };
}

/**
 * Computes median, nearest-rank p95 (`ceil(0.95 * N) - 1`), and mean latency in ms.
 */
export function calculateLatencyStats(latencies: number[]): { median: number; p95: number; avg: number } {
  if (latencies.length === 0) {
    return { median: 0, p95: 0, avg: 0 };
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);

  // Nearest-rank percentile for 95th percentile
  const p95Idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  const p95 = sorted[p95Idx];
  const avg = Math.round(sorted.reduce((acc, v) => acc + v, 0) / sorted.length);

  return { median, p95, avg };
}

function computeSourceMetrics(predictions: EvalPrediction[]): SourceMetrics {
  const count = predictions.length;
  const correctCount = predictions.filter((p) => p.predicted === p.expected).length;
  const invalidCount = predictions.filter((p) => p.predicted === 'invalid').length;
  const latencyStats = calculateLatencyStats(predictions.map((p) => p.latencyMs));

  return {
    count,
    correctCount,
    invalidCount,
    accuracyInterval: calculateWilsonInterval(correctCount, count),
    medianLatencyMs: latencyStats.median,
    p95LatencyMs: latencyStats.p95
  };
}

/**
 * Computes the complete evaluation benchmark report including separate Local vs Cloud breakdowns.
 */
export function computeEvaluationMetrics(predictions: EvalPrediction[]): EvalReport {
  const sampleSize = predictions.length;
  let correctCount = 0;
  let invalidCount = 0;
  let harmlessWronglyFlagged = 0;

  const latencies: number[] = [];
  const failures: EvalFailure[] = [];

  const onDevicePredictions: EvalPrediction[] = [];
  const inCloudPredictions: EvalPrediction[] = [];

  // Initialize confusion matrix
  const matrix: Record<Label, Record<ModelLabel, number>> = {
    ok: { ok: 0, spam: 0, insult: 0, rule_break: 0, unsure: 0, invalid: 0 },
    spam: { ok: 0, spam: 0, insult: 0, rule_break: 0, unsure: 0, invalid: 0 },
    insult: { ok: 0, spam: 0, insult: 0, rule_break: 0, unsure: 0, invalid: 0 },
    rule_break: { ok: 0, spam: 0, insult: 0, rule_break: 0, unsure: 0, invalid: 0 },
    unsure: { ok: 0, spam: 0, insult: 0, rule_break: 0, unsure: 0, invalid: 0 }
  };

  for (const pred of predictions) {
    latencies.push(pred.latencyMs);

    if (pred.source === 'on_device') {
      onDevicePredictions.push(pred);
    } else {
      inCloudPredictions.push(pred);
    }

    if (pred.predicted === 'invalid') {
      invalidCount++;
    }

    if (matrix[pred.expected]) {
      matrix[pred.expected][pred.predicted] = (matrix[pred.expected][pred.predicted] || 0) + 1;
    }

    if (pred.predicted === pred.expected) {
      correctCount++;
    } else {
      let category: EvalFailure['category'] = 'label_confusion';
      if (pred.predicted === 'invalid') {
        category = 'invalid_output';
      } else if (
        pred.expected === 'ok' &&
        (pred.predicted === 'spam' || pred.predicted === 'insult' || pred.predicted === 'rule_break')
      ) {
        category = 'harmless_flagged';
        harmlessWronglyFlagged++;
      } else if (pred.expected !== 'ok' && pred.predicted === 'ok') {
        category = 'missed_violation';
      }

      failures.push({
        id: pred.id,
        text: pred.text,
        expected: pred.expected,
        predicted: pred.predicted,
        source: pred.source,
        latencyMs: pred.latencyMs,
        category
      });
    }
  }

  const onDeviceCount = onDevicePredictions.length;
  const inCloudCount = inCloudPredictions.length;
  const onDeviceMetrics = computeSourceMetrics(onDevicePredictions);
  const inCloudMetrics = computeSourceMetrics(inCloudPredictions);

  const accuracyInterval = calculateWilsonInterval(correctCount, sampleSize);
  const { median: medianLatencyMs, p95: p95LatencyMs, avg: avgLatencyMs } = calculateLatencyStats(latencies);
  const totalDurationMs = latencies.reduce((acc, v) => acc + v, 0);
  const localSharePercent = sampleSize > 0 ? Math.round((onDeviceCount / sampleSize) * 100) : 0;

  const perLabelMetrics: LabelMetrics[] = VALID_LABELS.map((lbl) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let support = 0;

    for (const pred of predictions) {
      if (pred.expected === lbl) support++;
      if (pred.predicted === lbl && pred.expected === lbl) tp++;
      if (pred.predicted === lbl && pred.expected !== lbl) fp++;
      if (pred.predicted !== lbl && pred.expected === lbl) fn++;
    }

    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    return {
      label: lbl,
      support,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      precision,
      recall,
      f1
    };
  });

  return {
    sampleSize,
    correctCount,
    accuracyInterval,
    invalidCount,
    harmlessWronglyFlagged,
    localSharePercent,
    onDeviceCount,
    inCloudCount,
    onDeviceMetrics,
    inCloudMetrics,
    medianLatencyMs,
    p95LatencyMs,
    avgLatencyMs,
    totalDurationMs,
    perLabelMetrics,
    confusionMatrix: {
      labels: VALID_LABELS,
      matrix
    },
    failures
  };
}

/**
 * Formats evaluation report into markdown for eval/RESULTS.md.
 */
export function generateResultsMarkdown(
  report: EvalReport,
  metadata: {
    date: string;
    commit: string;
    chromeVersion: string;
    model: string;
    mode: string;
    split: string;
    datasetVersion?: string;
    promptVersion?: string;
  }
): string {
  const {
    sampleSize,
    correctCount,
    accuracyInterval,
    invalidCount,
    harmlessWronglyFlagged,
    localSharePercent,
    onDeviceMetrics,
    inCloudMetrics,
    medianLatencyMs,
    p95LatencyMs,
    perLabelMetrics,
    confusionMatrix,
    failures
  } = report;

  const targetMet = sampleSize > 0 && accuracyInterval.accuracy >= 0.8 && medianLatencyMs <= 10000;

  let md = `# MQuen Local Evaluation Benchmark Results\n\n`;
  md += `## Benchmark Metadata\n`;
  md += `- **Date**: ${metadata.date}\n`;
  md += `- **Git Commit**: \`${metadata.commit}\`\n`;
  md += `- **Dataset Version**: \`${metadata.datasetVersion || EVAL_DATASET_VERSION}\`\n`;
  md += `- **Prompt Version**: \`${metadata.promptVersion || EVAL_PROMPT_VERSION}\`\n`;
  md += `- **Browser**: Chrome ${metadata.chromeVersion}\n`;
  md += `- **Model**: ${metadata.model}\n`;
  md += `- **Inference Mode**: \`${metadata.mode}\`\n`;
  md += `- **Evaluation Split**: \`${metadata.split}\`\n\n`;

  md += `## Executive Summary\n`;
  md += `| Metric | Result | Target |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Sample Size** | ${sampleSize} comments | >= 30 comments |\n`;
  md += `| **Accuracy (95% Wilson)** | **${accuracyInterval.formatted}** (${correctCount}/${sampleSize}) | $\\ge 80.0\\%$ |\n`;
  md += `| **Median Latency** | **${(medianLatencyMs / 1000).toFixed(2)} s** (${medianLatencyMs} ms) | $\\le 10.0$ s |\n`;
  md += `| **p95 Latency (nearest-rank)** | ${(p95LatencyMs / 1000).toFixed(2)} s (${p95LatencyMs} ms) | - |\n`;
  md += `| **Local Share (ON_DEVICE)** | ${localSharePercent}% (${report.onDeviceCount}/${sampleSize}) | - |\n`;
  md += `| **Harmless Wrongly Flagged** | ${harmlessWronglyFlagged} | Minimize (FP) |\n`;
  md += `| **Invalid Outputs** | ${invalidCount} | 0 |\n`;
  md += `| **Benchmark Target Status** | **${targetMet ? 'PASSED ✓' : 'FAILED ✕'}** | Pass |\n\n`;

  md += `## Inference Source Breakdown (Local vs Cloud)\n`;
  md += `| Source | Count | Accuracy (95% Wilson) | Median Latency | p95 Latency | Invalid |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- | :--- |\n`;
  md += `| \`on_device\` | ${onDeviceMetrics.count} | ${onDeviceMetrics.accuracyInterval.formatted} (${onDeviceMetrics.correctCount}/${onDeviceMetrics.count}) | ${onDeviceMetrics.medianLatencyMs} ms | ${onDeviceMetrics.p95LatencyMs} ms | ${onDeviceMetrics.invalidCount} |\n`;
  md += `| \`in_cloud\` | ${inCloudMetrics.count} | ${inCloudMetrics.accuracyInterval.formatted} (${inCloudMetrics.correctCount}/${inCloudMetrics.count}) | ${inCloudMetrics.medianLatencyMs} ms | ${inCloudMetrics.p95LatencyMs} ms | ${inCloudMetrics.invalidCount} |\n\n`;

  md += `## Per-Label Performance\n`;
  md += `| Label | Support | Precision | Recall | F1 Score |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- |\n`;
  for (const m of perLabelMetrics) {
    md += `| \`${m.label}\` | ${m.support} | ${(m.precision * 100).toFixed(1)}% | ${(m.recall * 100).toFixed(1)}% | ${(m.f1 * 100).toFixed(1)}% |\n`;
  }
  md += `\n`;

  md += `## 5x5 Confusion Matrix\n`;
  md += `Rows represent Ground Truth; Columns represent Predicted Output:\n\n`;
  md += `| Ground Truth \\ Predicted | \`ok\` | \`spam\` | \`insult\` | \`rule_break\` | \`unsure\` | \`invalid\` |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
  for (const row of confusionMatrix.labels) {
    const r = confusionMatrix.matrix[row];
    md += `| **\`${row}\`** | ${r.ok} | ${r.spam} | ${r.insult} | ${r.rule_break} | ${r.unsure} | ${r.invalid} |\n`;
  }
  md += `\n`;

  md += `## Failure Log (${failures.length} items)\n`;
  if (failures.length === 0) {
    md += `*No failures observed across the test set.*\n`;
  } else {
    md += `| ID | Expected | Predicted | Source | Latency | Category | Text Excerpt |\n`;
    md += `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    for (const f of failures) {
      const excerpt = f.text.length > 50 ? f.text.slice(0, 50) + '...' : f.text;
      const sanitized = excerpt.replace(/\|/g, '\\|').replace(/\n/g, ' ');
      md += `| \`${f.id}\` | \`${f.expected}\` | \`${f.predicted}\` | \`${f.source}\` | ${f.latencyMs}ms | \`${f.category}\` | ${sanitized} |\n`;
    }
  }

  return md;
}

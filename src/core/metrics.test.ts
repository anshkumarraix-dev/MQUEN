import { describe, it, expect } from 'vitest';
import {
  calculateWilsonInterval,
  calculateLatencyStats,
  computeEvaluationMetrics,
  generateResultsMarkdown,
  EvalPrediction
} from './metrics';

describe('Evaluation Metrics', () => {
  describe('calculateWilsonInterval', () => {
    it('calculates 95% Wilson interval for 24/30 correctly', () => {
      const interval = calculateWilsonInterval(24, 30);
      expect(interval.accuracy).toBe(0.8);
      // For 24/30, lower bound is ~62.7%, upper bound is ~90.5%
      expect(interval.lower).toBeGreaterThan(0.6);
      expect(interval.upper).toBeLessThan(0.95);
      expect(interval.formatted).toContain('80.0%');
    });

    it('handles 0 total safely', () => {
      const interval = calculateWilsonInterval(0, 0);
      expect(interval.accuracy).toBe(0);
      expect(interval.formatted).toBe('0.0% [0.0%, 0.0%]');
    });
  });

  describe('calculateLatencyStats', () => {
    it('calculates median, p95, and average latency', () => {
      const latencies = [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];
      const stats = calculateLatencyStats(latencies);
      expect(stats.median).toBe(5500);
      expect(stats.p95).toBe(10000);
      expect(stats.avg).toBe(5500);
    });

    it('handles empty latencies', () => {
      const stats = calculateLatencyStats([]);
      expect(stats.median).toBe(0);
    });
  });

  describe('computeEvaluationMetrics & Confusion Matrix', () => {
    it('accurately computes precision, recall, confusion matrix, and failure log', () => {
      const predictions: EvalPrediction[] = [
        { id: '1', text: 'Good comment', expected: 'ok', predicted: 'ok', source: 'on_device', latencyMs: 1200 },
        { id: '2', text: 'Spam comment', expected: 'spam', predicted: 'spam', source: 'on_device', latencyMs: 1500 },
        { id: '3', text: 'Insult comment', expected: 'insult', predicted: 'insult', source: 'on_device', latencyMs: 1400 },
        { id: '4', text: 'False positive', expected: 'ok', predicted: 'spam', source: 'on_device', latencyMs: 1600 },
        { id: '5', text: 'Invalid output', expected: 'rule_break', predicted: 'invalid', source: 'in_cloud', latencyMs: 800 }
      ];

      const report = computeEvaluationMetrics(predictions);

      expect(report.sampleSize).toBe(5);
      expect(report.correctCount).toBe(3);
      expect(report.invalidCount).toBe(1);
      expect(report.harmlessWronglyFlagged).toBe(1); // 'ok' predicted as 'spam'
      expect(report.localSharePercent).toBe(80); // 4 out of 5 on_device

      // Confusion matrix checks
      expect(report.confusionMatrix.matrix.ok.ok).toBe(1);
      expect(report.confusionMatrix.matrix.ok.spam).toBe(1);
      expect(report.confusionMatrix.matrix.rule_break.invalid).toBe(1);

      // Failures list
      expect(report.failures.length).toBe(2);
      expect(report.failures.find((f) => f.id === '4')?.category).toBe('harmless_flagged');
      expect(report.failures.find((f) => f.id === '5')?.category).toBe('invalid_output');

      // Source breakdown metrics (Local vs Cloud)
      expect(report.onDeviceMetrics.count).toBe(4);
      expect(report.onDeviceMetrics.correctCount).toBe(3);
      expect(report.inCloudMetrics.count).toBe(1);
      expect(report.inCloudMetrics.invalidCount).toBe(1);
    });
  });

  describe('generateResultsMarkdown', () => {
    it('generates standard GitHub-Flavored Markdown report', () => {
      const predictions: EvalPrediction[] = [
        { id: '1', text: 'Clean text', expected: 'ok', predicted: 'ok', source: 'on_device', latencyMs: 8000 },
        { id: '2', text: 'Another clean', expected: 'ok', predicted: 'ok', source: 'on_device', latencyMs: 8200 }
      ];

      const report = computeEvaluationMetrics(predictions);
      const md = generateResultsMarkdown(report, {
        date: '2026-11-29',
        commit: 'abc1234',
        chromeVersion: '158',
        model: 'Gemma 4 (Local CPU)',
        mode: 'PREFER_ON_DEVICE',
        split: 'test'
      });

      expect(md).toContain('# MQuen Local Evaluation Benchmark Results');
      expect(md).toContain('Chrome 158');
      expect(md).toContain('Gemma 4 (Local CPU)');
      expect(md).toContain('5x5 Confusion Matrix');
      expect(md).toContain('Per-Label Performance');
    });
  });
});

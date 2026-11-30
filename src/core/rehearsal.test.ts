import { describe, it, expect } from 'vitest';
import {
  selectCases,
  getVerdictFromLabel,
  computeOutcome,
  summarizeRehearsalResults,
  RehearsalCase
} from './rehearsal';
import { Comment } from './types';

function createDecidedComment(
  id: string,
  text: string,
  status: 'approved' | 'removed',
  opts?: Partial<Comment>
): Comment {
  return {
    id,
    text,
    status,
    attempts: 1,
    rulesVersion: 1,
    createdAt: Date.now(),
    ...opts
  };
}

describe('Rule Rehearsal Core Logic (rehearsal.ts)', () => {
  describe('selectCases', () => {
    it('selects only approved or removed comments, up to 5 each, filling spare slots from the other', () => {
      const comments: Comment[] = [
        ...Array.from({ length: 8 }, (_, i) =>
          createDecidedComment(`app-${i}`, `Approved comment ${i}`, 'approved', { createdAt: 1000 + i })
        ),
        ...Array.from({ length: 3 }, (_, i) =>
          createDecidedComment(`rem-${i}`, `Removed comment ${i}`, 'removed', { createdAt: 2000 + i })
        ),
        createDecidedComment('queued-1', 'Queued text', 'queued' as any)
      ];

      const { cases, skippedNonEligibleCount } = selectCases(comments, 1, 10);
      expect(skippedNonEligibleCount).toBe(0);
      expect(cases.length).toBe(10);

      const approvedSelected = cases.filter((c) => c.decision === 'approved');
      const removedSelected = cases.filter((c) => c.decision === 'removed');

      // 3 removed available -> all 3 selected, remaining 7 filled by approved!
      expect(removedSelected.length).toBe(3);
      expect(approvedSelected.length).toBe(7);
    });

    it('skips comments not eligible for local inference (Devanagari or >1000 chars)', () => {
      const comments: Comment[] = [
        createDecidedComment('hindi-1', 'यह एक अनुचित टिप्पणी है', 'removed'),
        createDecidedComment('long-1', 'x'.repeat(1005), 'approved'),
        createDecidedComment('valid-1', 'Valid short text', 'approved'),
        createDecidedComment('valid-2', 'Valid scam link', 'removed')
      ];

      const { cases, skippedNonEligibleCount } = selectCases(comments, 1, 10);
      expect(skippedNonEligibleCount).toBe(2);
      expect(cases.length).toBe(2);
      expect(cases.map((c) => c.id)).toEqual(['valid-1', 'valid-2']);
    });

    it('sets baseline only when source is on_device and rulesVersion matches current version', () => {
      const comments: Comment[] = [
        createDecidedComment('c1', 'Text 1', 'removed', {
          source: 'on_device',
          rulesVersion: 2,
          modelLabel: 'spam'
        }),
        createDecidedComment('c2', 'Text 2', 'approved', {
          source: 'in_cloud',
          rulesVersion: 2,
          modelLabel: 'ok'
        }),
        createDecidedComment('c3', 'Text 3', 'approved', {
          source: 'on_device',
          rulesVersion: 1, // old version
          modelLabel: 'ok'
        })
      ];

      const { cases } = selectCases(comments, 2, 10);
      const case1 = cases.find((c) => c.id === 'c1');
      const case2 = cases.find((c) => c.id === 'c2');
      const case3 = cases.find((c) => c.id === 'c3');

      expect(case1?.currentVerdict).toBe('flag'); // on_device + v2 matches
      expect(case2?.currentVerdict).toBe('no_baseline'); // in_cloud
      expect(case3?.currentVerdict).toBe('no_baseline'); // old rulesVersion
    });
  });

  describe('getVerdictFromLabel', () => {
    it('maps spam, insult, rule_break to flag', () => {
      expect(getVerdictFromLabel('spam')).toBe('flag');
      expect(getVerdictFromLabel('insult')).toBe('flag');
      expect(getVerdictFromLabel('rule_break')).toBe('flag');
    });

    it('maps ok to pass', () => {
      expect(getVerdictFromLabel('ok')).toBe('pass');
    });

    it('maps unsure and invalid to unclear', () => {
      expect(getVerdictFromLabel('unsure')).toBe('unclear');
      expect(getVerdictFromLabel('invalid')).toBe('unclear');
      expect(getVerdictFromLabel(undefined)).toBe('unclear');
    });
  });

  describe('computeOutcome', () => {
    it('computes correct outcomes based strictly on approve/remove action', () => {
      // Ground truth removed:
      expect(computeOutcome('removed', 'flag')).toBe('caught');
      expect(computeOutcome('removed', 'pass')).toBe('missed');
      expect(computeOutcome('removed', 'unclear')).toBe('unclear');

      // Ground truth approved:
      expect(computeOutcome('approved', 'flag')).toBe('wrongly_flagged');
      expect(computeOutcome('approved', 'pass')).toBe('correctly_passed');
      expect(computeOutcome('approved', 'unclear')).toBe('unclear');
    });
  });

  describe('summarizeRehearsalResults', () => {
    it('tallies summary counts correctly', () => {
      const mockCases: RehearsalCase[] = [
        { id: '1', text: 't1', decision: 'removed', currentVerdict: 'flag', outcome: 'caught' },
        { id: '2', text: 't2', decision: 'removed', currentVerdict: 'pass', outcome: 'missed' },
        { id: '3', text: 't3', decision: 'approved', currentVerdict: 'pass', outcome: 'correctly_passed' },
        { id: '4', text: 't4', decision: 'approved', currentVerdict: 'pass', outcome: 'wrongly_flagged' },
        { id: '5', text: 't5', decision: 'approved', currentVerdict: 'no_baseline', outcome: 'unclear' },
        { id: '6', text: 't6', decision: 'removed', currentVerdict: 'no_baseline', failed: true }
      ];

      const summary = summarizeRehearsalResults(mockCases);
      expect(summary.totalCases).toBe(6);
      expect(summary.totalRemoved).toBe(3);
      expect(summary.totalApproved).toBe(3);
      expect(summary.caughtCount).toBe(1);
      expect(summary.missedCount).toBe(1);
      expect(summary.correctlyPassedCount).toBe(1);
      expect(summary.wronglyFlaggedCount).toBe(1);
      expect(summary.unclearCount).toBe(1);
      expect(summary.failedCount).toBe(1);
    });
  });
});

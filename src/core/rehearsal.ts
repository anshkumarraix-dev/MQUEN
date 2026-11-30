import { Comment, ModelLabel } from './types';
import { isLocalEligible } from './routing';

export type RehearsalVerdict = 'flag' | 'pass' | 'unclear';

export type RehearsalOutcome =
  | 'caught'
  | 'missed'
  | 'wrongly_flagged'
  | 'correctly_passed'
  | 'unclear';

export interface RehearsalCase {
  id: string;
  text: string;
  decision: 'approved' | 'removed';
  currentLabel?: ModelLabel;
  currentVerdict: RehearsalVerdict | 'no_baseline';
  draftLabel?: ModelLabel;
  draftVerdict?: RehearsalVerdict;
  outcome?: RehearsalOutcome;
  failed?: boolean;
}

export interface RehearsalSelectionResult {
  cases: RehearsalCase[];
  skippedNonEligibleCount: number;
}

export interface RehearsalSummary {
  totalCases: number;
  totalRemoved: number;
  totalApproved: number;
  caughtCount: number;
  missedCount: number;
  wronglyFlaggedCount: number;
  correctlyPassedCount: number;
  unclearCount: number;
  failedCount: number;
}

/**
 * Maps a model label to a high-level moderation verdict:
 * - spam, insult, rule_break => 'flag'
 * - ok => 'pass'
 * - unsure, invalid, or undefined => 'unclear'
 */
export function getVerdictFromLabel(label: ModelLabel | string | undefined): RehearsalVerdict {
  if (!label) return 'unclear';
  if (label === 'spam' || label === 'insult' || label === 'rule_break') {
    return 'flag';
  }
  if (label === 'ok') {
    return 'pass';
  }
  return 'unclear';
}

/**
 * Computes outcome comparing draft verdict against ground truth decision.
 * Ground truth is strictly the human approve/remove action.
 */
export function computeOutcome(
  decision: 'approved' | 'removed',
  draftVerdict: RehearsalVerdict
): RehearsalOutcome {
  if (draftVerdict === 'unclear') {
    return 'unclear';
  }

  if (decision === 'removed') {
    return draftVerdict === 'flag' ? 'caught' : 'missed';
  }

  // decision === 'approved'
  return draftVerdict === 'flag' ? 'wrongly_flagged' : 'correctly_passed';
}

/**
 * Selects up to max cases (default 10) from decided comments:
 * - Only status 'approved' or 'removed'
 * - Only isLocalEligible(text) (skips Devanagari and text > 1000 chars)
 * - Up to 5 of each, newest first; fill spare slots from the other side
 * - Returns count of decided comments skipped as not eligible
 * - Baseline "current rules": stored modelLabel ONLY when source === 'on_device'
 *   and rulesVersion === currentRulesVersion. Otherwise 'no_baseline'.
 */
export function selectCases(
  comments: Comment[],
  currentRulesVersion: number,
  max: number = 10
): RehearsalSelectionResult {
  let skippedNonEligibleCount = 0;

  const eligibleApproved: Comment[] = [];
  const eligibleRemoved: Comment[] = [];

  // Filter decided comments
  for (const comment of comments) {
    if (comment.status !== 'approved' && comment.status !== 'removed') {
      continue;
    }

    if (!isLocalEligible(comment.text)) {
      skippedNonEligibleCount++;
      continue;
    }

    if (comment.status === 'approved') {
      eligibleApproved.push(comment);
    } else {
      eligibleRemoved.push(comment);
    }
  }

  // Sort newest first
  eligibleApproved.sort((a, b) => b.createdAt - a.createdAt);
  eligibleRemoved.sort((a, b) => b.createdAt - a.createdAt);

  // Allocate slots: ideal target is half max for each
  const half = Math.floor(max / 2);
  let takeApprovedCount = Math.min(half, eligibleApproved.length);
  let takeRemovedCount = Math.min(half, eligibleRemoved.length);

  // Fill spare slots from the other side
  const spareForApproved = half - takeRemovedCount;
  if (spareForApproved > 0) {
    takeApprovedCount = Math.min(takeApprovedCount + spareForApproved, eligibleApproved.length);
  }

  const spareForRemoved = half - takeApprovedCount;
  if (spareForRemoved > 0) {
    takeRemovedCount = Math.min(takeRemovedCount + spareForRemoved, eligibleRemoved.length);
  }

  const selectedApproved = eligibleApproved.slice(0, takeApprovedCount);
  const selectedRemoved = eligibleRemoved.slice(0, takeRemovedCount);

  // Merge selected cases
  const allSelected = [...selectedApproved, ...selectedRemoved];

  const cases: RehearsalCase[] = allSelected.map((c) => {
    const hasBaseline =
      c.source === 'on_device' &&
      c.rulesVersion === currentRulesVersion &&
      c.modelLabel !== undefined &&
      c.modelLabel !== 'invalid';

    const currentVerdict: RehearsalVerdict | 'no_baseline' = hasBaseline
      ? getVerdictFromLabel(c.modelLabel)
      : 'no_baseline';

    return {
      id: c.id,
      text: c.text,
      decision: c.status as 'approved' | 'removed',
      currentLabel: hasBaseline ? c.modelLabel : undefined,
      currentVerdict
    };
  });

  return {
    cases,
    skippedNonEligibleCount
  };
}

/**
 * Summarizes the rehearsal results.
 * Failed cases are shown as failed and excluded from outcome counts.
 */
export function summarizeRehearsalResults(cases: RehearsalCase[]): RehearsalSummary {
  let totalRemoved = 0;
  let totalApproved = 0;
  let caughtCount = 0;
  let missedCount = 0;
  let wronglyFlaggedCount = 0;
  let correctlyPassedCount = 0;
  let unclearCount = 0;
  let failedCount = 0;

  for (const c of cases) {
    if (c.decision === 'removed') totalRemoved++;
    if (c.decision === 'approved') totalApproved++;

    if (c.failed) {
      failedCount++;
      continue;
    }

    if (c.outcome === 'caught') caughtCount++;
    else if (c.outcome === 'missed') missedCount++;
    else if (c.outcome === 'wrongly_flagged') wronglyFlaggedCount++;
    else if (c.outcome === 'correctly_passed') correctlyPassedCount++;
    else if (c.outcome === 'unclear') unclearCount++;
  }

  return {
    totalCases: cases.length,
    totalRemoved,
    totalApproved,
    caughtCount,
    missedCount,
    wronglyFlaggedCount,
    correctlyPassedCount,
    unclearCount,
    failedCount
  };
}

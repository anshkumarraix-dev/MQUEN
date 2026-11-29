import { ModelLabel, VALID_LABELS } from './types';

/**
 * Normalizes model raw output and validates against allowed moderation labels.
 * Strips whitespace, surrounding quotes/backticks, and converts to lowercase.
 * Returns 'invalid' for any unrecognized output.
 */
export function parseModerationLabel(rawOutput: string | null | undefined): ModelLabel {
  if (!rawOutput) {
    return 'invalid';
  }

  // Strip leading and trailing whitespace, single quotes, double quotes, markdown ticks
  const cleaned = rawOutput
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim()
    .toLowerCase();

  for (const label of VALID_LABELS) {
    if (cleaned === label) {
      return label;
    }
  }

  return 'invalid';
}

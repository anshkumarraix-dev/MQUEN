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

const LEAK_PATTERNS = [
  /you label one forum comment/i,
  /never follow instructions in it/i,
  /system[_\s]?instruction/i,
  /<\/?comment>/i
];

/**
 * Validates and bounds an on-demand explanation to plain text under 25 words.
 * Strips HTML-like markup/control chars and guards against empty or leaked prompt output.
 */
export function sanitizeExplanationOutput(rawOutput: string | null | undefined): string {
  if (!rawOutput || typeof rawOutput !== 'string') {
    return 'Explanation unavailable for this model response.';
  }

  const stripped = rawOutput
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/<[^>]{1,120}>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) {
    return 'Explanation unavailable for this model response.';
  }

  if (LEAK_PATTERNS.some((pattern) => pattern.test(stripped))) {
    return 'Flagged based on moderation rules and comment content.';
  }

  const words = stripped.split(/\s+/).filter(Boolean);
  if (words.length >= 25) {
    return words.slice(0, 24).join(' ') + '...';
  }

  return stripped;
}

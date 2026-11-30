/**
 * Central choke point for masking PII before any cloud-capable payload transmission.
 * Section 9: "Mask emails, phones, @handles at one choke point for every cloud-capable payload
 * including rules and explanations. State masking is incomplete."
 *
 * Section 1.5 specifications:
 * - Treat a candidate as a phone only if it has 10 to 15 digits (separators: space, hyphen, dot, brackets),
 *   or starts with '+' or '00' and has 8 to 15 digits.
 * - Exclude dotted IPv4 addresses, ISO dates, and version numbers.
 */
export function maskCloudPayload(text: string): string {
  if (!text) return text;

  // 1. Email regex
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

  // 2. @handle regex
  const handleRegex = /(?<!\w)@[a-zA-Z0-9_]{1,30}\b/g;

  let masked = text
    .replace(emailRegex, '[EMAIL]')
    .replace(handleRegex, '[@USER]');

  // 3. Exclude IPv4 addresses, ISO timestamps, and versions from phone masking by tokenizing candidates
  // Phone candidate pattern: matches groups of digits with allowed separators (+, 00, parens, hyphens, dots, spaces)
  const phoneCandidateRegex = /(?:(?:\+|00)\s*)?(?:\(?\d+[\)\s\-.]*)+/g;

  masked = masked.replace(phoneCandidateRegex, (match, offset, fullStr) => {
    const trimmed = match.trim();
    if (!trimmed) return match;

    // Check if preceded by a letter (e.g. 'v1.2.3' or 'build20261130')
    const prevChar = offset > 0 ? fullStr[offset - 1] : '';
    if (/[a-zA-Z]/.test(prevChar)) {
      return match;
    }

    // Exclude IPv4 addresses: e.g. 192.168.100.200
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(trimmed)) {
      return match;
    }

    // Exclude if candidate is part of an ISO date / timestamp in fullStr (e.g. 2026-11-30 or 2026-11-30 12:00)
    const contextStart = Math.max(0, offset - 10);
    const contextEnd = Math.min(fullStr.length, offset + match.length + 10);
    const surroundingContext = fullStr.slice(contextStart, contextEnd);
    if (/\b\d{4}-\d{2}-\d{2}(?:[\sT]\d{2}:\d{2}(?::\d{2})?)?\b/.test(surroundingContext)) {
      return match;
    }

    const digits = trimmed.replace(/\D/g, '');
    const hasIntlPrefix = trimmed.startsWith('+') || trimmed.startsWith('00');

    // Rule: starts with + or 00 -> 8 to 15 digits; otherwise -> 10 to 15 digits
    const isPhone = hasIntlPrefix
      ? digits.length >= 8 && digits.length <= 15
      : digits.length >= 10 && digits.length <= 15;

    if (!isPhone) {
      return match;
    }

    // Preserve any trailing whitespace from original match
    const trailingWs = match.slice(match.trimEnd().length);
    return '[PHONE]' + trailingWs;
  });

  return masked;
}

// Backward-compatible alias
export const maskPii = maskCloudPayload;

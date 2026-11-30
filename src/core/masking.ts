/**
 * Central choke point for masking PII before any cloud-capable inference payload transmission.
 * Note: Regex masking is defense-in-depth and cannot guarantee 100% recall on arbitrary free text.
 *
 * Masked categories:
 * - Credentials / bearer tokens / explicit secret=value fields ([TOKEN] / [SECRET] / [CREDENTIAL])
 * - Email addresses ([EMAIL])
 * - @handles ([@USER])
 * - Phone numbers: 10-15 digits (separators: space, tab, hyphen, dot, parens) or + / 00 prefix with 8-15 digits ([PHONE]),
 *   excluding dotted IPv4 addresses, ISO dates/timestamps, UUID segments, and letter-prefixed versions/builds.
 * - Conservative street addresses ([ADDRESS])
 */
export function maskCloudPayload(text: string): string {
  if (!text) return text;

  let masked = text
    // 1. URLs containing embedded userinfo credentials (e.g. https://user:pass@host)
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^/\s@:]+:[^/\s@]+)@/g, '$1[CREDENTIAL]@')
    // 2. Bearer / API tokens and explicit secret fields
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]{12,}=*/gi, 'Bearer [TOKEN]')
    .replace(/\bAIza[0-9A-Za-z\-_]{24,}\b/g, '[TOKEN]')
    .replace(/\b(sk-[A-Za-z0-9\-_]{16,})\b/g, '[TOKEN]')
    .replace(/\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|otp)\s*([:=])\s*\S+/gi, '$1$2 [SECRET]')
    // 3. Email addresses
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]')
    // 4. Social @handles (skip masked URL credential delimiters like [CREDENTIAL]@host)
    .replace(/(?<!\w)(?<!\[CREDENTIAL\])@[a-zA-Z0-9_]{1,30}\b/g, '[@USER]');

  // 5. Phone numbers (linear-time pattern with required separator between groups -> ReDoS-safe, single-line)
  const phoneCandidateRegex = /(?:(?:\+|00)[ \t]*)?(?:\(\d+\)|\d+)(?:[ \t\-.]+(?:\(\d+\)|\d+))*/g;

  masked = masked.replace(phoneCandidateRegex, (match, offset, fullStr) => {
    const trimmed = match.trim();
    if (!trimmed) return match;

    // Exclude letter-prefixed identifiers (e.g. 'v1.2.3' or 'build20261130') and hex/UUID segments
    const prevChar = offset > 0 ? fullStr[offset - 1] : '';
    if (/[a-zA-Z]/.test(prevChar)) {
      return match;
    }
    if (offset >= 2 && /[0-9a-fA-F]{4}-/.test(fullStr.slice(Math.max(0, offset - 5), offset))) {
      return match;
    }

    // Exclude IPv4 addresses: e.g. 192.168.100.200
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(trimmed)) {
      return match;
    }

    // Exclude candidates inside an ISO date / timestamp (e.g. 2026-11-30 or 2026-11-30 12:00)
    const contextStart = Math.max(0, offset - 10);
    const contextEnd = Math.min(fullStr.length, offset + match.length + 10);
    const surroundingContext = fullStr.slice(contextStart, contextEnd);
    if (/\b\d{4}-\d{2}-\d{2}(?:[\sT]\d{2}:\d{2}(?::\d{2})?)?\b/.test(surroundingContext)) {
      return match;
    }

    const digits = trimmed.replace(/\D/g, '');
    const hasIntlPrefix = trimmed.startsWith('+') || trimmed.startsWith('00');

    const isPhone = hasIntlPrefix
      ? digits.length >= 8 && digits.length <= 15
      : digits.length >= 10 && digits.length <= 15;

    if (!isPhone) {
      return match;
    }

    const trailingWs = match.slice(match.trimEnd().length);
    return '[PHONE]' + trailingWs;
  });

  // 6. Conservative street address masking (English & common Indian street/sector formats)
  masked = masked.replace(
    /\b\d{1,5}[A-Za-z]?\s+(?:[A-Z][a-zA-Z0-9.-]*\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Marg|Nagar|Vihar)\b\.?/g,
    '[ADDRESS]'
  );

  return masked;
}

// Backward-compatible alias
export const maskPii = maskCloudPayload;

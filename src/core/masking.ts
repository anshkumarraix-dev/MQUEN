/**
 * Central choke point for masking PII before any cloud-capable payload transmission.
 * Section 9: "Mask emails, phones, @handles at one choke point for every cloud-capable payload
 * including rules and explanations. State masking is incomplete."
 */
export function maskCloudPayload(text: string): string {
  if (!text) return text;

  // Email regex
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

  // Phone regex: matches international numbers (e.g. +91 98765 43210, +1 555-123-4567),
  // grouped 10-digit formats (98765 43210, 123-456-7890, (123) 456-7890),
  // and continuous 10-12 digit phone numbers, avoiding 4-digit years or standalone small numbers.
  const phoneRegex = /(?:(?:\+|00)\d{1,4}[-.\s]*)?(?:\(?\d{2,5}\)?[-.\s]*)?\d{3,5}[-.\s]*\d{3,5}(?:[-.\s]*\d{1,4})?\b/g;

  // @handle regex
  const handleRegex = /@[a-zA-Z0-9_]{1,30}\b/g;

  return text
    .replace(emailRegex, '[EMAIL]')
    .replace(phoneRegex, '[PHONE]')
    .replace(handleRegex, '[@USER]');
}

// Backward-compatible alias
export const maskPii = maskCloudPayload;

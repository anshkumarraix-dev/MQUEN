/**
 * Central choke point for masking PII before any cloud-capable payload transmission.
 * Section 9: "Mask emails, phones, @handles at one choke point for every cloud-capable payload
 * including rules and explanations. State masking is incomplete."
 */
export function maskCloudPayload(text: string): string {
  if (!text) return text;

  // Email regex
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

  // Phone regex: matches US and international numeric phone formats
  const phoneRegex = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b/g;

  // @handle regex
  const handleRegex = /@[a-zA-Z0-9_]{1,30}\b/g;

  return text
    .replace(emailRegex, '[EMAIL]')
    .replace(phoneRegex, '[PHONE]')
    .replace(handleRegex, '[@USER]');
}

// Backward-compatible alias
export const maskPii = maskCloudPayload;

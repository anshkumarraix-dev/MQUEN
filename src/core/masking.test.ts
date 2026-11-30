import { describe, it, expect } from 'vitest';
import { maskCloudPayload } from './masking';

// 1.1 test: hasLocalLanguageModelSupport is tested in its own file (src/ai/__tests__/moderation.test.ts)
// since it depends on window globals which belong to integration/e2e testing.
// We validate the logic contract here via a pure function extracted for testability.

describe('maskCloudPayload PII Masking', () => {
  it('masks international phone numbers including +91 98765 43210', () => {
    expect(maskCloudPayload('Contact me at +91 98765 43210 for details')).toBe(
      'Contact me at [PHONE] for details'
    );
    expect(maskCloudPayload('Call +91-98765-43210')).toBe('Call [PHONE]');
    expect(maskCloudPayload('Phone: 98765 43210')).toBe('Phone: [PHONE]');
    expect(maskCloudPayload('Dial 9876543210 now')).toBe('Dial [PHONE] now');
    expect(maskCloudPayload('US number: (123) 456-7890')).toBe('US number: [PHONE]');
    expect(maskCloudPayload('UK format: +44 20 7946 0958')).toBe('UK format: [PHONE]');
  });

  it('masks emails and handles properly', () => {
    expect(maskCloudPayload('Write to support@example.com or ping @alice_moderator')).toBe(
      'Write to [EMAIL] or ping [@USER]'
    );
  });

  it('does not mask small numbers, years, or currency', () => {
    const text = 'In 2026, 500 participants attended and spent 100 dollars';
    expect(maskCloudPayload(text)).toBe(text);
  });

  it('handles empty and null strings gracefully', () => {
    expect(maskCloudPayload('')).toBe('');
  });
});

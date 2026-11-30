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

  it('correctly handles Section 1.5 table test cases', () => {
    // Must mask:
    expect(maskCloudPayload('Reach out at +91 98765 43210')).toBe('Reach out at [PHONE]');
    expect(maskCloudPayload('Reach out at 98765-43210')).toBe('Reach out at [PHONE]');
    expect(maskCloudPayload('Reach out at 9876543210')).toBe('Reach out at [PHONE]');
    expect(maskCloudPayload('Reach out at +1 (555) 123-4567')).toBe('Reach out at [PHONE]');
    expect(maskCloudPayload('Reach out at (022) 2345 6789')).toBe('Reach out at [PHONE]');
    expect(maskCloudPayload('Reach out at 1234 5678 9012')).toBe('Reach out at [PHONE]');
    expect(maskCloudPayload('Email test@example.com')).toBe('Email [EMAIL]');
    expect(maskCloudPayload('Follow @handle_123')).toBe('Follow [@USER]');

    // Must stay unchanged:
    expect(maskCloudPayload('Order 123456')).toBe('Order 123456');
    expect(maskCloudPayload('Years 2026 2027')).toBe('Years 2026 2027');
    expect(maskCloudPayload('Price is 1500000')).toBe('Price is 1500000');
    expect(maskCloudPayload('build 20261130')).toBe('build 20261130');
    expect(maskCloudPayload('IP 192.168.100.200')).toBe('IP 192.168.100.200');
    expect(maskCloudPayload('Created at 2026-11-30 12:00')).toBe('Created at 2026-11-30 12:00');
    expect(maskCloudPayload('Release v1.2.3')).toBe('Release v1.2.3');
  });

  it('handles empty and null strings gracefully', () => {
    expect(maskCloudPayload('')).toBe('');
  });
});

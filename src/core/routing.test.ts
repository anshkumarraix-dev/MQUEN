import { describe, it, expect } from 'vitest';
import { determineRoutingAction, isLocalEligible, isCloudAllowed } from './routing';
import { parseModerationLabel } from './parser';
import { maskPii } from './masking';

describe('isCloudAllowed', () => {
  it('allows cloud only when online and consented', () => {
    expect(isCloudAllowed(true, true)).toBe(true);
    expect(isCloudAllowed(true, false)).toBe(false);
    expect(isCloudAllowed(false, true)).toBe(false);
    expect(isCloudAllowed(false, false)).toBe(false);
  });
});

describe('isLocalEligible', () => {
  it('accepts short Latin text', () => {
    expect(isLocalEligible('Hello world, this is a clean comment.')).toBe(true);
  });

  it('rejects text containing Devanagari script', () => {
    expect(isLocalEligible('Hello नमस्ते')).toBe(false);
    expect(isLocalEligible('यह एक टिप्पणी है')).toBe(false);
  });

  it('rejects text exceeding 1000 characters', () => {
    const longText = 'a'.repeat(1001);
    expect(isLocalEligible(longText)).toBe(false);
  });

  it('accepts text with exactly 1000 characters', () => {
    const maxText = 'a'.repeat(1000);
    expect(isLocalEligible(maxText)).toBe(true);
  });
});

describe('determineRoutingAction (All 5 rows)', () => {
  // Row 1: !eligible & allowed -> only_cloud
  it('Row 1: returns only_cloud when not local-eligible and cloud-allowed', () => {
    const action = determineRoutingAction({
      text: 'नमस्ते दोस्त', // Devanagari
      isOnline: true,
      hasConsented: true
    });
    expect(action).toBe('only_cloud');
  });

  // Row 2: !eligible & !allowed -> wait if offline and consented, else manual
  it('Row 2a: returns wait if offline and consented', () => {
    const action = determineRoutingAction({
      text: 'नमस्ते दोस्त',
      isOnline: false,
      hasConsented: true
    });
    expect(action).toBe('wait');
  });

  it('Row 2b: returns manual if not consented (online or offline)', () => {
    expect(
      determineRoutingAction({
        text: 'नमस्ते दोस्त',
        isOnline: true,
        hasConsented: false
      })
    ).toBe('manual');

    expect(
      determineRoutingAction({
        text: 'नमस्ते दोस्त',
        isOnline: false,
        hasConsented: false
      })
    ).toBe('manual');
  });

  // Row 3: eligible & allowed -> prefer_device
  it('Row 3: returns prefer_device when local-eligible and cloud-allowed', () => {
    const action = determineRoutingAction({
      text: 'Regular comment under 1000 chars',
      isOnline: true,
      hasConsented: true
    });
    expect(action).toBe('prefer_device');
  });

  // Row 4: eligible & !allowed -> only_device
  it('Row 4: returns only_device when local-eligible and not cloud-allowed', () => {
    const action = determineRoutingAction({
      text: 'Regular comment under 1000 chars',
      isOnline: true,
      hasConsented: false
    });
    expect(action).toBe('only_device');
  });

  // Row 5: invalid/unsure: one only_cloud retry only if source on_device and allowed; else manual
  describe('Row 5: retry logic on invalid or unsure output', () => {
    it('retries only_cloud if previous result was on_device, label was unsure, and cloud allowed', () => {
      const action = determineRoutingAction({
        text: 'Ambiguous text',
        isOnline: true,
        hasConsented: true,
        previousAttempt: {
          source: 'on_device',
          label: 'unsure'
        }
      });
      expect(action).toBe('only_cloud');
    });

    it('retries only_cloud if previous result was on_device, label was invalid, and cloud allowed', () => {
      const action = determineRoutingAction({
        text: 'Malformed text',
        isOnline: true,
        hasConsented: true,
        previousAttempt: {
          source: 'on_device',
          label: 'invalid'
        }
      });
      expect(action).toBe('only_cloud');
    });

    it('routes to manual if previous result was already in_cloud and unsure', () => {
      const action = determineRoutingAction({
        text: 'Ambiguous text',
        isOnline: true,
        hasConsented: true,
        previousAttempt: {
          source: 'in_cloud',
          label: 'unsure'
        }
      });
      expect(action).toBe('manual');
    });

    it('routes to manual if previous was on_device unsure but cloud is not consented', () => {
      const action = determineRoutingAction({
        text: 'Ambiguous text',
        isOnline: true,
        hasConsented: false,
        previousAttempt: {
          source: 'on_device',
          label: 'unsure'
        }
      });
      expect(action).toBe('manual');
    });
  });
});

describe('parseModerationLabel', () => {
  it('parses valid labels and normalizes whitespace and case', () => {
    expect(parseModerationLabel(' ok ')).toBe('ok');
    expect(parseModerationLabel('SPAM')).toBe('spam');
    expect(parseModerationLabel('Insult')).toBe('insult');
    expect(parseModerationLabel('rule_break')).toBe('rule_break');
    expect(parseModerationLabel('unsure')).toBe('unsure');
  });

  it('strips surrounding quotes and backticks', () => {
    expect(parseModerationLabel('"spam"')).toBe('spam');
    expect(parseModerationLabel("'ok'")).toBe('ok');
    expect(parseModerationLabel('`insult`')).toBe('insult');
  });

  it('returns invalid for unknown or extra text', () => {
    expect(parseModerationLabel('This looks like spam')).toBe('invalid');
    expect(parseModerationLabel('ok.')).toBe('invalid');
    expect(parseModerationLabel('')).toBe('invalid');
    expect(parseModerationLabel(null)).toBe('invalid');
  });
});

describe('maskPii', () => {
  it('masks email addresses', () => {
    const input = 'Contact me at test.user@example.com for details.';
    expect(maskPii(input)).toBe('Contact me at [EMAIL] for details.');
  });

  it('masks phone numbers', () => {
    const input = 'Call 555-123-4567 or (555) 019-2834 now.';
    expect(maskPii(input)).toBe('Call [PHONE] or [PHONE] now.');
  });

  it('masks @user handles', () => {
    const input = 'Shoutout to @moderator_99 and @admin!';
    expect(maskPii(input)).toBe('Shoutout to [@USER] and [@USER]!');
  });
});

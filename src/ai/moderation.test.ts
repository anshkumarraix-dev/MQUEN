import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validateFirebaseConfigValues } from './config';
import { validateAppCheckEnv } from './appCheck';

const generateContentMock = vi.fn();

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
  getApps: vi.fn(() => [{ name: '[DEFAULT]' }]),
  getApp: vi.fn(() => ({ name: '[DEFAULT]' }))
}));

vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(() => ({ app: { name: '[DEFAULT]' } })),
  ReCaptchaEnterpriseProvider: vi.fn()
}));

vi.mock('firebase/ai', () => ({
  getAI: vi.fn(() => ({})),
  getGenerativeModel: vi.fn(() => ({
    generateContent: generateContentMock
  })),
  GoogleAIBackend: vi.fn(),
  InferenceMode: {
    ONLY_IN_CLOUD: 'only_in_cloud',
    ONLY_ON_DEVICE: 'only_on_device',
    PREFER_ON_DEVICE: 'prefer_on_device'
  },
  InferenceSource: {
    ON_DEVICE: 'on_device',
    IN_CLOUD: 'in_cloud'
  },
  Schema: {
    enumString: vi.fn((arg) => arg)
  }
}));

import { classifyComment, explainComment } from './moderation';

describe('AI Moderation Adapter, App Check & Firebase Validation', () => {
  beforeEach(() => {
    generateContentMock.mockReset();
    delete (globalThis as { window?: unknown }).window;
  });

  it('validateFirebaseConfigValues rejects blank and placeholder keys without echoing values', () => {
    const empty = validateFirebaseConfigValues({});
    expect(empty.valid).toBe(false);
    expect(empty.missingKeys).toEqual([
      'VITE_FIREBASE_API_KEY',
      'VITE_FIREBASE_PROJECT_ID',
      'VITE_FIREBASE_APP_ID'
    ]);

    const placeholders = validateFirebaseConfigValues({
      VITE_FIREBASE_API_KEY: 'your_api_key_here',
      VITE_FIREBASE_PROJECT_ID: 'your_project_id',
      VITE_FIREBASE_APP_ID: 'placeholder'
    });
    expect(placeholders.valid).toBe(false);
    expect(placeholders.missingKeys).toHaveLength(3);

    const valid = validateFirebaseConfigValues({
      VITE_FIREBASE_API_KEY: 'AIzaSyFakeSyntheticKey1234567890',
      VITE_FIREBASE_PROJECT_ID: 'mquen-prod-123',
      VITE_FIREBASE_APP_ID: '1:123456789:web:abcdef123456'
    });
    expect(valid.valid).toBe(true);
    expect(valid.config?.projectId).toBe('mquen-prod-123');
  });

  it('validateAppCheckEnv requires site key in prod, forbids fake tokens, and restricts debug token to DEV', () => {
    const prodMissing = validateAppCheckEnv({}, false);
    expect(prodMissing.valid).toBe(false);
    expect(prodMissing.errorMessage).toContain('app_check_failed');

    const prodValid = validateAppCheckEnv(
      { VITE_RECAPTCHA_SITE_KEY: '6LeSiteKeyValidExample12345' },
      false
    );
    expect(prodValid.valid).toBe(true);
    expect(prodValid.debugToken).toBeUndefined();

    const devMissing = validateAppCheckEnv({}, true);
    expect(devMissing.valid).toBe(false);
    expect(devMissing.errorMessage).toContain('app_check_failed');
  });

  it('blocks cloud calls immediately when consent is false', async () => {
    await expect(classifyComment('Hello', 'only_cloud', [], false)).rejects.toThrow(/device_unavailable/);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('propagates AbortSignal to Firebase AI generateContent and discards response if consent is revoked mid-flight', async () => {
    let liveConsent = true;
    const controller = new AbortController();

    generateContentMock.mockImplementation(async (_prompt: string, opts?: { signal?: AbortSignal }) => {
      expect(opts?.signal).toBe(controller.signal);
      // Consent revoked while network call is resolving
      liveConsent = false;
      return {
        response: {
          inferenceSource: 'in_cloud',
          text: () => 'spam'
        }
      };
    });

    await expect(
      classifyComment('Contact me at alice@example.com', 'only_cloud', ['No spam'], true, {
        signal: controller.signal,
        isConsented: () => liveConsent
      })
    ).rejects.toThrow(/consent_revoked/);
  });

  it('masks PII before calling generateContent and handles malformed enum output as invalid', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: {
        inferenceSource: 'in_cloud',
        text: () => 'unexpected_injection_text'
      }
    });

    const result = await classifyComment('Email foo@bar.com and +91 98765 43210', 'only_cloud', [], true);
    expect(result.label).toBe('invalid');
    const sentPrompt = generateContentMock.mock.calls[0][0] as string;
    expect(sentPrompt).not.toContain('foo@bar.com');
    expect(sentPrompt).not.toContain('98765 43210');
    expect(sentPrompt).toContain('[EMAIL]');
    expect(sentPrompt).toContain('[PHONE]');
    // Cloud path separates systemInstruction cleanly and does not duplicate system rules in user message
    expect(sentPrompt).not.toContain('Rules:');
  });

  it('discards cloud explanations if consent is revoked mid-request', async () => {
    let liveConsent = true;
    generateContentMock.mockImplementation(async () => {
      liveConsent = false;
      return {
        response: {
          inferenceSource: 'in_cloud',
          text: () => 'Violates promotional link guideline.'
        }
      };
    });

    await expect(
      explainComment('Check http://spam.fake', 'spam', [], 'only_cloud', true, {
        isConsented: () => liveConsent
      })
    ).rejects.toThrow(/consent_revoked/);
  });
});

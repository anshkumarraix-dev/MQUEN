
import { describe, it, expect, afterEach, vi } from 'vitest';
import { InferenceMode } from 'firebase/ai';

import {
  routeToInferenceMode,
  hasLocalLanguageModelSupport
} from './moderation';
import { validateAppCheckEnv } from './appCheck';

describe('Moderation module', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('routeToInferenceMode()', () => {
    it('should route only_cloud to cloud inference', () => {
      expect(routeToInferenceMode('only_cloud')).toBe(
        InferenceMode.ONLY_IN_CLOUD
      );
    });

    it('should route only_device to on-device inference', () => {
      expect(routeToInferenceMode('only_device')).toBe(
        InferenceMode.ONLY_ON_DEVICE
      );
    });

    it('should route prefer_device to preferred on-device inference', () => {
      expect(routeToInferenceMode('prefer_device')).toBe(
        InferenceMode.PREFER_ON_DEVICE
      );
    });
  });

  describe('hasLocalLanguageModelSupport()', () => {
    it('should return false when LanguageModel is unavailable', () => {
      vi.stubGlobal('window', {});

      expect(hasLocalLanguageModelSupport()).toBe(false);
    });

    it('should return true when LanguageModel is available', () => {
      vi.stubGlobal('window', {
        LanguageModel: {}
      });

      expect(hasLocalLanguageModelSupport()).toBe(true);
    });

    it('should return false when running outside a browser', () => {
      vi.stubGlobal('window', undefined);

      expect(hasLocalLanguageModelSupport()).toBe(false);
    });
  });

  describe('validateAppCheckEnv()', () => {
    it('excludes debug token in production mode even when provided', () => {
      const result = validateAppCheckEnv(
        {
          VITE_RECAPTCHA_SITE_KEY: '6LeTestSiteKey123456',
          VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: 'test-dev-token-only'
        },
        false
      );

      expect(result.valid).toBe(true);
      expect(result.siteKey).toBe('6LeTestSiteKey123456');
      expect(result.debugToken).toBeUndefined();
    });

    it('rejects missing site key in production', () => {
      const result = validateAppCheckEnv({}, false);

      expect(result.valid).toBe(false);
      expect(result.errorMessage).toContain('VITE_RECAPTCHA_SITE_KEY');
    });

    it('reads debug token only in development mode', () => {
      const result = validateAppCheckEnv(
        {
          VITE_RECAPTCHA_SITE_KEY: '6LeTestSiteKey123456',
          VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: 'true'
        },
        true
      );

      expect(result.valid).toBe(true);
      expect(result.debugToken).toBe(true);
    });
  });
});

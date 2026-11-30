
import { describe, it, expect, afterEach, vi } from 'vitest';
import { InferenceMode } from 'firebase/ai';

import {
  routeToInferenceMode,
  hasLocalLanguageModelSupport
} from './moderation';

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
});

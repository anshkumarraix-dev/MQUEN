import { describe, it, expect } from 'vitest';
import { APP_ERRORS, mapErrorToAppError } from './errors';

describe('Error Mapping & Next-Steps', () => {
  it('defines all 11 error codes with message and nextStep', () => {
    const requiredCodes = [
      'config_missing',
      'app_check_failed',
      'device_unavailable',
      'model_downloading',
      'unsupported_language',
      'context_overflow',
      'quota',
      'offline',
      'timeout',
      'invalid_output',
      'unknown'
    ];

    for (const code of requiredCodes) {
      const err = APP_ERRORS[code as keyof typeof APP_ERRORS];
      expect(err).toBeDefined();
      expect(err.code).toBe(code);
      expect(err.message.length).toBeGreaterThan(5);
      expect(err.nextStep.length).toBeGreaterThan(5);
    }
  });

  it('maps quota and rate limit errors', () => {
    const mapped = mapErrorToAppError(new Error('HTTP 429: RESOURCE_EXHAUSTED'));
    expect(mapped.code).toBe('quota');
  });

  it('maps device availability errors', () => {
    const mapped = mapErrorToAppError(new Error('Local LanguageModel API not available in this environment.'));
    expect(mapped.code).toBe('device_unavailable');
  });

  it('maps timeout errors', () => {
    const mapped = mapErrorToAppError(new Error('Inference timeout exceeded 60s.'));
    expect(mapped.code).toBe('timeout');
  });
});

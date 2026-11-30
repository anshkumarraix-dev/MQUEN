import { describe, it, expect } from 'vitest';
import { APP_ERRORS, mapErrorToAppError } from './errors';

describe('Error Mapping & Next-Steps', () => {
  it('defines all 13 error codes with message and nextStep (1.7)', () => {
    const requiredCodes = [
      'config_missing',
      'app_check_failed',
      'cloud_config',
      'cloud_unavailable',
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

  it('maps cloud config errors (API not enabled, key restriction, 403 without App Check) (1.7)', () => {
    const err1 = mapErrorToAppError(new Error('API_KEY_SERVICE_BLOCKED: api_not_enabled'));
    expect(err1.code).toBe('cloud_config');

    const err2 = mapErrorToAppError(new Error('HTTP 403: Requests from this Android client application are blocked by API key restrictions'));
    expect(err2.code).toBe('cloud_config');
  });

  it('maps cloud temporarily unavailable errors (HTTP 503) (1.7)', () => {
    const err = mapErrorToAppError(new Error('HTTP 503: Service Unavailable from cloud'));
    expect(err.code).toBe('cloud_unavailable');
  });

  it('distinguishes App Check 403 from API key 403 (1.7)', () => {
    const appCheckErr = mapErrorToAppError(new Error('HTTP 403: App Check token invalid or rejected by attestation'));
    expect(appCheckErr.code).toBe('app_check_failed');

    // "app check" with a space (no underscore) must also map to app_check_failed, not cloud_config
    const appCheckSpaceErr = mapErrorToAppError(new Error('Firebase App Check token is invalid'));
    expect(appCheckSpaceErr.code).toBe('app_check_failed');
  });

  it('maps missing Firebase configuration messages cleanly to config_missing', () => {
    const err = mapErrorToAppError(
      new Error('Firebase configuration is missing in .env.local: VITE_FIREBASE_API_KEY')
    );
    expect(err.code).toBe('config_missing');
  });
});

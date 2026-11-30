/**
 * Central Error Codes and User-Facing Actionable Mappings.
 * Section 6: "Errors: config_missing, app_check_failed, device_unavailable,
 * model_downloading, unsupported_language, context_overflow, quota, offline,
 * timeout, invalid_output, unknown. Plain message and next step each. Never log comment text."
 */

export type AppErrorCode =
  | 'config_missing'
  | 'app_check_failed'
  | 'cloud_config'
  | 'cloud_unavailable'
  | 'device_unavailable'
  | 'model_downloading'
  | 'unsupported_language'
  | 'context_overflow'
  | 'quota'
  | 'offline'
  | 'timeout'
  | 'invalid_output'
  | 'unknown';

export interface AppErrorDetails {
  code: AppErrorCode;
  message: string;
  nextStep: string;
}

export const APP_ERRORS: Record<AppErrorCode, AppErrorDetails> = {
  config_missing: {
    code: 'config_missing',
    message: 'Firebase configuration is missing or incomplete.',
    nextStep: 'Check .env.local and configure your VITE_FIREBASE_* credentials.'
  },
  app_check_failed: {
    code: 'app_check_failed',
    message: 'Firebase App Check attestation failed.',
    nextStep: 'Verify domain registration or debug token in the Firebase Console under App Check.'
  },
  cloud_config: {
    code: 'cloud_config',
    message: 'Firebase Vertex AI API is not enabled or API key restrictions block inference.',
    nextStep: 'Enable Vertex AI in Firebase Console (firebasevertexai.googleapis.com) and review Google Cloud API key restrictions.'
  },
  cloud_unavailable: {
    code: 'cloud_unavailable',
    message: 'Google Cloud Gemini service is temporarily unavailable (HTTP 503).',
    nextStep: 'Wait a moment and retry, or use on-device local moderation.'
  },
  device_unavailable: {
    code: 'device_unavailable',
    message: 'On-device AI model is not supported or not available in this browser.',
    nextStep: 'Use Chrome 158+ with chrome://flags/#gemma4-for-built-in-ai enabled, or grant Cloud Consent.'
  },
  model_downloading: {
    code: 'model_downloading',
    message: 'On-device Gemma model is currently downloading.',
    nextStep: 'Wait for model download in chrome://components or click Init Local Gemma.'
  },
  unsupported_language: {
    code: 'unsupported_language',
    message: 'Comment contains a language or script not supported on-device (e.g. Devanagari).',
    nextStep: 'Enable Cloud Consent to evaluate via Gemini, or review manually.'
  },
  context_overflow: {
    code: 'context_overflow',
    message: 'Comment exceeds maximum local context limit (1,000 characters).',
    nextStep: 'Enable Cloud Consent for long text or review manually.'
  },
  quota: {
    code: 'quota',
    message: 'Cloud API quota or rate limit exceeded.',
    nextStep: 'Revoke cloud consent to rely on local Gemma, or wait for quota reset.'
  },
  offline: {
    code: 'offline',
    message: 'Network connection is offline and cloud inference is required.',
    nextStep: 'Reconnect to the internet. Queue will automatically resume when online.'
  },
  timeout: {
    code: 'timeout',
    message: 'Inference operation exceeded the 60-second execution timeout.',
    nextStep: 'Retry the comment or review it manually.'
  },
  invalid_output: {
    code: 'invalid_output',
    message: 'Model output could not be parsed into a valid moderation label.',
    nextStep: 'Relabel manually or click Check in Cloud to retry.'
  },
  unknown: {
    code: 'unknown',
    message: 'An unexpected inference failure occurred.',
    nextStep: 'Review the comment manually or retry failed items.'
  }
};

/**
 * Maps an arbitrary runtime error or exception to a typed AppErrorDetails.
 * NEVER logs or exposes untrusted comment text.
 */
export function mapErrorToAppError(error: unknown): AppErrorDetails {
  if (!error) {
    return APP_ERRORS.unknown;
  }

  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();

  if (
    msg.includes('config_missing') ||
    msg.includes('firebase configuration is missing') ||
    msg.includes('firebase_config_missing') ||
    msg.includes('missing api key') ||
    msg.includes('missing project id') ||
    msg.includes('invalid firebase configuration')
  ) {
    return APP_ERRORS.config_missing;
  }
  if (msg.includes('app_check') || msg.includes('appcheck') || msg.includes('app check') || msg.includes('attestation')) {
    return APP_ERRORS.app_check_failed;
  }
  if (
    msg.includes('api_not_enabled') ||
    msg.includes('api not enabled') ||
    msg.includes('key restriction') ||
    msg.includes('permission_denied') ||
    msg.includes('permission denied') ||
    msg.includes('cloud_config') ||
    msg.includes('403')
  ) {
    return APP_ERRORS.cloud_config;
  }
  if (
    msg.includes('503') ||
    msg.includes('service unavailable') ||
    msg.includes('cloud_unavailable') ||
    (msg.includes('unavailable') && (msg.includes('cloud') || msg.includes('gemini')))
  ) {
    return APP_ERRORS.cloud_unavailable;
  }
  if (
    msg.includes('device_unavailable') ||
    msg.includes('languagemodel') ||
    msg.includes('not available in this browser') ||
    msg.includes('only_on_device') ||
    msg.includes('prompt api') ||
    msg.includes('unavailable')
  ) {
    return APP_ERRORS.device_unavailable;
  }
  if (msg.includes('download') || msg.includes('downloading')) {
    return APP_ERRORS.model_downloading;
  }
  if (msg.includes('language') || msg.includes('devanagari') || msg.includes('hindi')) {
    return APP_ERRORS.unsupported_language;
  }
  if (msg.includes('context') || msg.includes('length') || msg.includes('too long') || msg.includes('overflow')) {
    return APP_ERRORS.context_overflow;
  }
  if (msg.includes('quota') || msg.includes('429') || msg.includes('resource_exhausted')) {
    return APP_ERRORS.quota;
  }
  if (msg.includes('offline') || msg.includes('network') || msg.includes('fetch failed')) {
    return APP_ERRORS.offline;
  }
  if (msg.includes('timeout')) {
    return APP_ERRORS.timeout;
  }
  if (msg.includes('invalid_output') || msg.includes('invalid label')) {
    return APP_ERRORS.invalid_output;
  }

  return APP_ERRORS.unknown;
}

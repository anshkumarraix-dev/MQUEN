
import { FirebaseApp } from 'firebase/app';

import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  AppCheck
} from 'firebase/app-check';

import { isPlaceholderEnvValue } from './config';

// Maintain one App Check instance per Firebase app.
const appCheckInstances = new WeakMap<FirebaseApp, AppCheck>();

export interface AppCheckEnvValidation {
  valid: boolean;
  siteKey?: string;
  debugToken?: string | boolean;
  errorMessage?: string;
}

/**
 * Pure validation helper for Firebase App Check environment settings.
 * Never returns or fabricates dummy/placeholder tokens.
 */
export function validateAppCheckEnv(
  env: {
    VITE_RECAPTCHA_SITE_KEY?: string;
    VITE_FIREBASE_APPCHECK_DEBUG_TOKEN?: string;
  },
  isDev: boolean
): AppCheckEnvValidation {
  const siteKey = env.VITE_RECAPTCHA_SITE_KEY?.trim() ?? '';

  const hasValidSiteKey =
    Boolean(siteKey) && !isPlaceholderEnvValue(siteKey);

  // Production requires a valid reCAPTCHA Enterprise site key.
  if (!isDev) {
    if (!hasValidSiteKey) {
      return {
        valid: false,
        errorMessage:
          'app_check_failed: Missing valid VITE_RECAPTCHA_SITE_KEY in production. App Check cannot be initialized.'
      };
    }

    return {
      valid: true,
      siteKey
    };
  }

  // Read debug token configuration only in development.
  const rawDebug =
    env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN?.trim() ?? '';

  if (rawDebug && !isPlaceholderEnvValue(rawDebug)) {
    if (!hasValidSiteKey) {
      return {
        valid: false,
        errorMessage:
          'app_check_failed: VITE_RECAPTCHA_SITE_KEY is required alongside VITE_FIREBASE_APPCHECK_DEBUG_TOKEN.'
      };
    }

    const debugToken: string | boolean =
      rawDebug.toLowerCase() === 'true' ? true : rawDebug;

    return {
      valid: true,
      siteKey,
      debugToken
    };
  }

  if (!hasValidSiteKey) {
    return {
      valid: false,
      errorMessage:
        'app_check_failed: Missing VITE_RECAPTCHA_SITE_KEY for Firebase App Check initialization.'
    };
  }

  return {
    valid: true,
    siteKey
  };
}

/**
 * Initializes Firebase App Check for the supplied Firebase app.
 *
 * Uses a WeakMap to prevent repeated initialization through this module
 * and to keep instances associated with their respective Firebase apps.
 */
export function initAppCheck(app: FirebaseApp): AppCheck {
  // Return the existing instance if this app was already initialized here.
  const existingInstance = appCheckInstances.get(app);

  if (existingInstance) {
    return existingInstance;
  }

  if (import.meta.env.DEV) {
    const validation = validateAppCheckEnv(
      {
        VITE_RECAPTCHA_SITE_KEY:
          import.meta.env.VITE_RECAPTCHA_SITE_KEY,
        VITE_FIREBASE_APPCHECK_DEBUG_TOKEN:
          import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN
      },
      true
    );

    if (!validation.valid || !validation.siteKey) {
      throw new Error(
        validation.errorMessage ||
        'app_check_failed: App Check configuration is invalid.'
      );
    }

    // Configure the official Firebase App Check debug token mechanism
    // only in development builds.
    if (validation.debugToken !== undefined) {
      (
        self as {
          FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean;
        }
      ).FIREBASE_APPCHECK_DEBUG_TOKEN = validation.debugToken;
    }

    const instance = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(validation.siteKey),
      isTokenAutoRefreshEnabled: true
    });

    appCheckInstances.set(app, instance);
    return instance;
  }

  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY?.trim() ?? '';
  if (!siteKey || isPlaceholderEnvValue(siteKey)) {
    throw new Error(
      'app_check_failed: Missing valid VITE_RECAPTCHA_SITE_KEY in production. App Check cannot be initialized.'
    );
  }

  // Initialize App Check using reCAPTCHA Enterprise.
  const instance = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true
  });

  // Cache the instance for this Firebase app.
  appCheckInstances.set(app, instance);

  return instance;
}

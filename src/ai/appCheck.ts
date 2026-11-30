import { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, AppCheck } from 'firebase/app-check';
import { isPlaceholderEnvValue } from './config';

let appCheckInstance: AppCheck | null = null;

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
  env: { VITE_RECAPTCHA_SITE_KEY?: string; VITE_FIREBASE_APPCHECK_DEBUG_TOKEN?: string },
  isDev: boolean
): AppCheckEnvValidation {
  const siteKey = env.VITE_RECAPTCHA_SITE_KEY?.trim() ?? '';
  const hasValidSiteKey = Boolean(siteKey) && !isPlaceholderEnvValue(siteKey);

  if (!isDev) {
    if (!hasValidSiteKey) {
      return {
        valid: false,
        errorMessage:
          'app_check_failed: Missing valid VITE_RECAPTCHA_SITE_KEY in production. App Check cannot be initialized.'
      };
    }
    return { valid: true, siteKey };
  }

  const rawDebug = env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN?.trim() ?? '';
  if (rawDebug && !isPlaceholderEnvValue(rawDebug)) {
    if (!hasValidSiteKey) {
      return {
        valid: false,
        errorMessage:
          'app_check_failed: VITE_RECAPTCHA_SITE_KEY is required alongside VITE_FIREBASE_APPCHECK_DEBUG_TOKEN.'
      };
    }
    const debugToken: string | boolean = rawDebug.toLowerCase() === 'true' ? true : rawDebug;
    return { valid: true, siteKey, debugToken };
  }

  if (!hasValidSiteKey) {
    return {
      valid: false,
      errorMessage:
        'app_check_failed: Missing VITE_RECAPTCHA_SITE_KEY for Firebase App Check initialization.'
    };
  }

  return { valid: true, siteKey };
}

export function initAppCheck(app: FirebaseApp): AppCheck {
  if (appCheckInstance) {
    return appCheckInstance;
  }

  const isDev = Boolean(import.meta.env.DEV);
  const validation = validateAppCheckEnv(
    {
      VITE_RECAPTCHA_SITE_KEY: import.meta.env.VITE_RECAPTCHA_SITE_KEY,
      // Only read debug token configuration during development builds
      VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: isDev
        ? import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN
        : undefined
    },
    isDev
  );

  if (!validation.valid || !validation.siteKey) {
    throw new Error(validation.errorMessage || 'app_check_failed: App Check configuration is invalid.');
  }

  if (isDev && validation.debugToken !== undefined) {
    // Official Firebase App Check debug token mechanism (strictly stripped from production builds)
    (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      validation.debugToken;
  }

  appCheckInstance = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(validation.siteKey),
    isTokenAutoRefreshEnabled: true
  });

  return appCheckInstance;
}

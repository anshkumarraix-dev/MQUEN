import { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider, AppCheck } from 'firebase/app-check';

let appCheckInstance: AppCheck | null = null;

export function initAppCheck(app: FirebaseApp): AppCheck | null {
  if (appCheckInstance) {
    return appCheckInstance;
  }

  // App Check Debug Provider runs strictly in development mode
  if (import.meta.env.DEV) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }

  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;

  if (import.meta.env.DEV) {
    if (siteKey) {
      appCheckInstance = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true
      });
    } else {
      // In local dev without recaptcha site key, use custom provider with debug token
      appCheckInstance = initializeAppCheck(app, {
        provider: new CustomProvider({
          getToken: async () => ({
            token: 'debug-token-active',
            expireTimeMillis: Date.now() + 3600000
          })
        }),
        isTokenAutoRefreshEnabled: true
      });
    }
  } else {
    // Production requires valid ReCaptchaEnterprise site key
    if (!siteKey) {
      throw new Error(
        'Missing VITE_RECAPTCHA_SITE_KEY in production. App Check cannot be initialized.'
      );
    }
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true
    });
  }

  return appCheckInstance;
}

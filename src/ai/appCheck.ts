import { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider, AppCheck } from 'firebase/app-check';

let appCheckInstance: AppCheck | null = null;

export function initAppCheck(app: FirebaseApp): AppCheck | null {
  if (appCheckInstance) {
    return appCheckInstance;
  }

  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;

  if (import.meta.env.DEV) {
    const debugToken = import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN?.trim();
    if (debugToken) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
      appCheckInstance = initializeAppCheck(app, {
        provider: siteKey
          ? new ReCaptchaEnterpriseProvider(siteKey)
          : new CustomProvider({
              getToken: async () => ({
                token: debugToken,
                expireTimeMillis: Date.now() + 3600000
              })
            }),
        isTokenAutoRefreshEnabled: true
      });
    } else {
      // Local dev / E2E without a registered debug token: avoid auto-generating an
      // unregistered random UUID (which triggers :exchangeDebugToken HTTP 403).
      appCheckInstance = initializeAppCheck(app, {
        provider: new CustomProvider({
          getToken: async () => ({
            token: 'dev-local-appcheck-placeholder',
            expireTimeMillis: Date.now() + 3600000
          })
        }),
        isTokenAutoRefreshEnabled: false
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

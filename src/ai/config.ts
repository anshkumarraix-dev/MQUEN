export interface FirebaseConfigValidation {
  valid: boolean;
  missingKeys: string[];
  invalidKeys: string[];
  config?: {
    apiKey: string;
    authDomain?: string;
    projectId: string;
    appId: string;
    messagingSenderId?: string;
  };
}

export interface FirebaseEnvInput {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
}

const PLACEHOLDER_PATTERN = /^(your[_-]|replace[_-]|placeholder|example|<.*>|changeme|dummy|test_key)/i;

function normalizeEnvValue(val: string | undefined): string {
  return typeof val === 'string' ? val.trim() : '';
}

export function isPlaceholderEnvValue(val: string): boolean {
  return !val || PLACEHOLDER_PATTERN.test(val);
}

/**
 * Pure validator for Firebase environment configuration.
 * Rejects missing, whitespace-only, placeholder, or obviously malformed values
 * without ever echoing raw credential strings in returned fields.
 */
export function validateFirebaseConfigValues(env: FirebaseEnvInput): FirebaseConfigValidation {
  const apiKey = normalizeEnvValue(env.VITE_FIREBASE_API_KEY);
  const authDomain = normalizeEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN);
  const projectId = normalizeEnvValue(env.VITE_FIREBASE_PROJECT_ID);
  const appId = normalizeEnvValue(env.VITE_FIREBASE_APP_ID);
  const messagingSenderId = normalizeEnvValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID);

  const missingKeys: string[] = [];
  const invalidKeys: string[] = [];

  if (isPlaceholderEnvValue(apiKey)) {
    missingKeys.push('VITE_FIREBASE_API_KEY');
  } else if (/\s/.test(apiKey) || apiKey.length < 16) {
    invalidKeys.push('VITE_FIREBASE_API_KEY');
  }

  if (isPlaceholderEnvValue(projectId)) {
    missingKeys.push('VITE_FIREBASE_PROJECT_ID');
  } else if (!/^[a-z0-9-]+$/i.test(projectId)) {
    invalidKeys.push('VITE_FIREBASE_PROJECT_ID');
  }

  if (isPlaceholderEnvValue(appId)) {
    missingKeys.push('VITE_FIREBASE_APP_ID');
  } else if (!/^\d+:[a-z0-9-]+:(web|android|ios):[a-z0-9]+$/i.test(appId)) {
    invalidKeys.push('VITE_FIREBASE_APP_ID');
  }

  if (missingKeys.length > 0 || invalidKeys.length > 0) {
    return { valid: false, missingKeys, invalidKeys };
  }

  return {
    valid: true,
    missingKeys: [],
    invalidKeys: [],
    config: {
      apiKey,
      authDomain: authDomain || undefined,
      projectId,
      appId,
      messagingSenderId: messagingSenderId || undefined
    }
  };
}

export function validateFirebaseConfig(): FirebaseConfigValidation {
  return validateFirebaseConfigValues({
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID
  });
}

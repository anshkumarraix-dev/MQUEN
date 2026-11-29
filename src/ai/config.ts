export interface FirebaseConfigValidation {
  valid: boolean;
  missingKeys: string[];
  config?: {
    apiKey: string;
    authDomain?: string;
    projectId: string;
    appId: string;
    messagingSenderId?: string;
  };
}

export function validateFirebaseConfig(): FirebaseConfigValidation {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID;
  const messagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID;

  const missingKeys: string[] = [];
  if (!apiKey) missingKeys.push('VITE_FIREBASE_API_KEY');
  if (!projectId) missingKeys.push('VITE_FIREBASE_PROJECT_ID');
  if (!appId) missingKeys.push('VITE_FIREBASE_APP_ID');

  if (missingKeys.length > 0) {
    return { valid: false, missingKeys };
  }

  return {
    valid: true,
    missingKeys: [],
    config: {
      apiKey: apiKey as string,
      authDomain,
      projectId: projectId as string,
      appId: appId as string,
      messagingSenderId
    }
  };
}

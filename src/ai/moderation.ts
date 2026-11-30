
import {
  initializeApp,
  getApps,
  getApp,
  FirebaseApp
} from 'firebase/app';

import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  InferenceSource,
  Schema,
  GenerativeModel
} from 'firebase/ai';

import { initAppCheck } from './appCheck';
import { validateFirebaseConfig } from './config';

import {
  parseModerationLabel,
  sanitizeExplanationOutput
} from '../core/parser';

import {
  ModelLabel,
  Route,
  Source,
  VALID_LABELS
} from '../core/types';

import { maskCloudPayload } from '../core/masking';

import {
  buildClassificationPrompt,
  buildExplanationPrompt,
  buildSystemPrompt
} from '../core/prompts';

let cachedApp: FirebaseApp | null = null;

export interface AIRequestOptions {
  signal?: AbortSignal;
  isConsented?: () => boolean;
  timeoutMs?: number;
}

/**
 * Gets or initializes the Firebase app.
 * App Check is initialized on every access, including when
 * the Firebase app was initialized by another module.
 */
export function getOrInitFirebase(): FirebaseApp {
  let app: FirebaseApp;

  if (cachedApp) {
    app = cachedApp;
  } else if (getApps().length > 0) {
    app = getApp();
  } else {
    const validation = validateFirebaseConfig();

    if (!validation.valid || !validation.config) {
      const details = [
        ...validation.missingKeys,
        ...validation.invalidKeys
      ].join(', ');

      throw new Error(
        `config_missing: Firebase configuration is missing or invalid (${details}).`
      );
    }

    app = initializeApp(validation.config);
  }

  // Do not skip this when an app already exists.
  initAppCheck(app);

  cachedApp = app;

  return app;
}

/**
 * Checks whether the browser supports the Prompt API
 * / built-in on-device LanguageModel.
 */
export function hasLocalLanguageModelSupport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  return 'LanguageModel' in window;
}

/**
 * Maps the application route to Firebase AI Logic's inference mode.
 */
export function routeToInferenceMode(
  route: Route
): InferenceMode {
  switch (route) {
    case 'only_cloud':
      return InferenceMode.ONLY_IN_CLOUD;

    case 'only_device':
      return InferenceMode.ONLY_ON_DEVICE;

    case 'prefer_device':
    default:
      return InferenceMode.PREFER_ON_DEVICE;
  }
}

/**
 * Masks sensitive information before sending text to inference.
 * Fails closed if masking fails.
 */
function safeMaskForInference(text: string): string {
  try {
    return maskCloudPayload(text);
  } catch {
    throw new Error(
      'masking_failed: Failed to mask comment payload before inference.'
    );
  }
}

/**
 * Validates consent, browser support and cancellation.
 *
 * Cloud-only requests fail if cloud consent is unavailable.
 * Device-only requests fail if the local model is unavailable.
 * Hybrid mode uses Firebase AI Logic's preferred on-device mode.
 */
function prepareInferenceGuard(
  route: Route,
  hasConsented: boolean,
  options?: AIRequestOptions
): {
  effectiveMode: InferenceMode;
  isConsentedNow: () => boolean;
} {
  const isConsentedNow =
    options?.isConsented ?? (() => hasConsented);

  if (options?.signal?.aborted) {
    throw new Error(
      'request_aborted: Inference request was aborted.'
    );
  }

  const currentConsent = isConsentedNow();
  const requestedMode = routeToInferenceMode(route);

  if (requestedMode === InferenceMode.ONLY_IN_CLOUD) {
    if (!currentConsent) {
      throw new Error(
        'consent_required: Cloud consent is required for cloud-only inference.'
      );
    }

    return {
      effectiveMode: InferenceMode.ONLY_IN_CLOUD,
      isConsentedNow
    };
  }

  if (requestedMode === InferenceMode.ONLY_ON_DEVICE) {
    if (!hasLocalLanguageModelSupport()) {
      throw new Error(
        'device_unavailable: On-device LanguageModel is not supported in this browser.'
      );
    }

    return {
      effectiveMode: InferenceMode.ONLY_ON_DEVICE,
      isConsentedNow
    };
  }

  // Hybrid mode:
  // If cloud consent is unavailable, use local inference only.
  // If consent is available, allow Firebase AI Logic's hybrid mode.
  if (!currentConsent) {
    if (!hasLocalLanguageModelSupport()) {
      throw new Error(
        'device_unavailable: Hybrid inference requires local LanguageModel support when cloud consent is off.'
      );
    }

    return {
      effectiveMode: InferenceMode.ONLY_ON_DEVICE,
      isConsentedNow
    };
  }

  return {
    effectiveMode: InferenceMode.PREFER_ON_DEVICE,
    isConsentedNow
  };
}

/**
 * Creates a Firebase GenerativeModel with the requested mode.
 */
export function getModerationModel(
  mode: InferenceMode,
  rules: string[] = []
): GenerativeModel {
  const app = getOrInitFirebase();

  const ai = getAI(app, {
    backend: new GoogleAIBackend()
  });

  const systemPrompt = buildSystemPrompt(rules);

  return getGenerativeModel(ai, {
    mode,

    inCloudParams: {
      model: 'gemini-3.5-flash-lite',

      systemInstruction: systemPrompt,

      generationConfig: {
        responseMimeType: 'text/x.enum',

        responseSchema: Schema.enumString({
          enum: [...VALID_LABELS]
        })
      }
    },

    onDeviceParams: {
      createOptions: {
        expectedInputs: [
          {
            type: 'text',
            languages: ['en']
          }
        ],

        expectedOutputs: [
          {
            type: 'text',
            languages: ['en']
          }
        ]
      },

      promptOptions: {
        responseConstraint: {
          type: 'string',
          enum: [...VALID_LABELS]
        }
      }
    }
  });
}

export interface ModerationClassificationResult {
  label: ModelLabel;
  rawText: string;
  source: Source;
  isDeviceSource: boolean;
  isCloudSource: boolean;
  latencyMs: number;
}

/**
 * Classifies a comment using Firebase AI Logic.
 */
export async function classifyComment(
  commentText: string,
  route: Route = 'prefer_device',
  rules: string[] = [],
  hasConsented: boolean = false,
  options?: AIRequestOptions
): Promise<ModerationClassificationResult> {
  const {
    effectiveMode,
    isConsentedNow
  } = prepareInferenceGuard(
    route,
    hasConsented,
    options
  );

  // Mask comment and rules before inference.
  const processedText = safeMaskForInference(commentText);

  const processedRules = rules.map(
    safeMaskForInference
  );

  // Recheck cloud consent immediately before model creation.
  if (
    effectiveMode === InferenceMode.ONLY_IN_CLOUD &&
    !isConsentedNow()
  ) {
    throw new Error(
      'consent_revoked: Cloud consent was revoked before request start.'
    );
  }

  const model = getModerationModel(
    effectiveMode,
    processedRules
  );

  const prompt = buildClassificationPrompt(
    processedText,
    processedRules,
    {
      includeSystemPrompt:
        effectiveMode !== InferenceMode.ONLY_IN_CLOUD
    }
  );

  const startTime = performance.now();

  const result = await model.generateContent(
    prompt,
    {
      signal: options?.signal,
      timeout: options?.timeoutMs
    }
  );

  const latencyMs = Math.round(
    performance.now() - startTime
  );

  const response = result.response;
  const rawSource = response.inferenceSource;

  const isDeviceSource =
    rawSource === InferenceSource.ON_DEVICE;

  const isCloudSource =
    rawSource === InferenceSource.IN_CLOUD;

  if (!isDeviceSource && !isCloudSource) {
    throw new Error(
      'inference_source_unknown: Firebase did not report a recognized inference source.'
    );
  }

  // Reject responses from an unexpected inference source.
  if (
    effectiveMode === InferenceMode.ONLY_IN_CLOUD &&
    !isCloudSource
  ) {
    throw new Error(
      'cloud_source_mismatch: Cloud-only mode did not return a cloud inference response.'
    );
  }

  if (
    effectiveMode === InferenceMode.ONLY_ON_DEVICE &&
    !isDeviceSource
  ) {
    throw new Error(
      'device_source_mismatch: Device-only mode did not return an on-device inference response.'
    );
  }

  if (options?.signal?.aborted) {
    throw new Error(
      'request_aborted: Inference response discarded after cancellation.'
    );
  }

  if (!isConsentedNow() && !isDeviceSource) {
    throw new Error(
      'consent_revoked: Cloud consent is off; cloud inference result discarded.'
    );
  }

  const rawText = response.text();
  const label = parseModerationLabel(rawText);

  const source: Source = isDeviceSource
    ? 'on_device'
    : 'in_cloud';

  return {
    label,
    rawText,
    source,
    isDeviceSource,
    isCloudSource,
    latencyMs
  };
}

/**
 * Generates a short explanation for a moderation result.
 */
export async function explainComment(
  commentText: string,
  label: ModelLabel | string,
  rules: string[] = [],
  route: Route = 'prefer_device',
  hasConsented: boolean = false,
  options?: AIRequestOptions
): Promise<{
  sentence: string;
  source: Source;
  latencyMs: number;
}> {
  const {
    effectiveMode,
    isConsentedNow
  } = prepareInferenceGuard(
    route,
    hasConsented,
    options
  );

  const processedText = safeMaskForInference(commentText);

  const processedRules = rules.map(
    safeMaskForInference
  );

  if (
    effectiveMode === InferenceMode.ONLY_IN_CLOUD &&
    !isConsentedNow()
  ) {
    throw new Error(
      'consent_revoked: Cloud consent was revoked before explanation request.'
    );
  }

  const app = getOrInitFirebase();

  const ai = getAI(app, {
    backend: new GoogleAIBackend()
  });

  const systemPrompt = buildSystemPrompt(
    processedRules
  );

  const model = getGenerativeModel(ai, {
    mode: effectiveMode,

    inCloudParams: {
      model: 'gemini-3.5-flash-lite',
      systemInstruction: systemPrompt
    },

    onDeviceParams: {
      createOptions: {
        expectedInputs: [
          {
            type: 'text',
            languages: ['en']
          }
        ],

        expectedOutputs: [
          {
            type: 'text',
            languages: ['en']
          }
        ]
      }
    }
  });

  const prompt = buildExplanationPrompt(
    processedText,
    label,
    processedRules,
    {
      includeSystemPrompt:
        effectiveMode !== InferenceMode.ONLY_IN_CLOUD
    }
  );

  const startTime = performance.now();

  const result = await model.generateContent(
    prompt,
    {
      signal: options?.signal,
      timeout: options?.timeoutMs
    }
  );

  const latencyMs = Math.round(
    performance.now() - startTime
  );

  const response = result.response;

  const isDevice =
    response.inferenceSource === InferenceSource.ON_DEVICE;

  const isCloud =
    response.inferenceSource === InferenceSource.IN_CLOUD;

  if (
    effectiveMode === InferenceMode.ONLY_IN_CLOUD &&
    !isCloud
  ) {
    throw new Error(
      'cloud_source_mismatch: Cloud-only explanation did not return a cloud response.'
    );
  }

  if (
    effectiveMode === InferenceMode.ONLY_ON_DEVICE &&
    !isDevice
  ) {
    throw new Error(
      'device_source_mismatch: Device-only explanation did not return a local response.'
    );
  }

  if (options?.signal?.aborted) {
    throw new Error(
      'request_aborted: Explanation response discarded after cancellation.'
    );
  }

  if (!isConsentedNow() && !isDevice) {
    throw new Error(
      'consent_revoked: Cloud consent is off; cloud explanation discarded.'
    );
  }

  const sentence = sanitizeExplanationOutput(
    response.text()
  );

  const source: Source = isDevice
    ? 'on_device'
    : 'in_cloud';

  return {
    sentence,
    source,
    latencyMs
  };
}

/**
 * Initializes the on-device model after explicit user interaction.
 */
export async function initializeOnDeviceModel(
  onProgress?: (progressValue: number) => void
): Promise<void> {
  if (!hasLocalLanguageModelSupport()) {
    throw new Error(
      'Local LanguageModel API is not supported in this browser. Please use Chrome 158+ with chrome://flags/#gemma4-for-built-in-ai and #prompt-api-for-gemini-nano enabled.'
    );
  }

  const model = getModerationModel(
    InferenceMode.ONLY_ON_DEVICE
  );

  await model.initializeDeviceModel(
    (value: number) => {
      if (onProgress) {
        onProgress(value);
      }
    }
  );
}

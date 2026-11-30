import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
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
import { parseModerationLabel, sanitizeExplanationOutput } from '../core/parser';
import { ModelLabel, Route, Source, VALID_LABELS } from '../core/types';
import { maskCloudPayload } from '../core/masking';
import { buildClassificationPrompt, buildExplanationPrompt, buildSystemPrompt } from '../core/prompts';

let cachedApp: FirebaseApp | null = null;

export interface AIRequestOptions {
  signal?: AbortSignal;
  isConsented?: () => boolean;
  timeoutMs?: number;
}

export function getOrInitFirebase(): FirebaseApp {
  if (cachedApp) {
    return cachedApp;
  }
  if (getApps().length > 0) {
    cachedApp = getApp();
    return cachedApp;
  }

  const validation = validateFirebaseConfig();
  if (!validation.valid || !validation.config) {
    const details = [...validation.missingKeys, ...validation.invalidKeys].join(', ');
    throw new Error(`config_missing: Firebase configuration is missing or invalid (${details}).`);
  }

  cachedApp = initializeApp(validation.config);
  initAppCheck(cachedApp);
  return cachedApp;
}

/**
 * Checks whether the browser has the Prompt API / LanguageModel capability on-device.
 * ONLY window.LanguageModel is checked so legacy window.ai paths never trigger silent cloud fallback.
 */
export function hasLocalLanguageModelSupport(): boolean {
  if (typeof window === 'undefined') return false;
  return 'LanguageModel' in window;
}

export function routeToInferenceMode(route: Route): InferenceMode {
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

function safeMaskForInference(text: string): string {
  try {
    return maskCloudPayload(text);
  } catch {
    throw new Error('masking_failed: Failed to mask comment payload before inference.');
  }
}

function prepareInferenceGuard(
  route: Route,
  hasConsented: boolean,
  options?: AIRequestOptions
): {
  effectiveMode: InferenceMode;
  isConsentedNow: () => boolean;
} {
  const isConsentedNow = options?.isConsented ?? (() => hasConsented);
  const currentConsent = isConsentedNow();

  if (options?.signal?.aborted) {
    throw new Error('consent_revoked: Inference request was aborted.');
  }

  const hasLocal = hasLocalLanguageModelSupport();
  const effectiveMode = !currentConsent ? InferenceMode.ONLY_ON_DEVICE : routeToInferenceMode(route);

  // Guardrail 1: Never start cloud inference when consent is off
  if (!currentConsent && route === 'only_cloud') {
    throw new Error('device_unavailable: Cloud consent is off. Cloud inference is disallowed.');
  }

  // Guardrail 2: Abort before calling Firebase AI if browser lacks local support and consent is off/on_device
  if (!hasLocal && (effectiveMode === InferenceMode.ONLY_ON_DEVICE || !currentConsent)) {
    throw new Error('device_unavailable: On-device LanguageModel is not supported in this browser.');
  }

  return { effectiveMode, isConsentedNow };
}

export function getModerationModel(mode: InferenceMode, rules: string[] = []): GenerativeModel {
  const app = getOrInitFirebase();
  const ai = getAI(app, { backend: new GoogleAIBackend() });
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
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }]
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
 * Classifies a comment using hybrid inference with synchronous consent re-verification,
 * AbortSignal propagation to Firebase AI SDK, and fail-closed PII masking.
 */
export async function classifyComment(
  commentText: string,
  route: Route = 'prefer_device',
  rules: string[] = [],
  hasConsented: boolean = false,
  options?: AIRequestOptions
): Promise<ModerationClassificationResult> {
  const { effectiveMode, isConsentedNow } = prepareInferenceGuard(route, hasConsented, options);

  // Fail-closed PII masking choke point on both comment text and active rules
  const processedText = safeMaskForInference(commentText);
  const processedRules = rules.map(safeMaskForInference);

  // Re-verify consent immediately before network-capable model initialization/invocation
  if (effectiveMode === InferenceMode.ONLY_IN_CLOUD && !isConsentedNow()) {
    throw new Error('consent_revoked: Cloud consent was revoked before request start.');
  }

  const model = getModerationModel(effectiveMode, processedRules);
  const prompt = buildClassificationPrompt(processedText, processedRules, {
    // Cloud already receives systemInstruction separately; on-device Prompt API needs system rules in prompt
    includeSystemPrompt: effectiveMode !== InferenceMode.ONLY_IN_CLOUD
  });

  const startTime = performance.now();
  const result = await model.generateContent(prompt, {
    signal: options?.signal,
    timeout: options?.timeoutMs
  });
  const latencyMs = Math.round(performance.now() - startTime);

  const response = result.response;
  const rawSource = response.inferenceSource;
  const isDeviceSource = rawSource === InferenceSource.ON_DEVICE;
  const isCloudSource = rawSource === InferenceSource.IN_CLOUD;

  // Post-response abort & consent re-verification before returning/persisting anything
  if (options?.signal?.aborted) {
    throw new Error('consent_revoked: Inference response discarded after cancellation.');
  }
  if (!isConsentedNow() && !isDeviceSource) {
    throw new Error('consent_revoked: Cloud consent is off; cloud inference result discarded.');
  }

  const rawText = response.text();
  const label = parseModerationLabel(rawText);
  const source: Source = isDeviceSource ? 'on_device' : 'in_cloud';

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
 * Generates an on-demand explanation under 25 words.
 * Enforces synchronous consent checks before and after generation plus AbortSignal cancellation.
 */
export async function explainComment(
  commentText: string,
  label: ModelLabel | string,
  rules: string[] = [],
  route: Route = 'prefer_device',
  hasConsented: boolean = false,
  options?: AIRequestOptions
): Promise<{ sentence: string; source: Source; latencyMs: number }> {
  const { effectiveMode, isConsentedNow } = prepareInferenceGuard(route, hasConsented, options);

  const processedText = safeMaskForInference(commentText);
  const processedRules = rules.map(safeMaskForInference);

  if (effectiveMode === InferenceMode.ONLY_IN_CLOUD && !isConsentedNow()) {
    throw new Error('consent_revoked: Cloud consent was revoked before explanation request.');
  }

  const app = getOrInitFirebase();
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const systemPrompt = buildSystemPrompt(processedRules);

  const model = getGenerativeModel(ai, {
    mode: effectiveMode,
    inCloudParams: {
      model: 'gemini-3.5-flash-lite',
      systemInstruction: systemPrompt
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }]
      }
    }
  });

  const prompt = buildExplanationPrompt(processedText, label, processedRules, {
    includeSystemPrompt: effectiveMode !== InferenceMode.ONLY_IN_CLOUD
  });

  const startTime = performance.now();
  const result = await model.generateContent(prompt, {
    signal: options?.signal,
    timeout: options?.timeoutMs
  });
  const latencyMs = Math.round(performance.now() - startTime);

  const response = result.response;
  const isDevice = response.inferenceSource === InferenceSource.ON_DEVICE;
  const isCloud = !isDevice;

  if (options?.signal?.aborted) {
    throw new Error('consent_revoked: Explanation response discarded after cancellation.');
  }
  if (!isConsentedNow() && isCloud) {
    throw new Error('consent_revoked: Cloud consent is off; cloud explanation discarded.');
  }

  const sentence = sanitizeExplanationOutput(response.text());
  const source: Source = isDevice ? 'on_device' : 'in_cloud';

  return {
    sentence,
    source,
    latencyMs
  };
}

/**
 * Initializes on-device model after explicit user interaction.
 * Verifies browser capability first, failing clearly if unsupported.
 */
export async function initializeOnDeviceModel(
  onProgress?: (progressValue: number) => void
): Promise<void> {
  if (!hasLocalLanguageModelSupport()) {
    throw new Error(
      'Local LanguageModel API is not supported in this browser. Please use Chrome 158+ with chrome://flags/#gemma4-for-built-in-ai and #prompt-api-for-gemini-nano enabled.'
    );
  }

  const model = getModerationModel(InferenceMode.ONLY_ON_DEVICE);
  await model.initializeDeviceModel((val: number) => {
    if (onProgress) {
      onProgress(val);
    }
  });
}

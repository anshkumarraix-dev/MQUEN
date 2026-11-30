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
import { parseModerationLabel } from '../core/parser';
import { ModelLabel, Route, Source, VALID_LABELS } from '../core/types';
import { maskCloudPayload } from '../core/masking';
import { buildClassificationPrompt, buildExplanationPrompt, buildSystemPrompt } from '../core/prompts';

let cachedApp: FirebaseApp | null = null;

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
    throw new Error(
      `Firebase configuration is missing in .env.local: ${validation.missingKeys.join(', ')}`
    );
  }

  cachedApp = initializeApp(validation.config);
  initAppCheck(cachedApp);
  return cachedApp;
}

/**
 * Checks whether the browser has the Prompt API / LanguageModel capability on-device.
 * ONLY window.LanguageModel is checked. The legacy window.ai.languageModel path
 * is NOT used by the Firebase AI SDK (13.4+) — accepting it would let the SDK
 * silently fall back to cloud when consent is off. See issue 1.1.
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
 * Classifies a comment using hybrid inference.
 * STRICT PRIVACY GUARANTEE: If hasConsented is false, cloud inference is completely blocked.
 * If the browser lacks local model support and consent is false, throws a clean device_unavailable error.
 * All cloud-capable text is passed through the PII masking choke point.
 */
export async function classifyComment(
  commentText: string,
  route: Route = 'prefer_device',
  rules: string[] = [],
  hasConsented: boolean = false
): Promise<ModerationClassificationResult> {
  const hasLocal = hasLocalLanguageModelSupport();

  // Determine inference mode
  const effectiveMode = !hasConsented
    ? InferenceMode.ONLY_ON_DEVICE
    : routeToInferenceMode(route);

  // Guardrail 1: If cloud consent is OFF and route demands cloud, abort immediately
  if (!hasConsented && route === 'only_cloud') {
    throw new Error('device_unavailable: Cloud consent is off. Cloud inference is disallowed.');
  }

  // Guardrail 2: If mode requires on-device and browser lacks on-device LanguageModel,
  // abort immediately. Calling Firebase AI would silently fall back to cloud!
  if (!hasLocal && (effectiveMode === InferenceMode.ONLY_ON_DEVICE || !hasConsented)) {
    throw new Error('device_unavailable: On-device LanguageModel is not supported in this browser.');
  }

  // Apply PII masking choke point to protect privacy
  const processedText = maskCloudPayload(commentText);
  const processedRules = rules.map(maskCloudPayload);

  const model = getModerationModel(effectiveMode, processedRules);
  const prompt = buildClassificationPrompt(processedText, processedRules);

  const startTime = performance.now();
  const result = await model.generateContent(prompt);
  const latencyMs = Math.round(performance.now() - startTime);

  const response = result.response;
  const rawText = response.text();
  const label = parseModerationLabel(rawText);

  const rawSource = response.inferenceSource;
  const isDeviceSource = rawSource === InferenceSource.ON_DEVICE;
  const isCloudSource = rawSource === InferenceSource.IN_CLOUD;

  // Guardrail 3: Strict verification that no cloud inference occurred if consent is off
  if (!hasConsented && isCloudSource) {
    throw new Error('device_unavailable: Cloud inference occurred while Cloud Consent was off.');
  }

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
 * Strictly checks consent: if consent is off and no on-device model exists, does not call cloud.
 */
export async function explainComment(
  commentText: string,
  label: ModelLabel | string,
  rules: string[] = [],
  route: Route = 'prefer_device',
  hasConsented: boolean = false
): Promise<{ sentence: string; source: Source; latencyMs: number }> {
  const hasLocal = hasLocalLanguageModelSupport();

  const effectiveMode = !hasConsented
    ? InferenceMode.ONLY_ON_DEVICE
    : routeToInferenceMode(route);

  // Guardrail 1: If cloud consent is OFF and route demands cloud, abort immediately
  if (!hasConsented && route === 'only_cloud') {
    throw new Error('device_unavailable: Cloud consent is off. Cannot explain via cloud.');
  }

  // Guardrail 2: If mode requires on-device and browser lacks on-device LanguageModel, abort
  if (!hasLocal && (effectiveMode === InferenceMode.ONLY_ON_DEVICE || !hasConsented)) {
    throw new Error('device_unavailable: On-device LanguageModel is not supported in this browser.');
  }

  const processedText = maskCloudPayload(commentText);
  const processedRules = rules.map(maskCloudPayload);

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

  const prompt = buildExplanationPrompt(processedText, label, processedRules);

  const startTime = performance.now();
  const result = await model.generateContent(prompt);
  const latencyMs = Math.round(performance.now() - startTime);

  const response = result.response;
  const rawText = response.text().trim();
  const isDevice = response.inferenceSource === InferenceSource.ON_DEVICE;

  if (!hasConsented && !isDevice) {
    throw new Error('Cloud consent violation: Explanation ran in cloud with consent off.');
  }

  const source: Source = isDevice ? 'on_device' : 'in_cloud';

  const words = rawText.split(/\s+/);
  const sentence = words.length > 25 ? words.slice(0, 25).join(' ') + '...' : rawText;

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

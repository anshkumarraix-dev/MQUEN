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
 * Cloud-bound payloads are strictly passed through the PII masking choke point.
 */
export async function classifyComment(
  commentText: string,
  route: Route = 'prefer_device',
  rules: string[] = []
): Promise<ModerationClassificationResult> {
  const mode = routeToInferenceMode(route);

  // If payload could go to cloud, apply PII masking choke point
  const isCloudCapable = mode === InferenceMode.ONLY_IN_CLOUD || mode === InferenceMode.PREFER_ON_DEVICE;
  const processedText = isCloudCapable ? maskCloudPayload(commentText) : commentText;
  const processedRules = isCloudCapable ? rules.map(maskCloudPayload) : rules;

  const model = getModerationModel(mode, processedRules);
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
 * Section 7: "Explain: under 25 words, on click only."
 */
export async function explainComment(
  commentText: string,
  label: ModelLabel | string,
  rules: string[] = [],
  route: Route = 'prefer_device'
): Promise<{ sentence: string; source: Source; latencyMs: number }> {
  const mode = routeToInferenceMode(route);
  const isCloudCapable = mode === InferenceMode.ONLY_IN_CLOUD || mode === InferenceMode.PREFER_ON_DEVICE;
  const processedText = isCloudCapable ? maskCloudPayload(commentText) : commentText;
  const processedRules = isCloudCapable ? rules.map(maskCloudPayload) : rules;

  const app = getOrInitFirebase();
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const systemPrompt = buildSystemPrompt(processedRules);

  const model = getGenerativeModel(ai, {
    mode,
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
  const source: Source = isDevice ? 'on_device' : 'in_cloud';

  // Ensure explanation is concise (under 25 words)
  const words = rawText.split(/\s+/);
  const sentence = words.length > 25 ? words.slice(0, 25).join(' ') + '...' : rawText;

  return {
    sentence,
    source,
    latencyMs
  };
}

export async function initializeOnDeviceModel(
  onProgress?: (progressValue: number) => void
): Promise<void> {
  const model = getModerationModel(InferenceMode.PREFER_ON_DEVICE);
  await model.initializeDeviceModel((val: number) => {
    if (onProgress) {
      onProgress(val);
    }
  });
}

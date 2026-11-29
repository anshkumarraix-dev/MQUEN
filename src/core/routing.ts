import { Route, RoutingInput } from './types';

// Unicode range for Devanagari script: U+0900 - U+097F
export const DEVANAGARI_REGEX = /[\u0900-\u097F]/;
export const MAX_LOCAL_CHARACTERS = 1000;

export function isLocalEligible(text: string): boolean {
  return !DEVANAGARI_REGEX.test(text) && text.length <= MAX_LOCAL_CHARACTERS;
}

export function isCloudAllowed(isOnline: boolean, hasConsented: boolean): boolean {
  return isOnline && hasConsented;
}

/**
 * Pure decision function that determines the inference routing action.
 * Row 1: !eligible & allowed -> only_cloud
 * Row 2: !eligible & !allowed -> wait if offline and consented, else manual
 * Row 3: eligible & allowed -> prefer_device
 * Row 4: eligible & !allowed -> only_device (error -> manual)
 * Row 5: invalid/unsure: one only_cloud retry only if source on_device and allowed; else manual
 */
export function determineRoutingAction(input: RoutingInput): Route {
  const { text, isOnline, hasConsented, previousAttempt } = input;
  const allowed = isCloudAllowed(isOnline, hasConsented);

  // Row 5: Retry following an invalid or unsure output
  if (previousAttempt) {
    if (previousAttempt.label === 'invalid' || previousAttempt.label === 'unsure') {
      if (previousAttempt.source === 'on_device' && allowed) {
        return 'only_cloud';
      }
      return 'manual';
    }
  }

  const eligible = isLocalEligible(text);

  // Row 1 & 2
  if (!eligible) {
    if (allowed) {
      return 'only_cloud';
    }
    // Row 2: wait if offline and consented, else manual
    if (!isOnline && hasConsented) {
      return 'wait';
    }
    return 'manual';
  }

  // Row 3: eligible & allowed
  if (allowed) {
    return 'prefer_device';
  }

  // Row 4: eligible & !allowed
  return 'only_device';
}

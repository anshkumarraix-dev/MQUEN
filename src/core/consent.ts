/**
 * Pure synchronous Cloud Consent state manager with automatic in-flight
 * AbortController cancellation on revocation.
 *
 * Strictly pure TypeScript (no DOM, React, or Firebase imports) so it can be
 * shared between the queue engine, UI state, evaluation runner, and AI adapter.
 */
export type ConsentListener = (consented: boolean) => void;

export class ConsentManager {
  private consented: boolean;
  private listeners: Set<ConsentListener> = new Set();
  private activeCloudControllers: Set<AbortController> = new Set();

  constructor(initialConsented: boolean = false) {
    this.consented = Boolean(initialConsented);
  }

  public hasConsented(): boolean {
    return this.consented;
  }

  /**
   * Synchronously updates consent. On revocation (true -> false or already false),
   * aborts every registered in-flight cloud AbortController immediately.
   */
  public setConsent(next: boolean): void {
    const normalized = Boolean(next);
    const prev = this.consented;
    this.consented = normalized;

    if (!normalized) {
      this.abortAllCloudRequests();
    }

    if (prev !== normalized) {
      for (const listener of this.listeners) {
        listener(normalized);
      }
    }
  }

  public abortAllCloudRequests(): void {
    for (const controller of Array.from(this.activeCloudControllers)) {
      if (!controller.signal.aborted) {
        controller.abort(new Error('consent_revoked: Cloud consent was revoked.'));
      }
    }
    this.activeCloudControllers.clear();
  }

  /**
   * Registers an AbortController for a cloud request. If consent is already off,
   * the controller is immediately aborted.
   */
  public trackCloudController(controller: AbortController = new AbortController()): {
    controller: AbortController;
    release: () => void;
  } {
    if (!this.consented) {
      if (!controller.signal.aborted) {
        controller.abort(new Error('consent_revoked: Cloud consent is off.'));
      }
      return {
        controller,
        release: () => {}
      };
    }

    this.activeCloudControllers.add(controller);
    const release = () => {
      this.activeCloudControllers.delete(controller);
    };
    return { controller, release };
  }

  public subscribe(listener: ConsentListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/**
 * Shared application-wide cloud consent state (strictly defaults to false / off).
 */
export const cloudConsent = new ConsentManager(false);

export function resolveConsentCheck(
  consentOrGetter: boolean | (() => boolean) | ConsentManager
): () => boolean {
  if (typeof consentOrGetter === 'function') {
    return consentOrGetter;
  }
  if (typeof consentOrGetter === 'boolean') {
    return () => consentOrGetter;
  }
  return () => consentOrGetter.hasConsented();
}

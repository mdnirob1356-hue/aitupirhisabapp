import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

declare global {
  interface Window {
    __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
    __pwaInstalled?: boolean;
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.__pwaInstalled === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function checkIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

const listeners = new Set<() => void>();
let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedState = false;

function notify() {
  listeners.forEach((cb) => cb());
}

function ensureGlobalListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (window.__pwaDeferredPrompt) {
    deferredPrompt = window.__pwaDeferredPrompt;
  }
  installedState = checkIsStandalone();

  const handleBeforeInstallPrompt = (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    window.__pwaDeferredPrompt = deferredPrompt;
    notify();
  };

  const handleAvailable = () => {
    if (window.__pwaDeferredPrompt) {
      deferredPrompt = window.__pwaDeferredPrompt;
      notify();
    }
  };

  const handleAppInstalled = () => {
    installedState = true;
    deferredPrompt = null;
    window.__pwaInstalled = true;
    window.__pwaDeferredPrompt = null;
    notify();
  };

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('pwa-install-available', handleAvailable);
  window.addEventListener('appinstalled', handleAppInstalled);
  window.addEventListener('pwa-install-done', handleAppInstalled);

  const mq = window.matchMedia('(display-mode: standalone)');
  const handleDisplayMode = (ev: MediaQueryListEvent) => {
    if (ev.matches) {
      installedState = true;
      deferredPrompt = null;
      notify();
    }
  };
  mq.addEventListener('change', handleDisplayMode);
}

export function usePWAInstall() {
  ensureGlobalListeners();

  const [, forceUpdate] = useState(0);
  const isIOS = checkIsIOS();

  useEffect(() => {
    ensureGlobalListeners();
    if (!deferredPrompt && window.__pwaDeferredPrompt) {
      deferredPrompt = window.__pwaDeferredPrompt;
    }
    const listener = () => forceUpdate((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const install = useCallback(async (): Promise<InstallOutcome> => {
    const promptEvent = deferredPrompt || window.__pwaDeferredPrompt || null;
    if (!promptEvent) return 'unavailable';

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      deferredPrompt = null;
      window.__pwaDeferredPrompt = null;
      if (outcome === 'accepted') {
        installedState = true;
        window.__pwaInstalled = true;
      }
      notify();
      return outcome;
    } catch {
      deferredPrompt = null;
      window.__pwaDeferredPrompt = null;
      notify();
      return 'unavailable';
    }
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt || (typeof window !== 'undefined' && window.__pwaDeferredPrompt)),
    isInstalled: installedState || checkIsStandalone(),
    isIOS,
    install,
  };
}

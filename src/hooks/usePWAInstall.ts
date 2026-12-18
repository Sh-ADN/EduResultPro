import { useState, useEffect, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

interface WindowWithMSStream extends Window {
  MSStream?: unknown;
}

const DISMISS_STORAGE_KEY = 'eduresult_pwa_banner_dismissed_v1';

// Keep deferredPrompt at module scope so it survives component re-mounts
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((fn) => fn());
  });

  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null;
    promptListeners.forEach((fn) => fn());
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const isStandaloneMedia = window.matchMedia('(display-mode: standalone)').matches;
  const isIOSStandalone = (window.navigator as NavigatorWithStandalone).standalone === true;
  return isStandaloneMedia || isIOSStandalone;
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIPhoneIPod = /iphone|ipod/.test(ua);
  const isIPad =
    /ipad/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return (isIPhoneIPod || isIPad) && !(window as WindowWithMSStream).MSStream;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    globalDeferredPrompt
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [isIOS, setIsIOS] = useState<boolean>(false);
  const [showIOSGuide, setShowIOSGuide] = useState<boolean>(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    setIsIOS(detectIOS());
    setIsStandalone(detectStandalone());

    const syncPrompt = () => {
      setDeferredPrompt(globalDeferredPrompt);
      setIsStandalone(detectStandalone());
    };
    promptListeners.add(syncPrompt);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setIsStandalone(
        e.matches || (window.navigator as NavigatorWithStandalone).standalone === true
      );
    };
    mediaQuery.addEventListener('change', handleMediaChange);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      promptListeners.delete(syncPrompt);
      mediaQuery.removeEventListener('change', handleMediaChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        globalDeferredPrompt = null;
        setDeferredPrompt(null);
      }
      return;
    }

    if (isIOS && !isStandalone) {
      setShowIOSGuide(true);
    }
  }, [deferredPrompt, isIOS, isStandalone]);

  const dismissBanner = useCallback(() => {
    setIsDismissed(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const canInstall = !isStandalone && (Boolean(deferredPrompt) || isIOS);
  const shouldShowBanner = canInstall && !isDismissed;

  return {
    canInstall,
    shouldShowBanner,
    isStandalone,
    isIOS,
    isDismissed,
    showIOSGuide,
    setShowIOSGuide,
    triggerInstall,
    dismissBanner,
    isOnline,
  };
}

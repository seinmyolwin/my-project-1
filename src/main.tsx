import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import './utils/restorePoints.ts';

declare global {
  interface Window {
    __deferredPWAInstallPrompt?: (Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    }) | null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__deferredPWAInstallPrompt = e as Window['__deferredPWAInstallPrompt'];
    window.dispatchEvent(new Event('pwa-prompt-ready'));
  });
  window.addEventListener('appinstalled', () => {
    window.__deferredPWAInstallPrompt = null;
  });
  const isDevPreviewHost =
    window.location.hostname.startsWith('ais-dev-') ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  let isInIframe = false;
  try {
    isInIframe = window.top !== window.self;
  } catch {
    isInIframe = true;
  }

  if (import.meta.env.PROD && !isDevPreviewHost && !isInIframe) {
    registerSW({ immediate: true });
  } else {
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((registrations) => {
            registrations.forEach((registration) => {
              registration.unregister().catch(() => {});
            });
          })
          .catch(() => {});
      }
      if ('caches' in window) {
        caches
          .keys()
          .then((keys) => {
            keys.forEach((key) => {
              if (key.includes('workbox') || key.includes('precache') || key.includes('vite-pwa')) {
                caches.delete(key).catch(() => {});
              }
            });
          })
          .catch(() => {});
      }
    } catch {
      // ignore service worker cleanup errors in restricted iframes
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

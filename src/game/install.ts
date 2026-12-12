// Installing to a phone's home screen (docs/ARCHITECTURE.md §7): the manifest and icons are in public/, and the
// service worker (sw.js, written by the build: vite.config.ts) keeps the game's files so it opens offline. This
// registers it in a build (never on the dev server, whose files change under it), and keeps the browser's install
// offer, where there is one (Chrome on Android, desktop Chrome and Edge), for the title's Install button.

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let offer: InstallPrompt | null = null;
let onOffer: (can: boolean) => void = () => {};

/** Running from the home screen (or as an installed app) already. */
export function installed(): boolean {
  return matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
}

/** Where the browser has no install offer, how to install by hand (Safari on iPhone and iPad), else null. */
export function installHelp(): string | null {
  if (installed()) return null;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios ? 'To put Rapid Post on your home screen: Share, then Add to Home Screen. It then opens full screen, and works offline.' : null;
}

export function setupInstall(changed: (can: boolean) => void): void {
  onOffer = changed;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as InstallPrompt;
    onOffer(true);
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    onOffer(false);
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    // After the game has loaded, so caching its files never competes with loading them.
    const register = () => navigator.serviceWorker.register('./sw.js').catch((e: unknown) => console.info('no offline cache:', e));
    if (document.readyState === 'complete') setTimeout(register, 2000);
    else window.addEventListener('load', () => setTimeout(register, 2000), { once: true });
  }
}

/** Shows the browser's install offer; resolves true if the player accepted. */
export async function install(): Promise<boolean> {
  const o = offer;
  if (!o) return false;
  offer = null;
  onOffer(false);
  await o.prompt();
  const choice = await o.userChoice;
  return choice.outcome === 'accepted';
}

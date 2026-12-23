import { useSyncExternalStore } from 'react';

import { IPAD_PLATFORM } from './platform';

const portrait = '(orientation: portrait)';

function portraitQuery() {
  if (typeof window === 'undefined' || window.electron?.platform !== IPAD_PLATFORM) return null;
  return window.matchMedia(portrait);
}

export function isPortraitTablet() {
  return portraitQuery()?.matches ?? false;
}

function subscribe(listener: () => void) {
  const media = portraitQuery();
  media?.addEventListener('change', listener);
  return () => media?.removeEventListener('change', listener);
}

export function usePreviewDrawer(rendered: boolean, open: boolean, expanded: boolean) {
  const portraitTablet = useSyncExternalStore(subscribe, isPortraitTablet, () => false);
  const active = portraitTablet && rendered;
  return {
    active,
    containerProps: active ? {
      'data-preview-drawer': open ? 'open' : 'closing',
      'data-preview-full': expanded || undefined,
    } : undefined,
    // React 18 forwards the native inert attribute as a string.
    chatProps: active ? { inert: '', 'aria-hidden': true } as const : undefined,
  };
}

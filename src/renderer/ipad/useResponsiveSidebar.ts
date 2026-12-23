import { type Touch, type TouchEvent, useEffect, useRef, useState } from 'react';

import { IPAD_PLATFORM } from './platform';

// Width also handles split view without reacting to the software keyboard.
const compact = '(max-width: 1024px)';
const edgeWidth = 28;
const minTravel = 48;

export function initiallyCollapsed() {
  return window.electron.platform === IPAD_PLATFORM && window.matchMedia(compact).matches;
}

type Point = Pick<Touch, 'clientX' | 'clientY'>;

export function isDrawerSwipe(start: Point, end: Point, collapsed: boolean) {
  const dx = end.clientX - start.clientX;
  const dy = end.clientY - start.clientY;
  if (Math.abs(dx) < minTravel || Math.abs(dx) < Math.abs(dy) * 2) return false;
  return collapsed ? start.clientX <= edgeWidth && dx > 0 : dx < 0;
}

export function useResponsiveSidebar(collapsed: boolean, setCollapsed: (next: boolean) => void) {
  const [drawer, setDrawer] = useState(initiallyCollapsed);
  const start = useRef<Touch | null>(null);
  useEffect(() => {
    if (window.electron.platform !== IPAD_PLATFORM) return;
    const media = window.matchMedia(compact);
    const sync = () => {
      start.current = null;
      setDrawer(media.matches);
      setCollapsed(media.matches);
    };
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [setCollapsed]);

  const gestures = drawer ? {
    onTouchStartCapture(event: TouchEvent<HTMLDivElement>) {
      const target = event.target as Element;
      // React portals bubble through the workspace even when outside its DOM.
      start.current = event.touches.length === 1 && event.currentTarget.contains(target)
        && !target.closest('input, textarea, [contenteditable="true"], [role="dialog"]')
        ? event.touches[0] : null;
    },
    onTouchEndCapture(event: TouchEvent<HTMLDivElement>) {
      const first = start.current;
      start.current = null;
      const end = event.changedTouches[0];
      if (first && end && first.identifier === end.identifier && isDrawerSwipe(first, end, collapsed)) {
        setCollapsed(!collapsed);
      }
    },
    onTouchCancelCapture() { start.current = null; },
  } : undefined;

  return { drawer, gestures };
}

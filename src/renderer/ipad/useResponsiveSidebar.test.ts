import { afterEach, expect, test, vi } from 'vitest';

import { IPAD_PLATFORM } from './platform';
import { initiallyCollapsed, isDrawerSwipe } from './useResponsiveSidebar';

afterEach(() => vi.unstubAllGlobals());

test.each([
  [834, true],
  [1024, true],
  [1194, false],
  [1366, false],
] as const)('sets the iPad sidebar for %i points of space', (width, expected) => {
  vi.stubGlobal('window', {
    electron: { platform: IPAD_PLATFORM },
    matchMedia: (query: string) => ({ matches: width <= Number(query.match(/(\d+)px/)?.[1]) }),
  });
  expect(initiallyCollapsed()).toBe(expected);
});

test('leaves the desktop sidebar expanded in a narrow window', () => {
  vi.stubGlobal('window', { electron: { platform: 'darwin' }, matchMedia: () => ({ matches: true }) });
  expect(initiallyCollapsed()).toBe(false);
});

test.each([
  [true, 12, 110, 12, true],
  [true, 90, 190, 5, false],
  [true, 10, 25, 0, false],
  [true, 10, 105, 170, false],
  [false, 250, 100, 12, true],
  [false, 250, 315, 10, false],
  [false, 220, 120, 210, false],
] as const)('drawer swipe collapsed=%s from %i to %i with vertical travel %i', (collapsed, x, end, dy, expected) => {
  expect(isDrawerSwipe({ clientX: x, clientY: 100 }, { clientX: end, clientY: 100 + dy }, collapsed)).toBe(expected);
});

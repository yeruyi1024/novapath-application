import { afterEach, expect, test, vi } from 'vitest';

import { IPAD_PLATFORM } from './platform';
import { isPortraitTablet } from './usePreviewDrawer';

afterEach(() => vi.unstubAllGlobals());

test.each([
  [IPAD_PLATFORM, true, true],
  [IPAD_PLATFORM, false, false],
  ['darwin', true, false],
  ['win32', true, false],
] as const)('preview drawer on %s with portrait=%s', (platform, portrait, expected) => {
  const matchMedia = vi.fn((query: string) => ({ matches: query === '(orientation: portrait)' && portrait }));
  vi.stubGlobal('window', { electron: { platform }, matchMedia });
  expect(isPortraitTablet()).toBe(expected);
  if (platform !== IPAD_PLATFORM) expect(matchMedia).not.toHaveBeenCalled();
});

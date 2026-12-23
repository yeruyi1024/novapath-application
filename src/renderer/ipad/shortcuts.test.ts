import { afterEach, expect, test, vi } from 'vitest';

import { ShortcutAction } from '../config';
import { IPAD_PLATFORM } from './platform';
import { supportsShortcut } from './shortcuts';

afterEach(() => vi.unstubAllGlobals());

test('only offers shortcuts that can run inside the iPad renderer', () => {
  vi.stubGlobal('window', { electron: { platform: IPAD_PLATFORM } });
  expect(supportsShortcut(ShortcutAction.SendMessage)).toBe(true);
  expect(supportsShortcut(ShortcutAction.NextAgent)).toBe(true);
  expect(supportsShortcut(ShortcutAction.OpenSettingsShortcuts)).toBe(true);
  expect(supportsShortcut(ShortcutAction.OpenSettingsModel)).toBe(false);
  expect(supportsShortcut(ShortcutAction.OpenSkills)).toBe(true);
  expect(supportsShortcut(ShortcutAction.OpenScheduledTasks)).toBe(true);
  expect(supportsShortcut(ShortcutAction.VoiceInput)).toBe(false);
  vi.stubGlobal('window', { electron: { platform: 'darwin' } });
  expect(supportsShortcut(ShortcutAction.VoiceInput)).toBe(true);
  expect(supportsShortcut(ShortcutAction.OpenSettingsModel)).toBe(true);
});

import { ShortcutAction as Action } from '../config';
import { supportsDesktopTools } from './platform';

const desktopOnly = new Set<string>([
  Action.VoiceInput, Action.OpenScheduledTasks, Action.OpenKits, Action.OpenSkills, Action.OpenMcp,
  Action.OpenSettingsDesktopCompanion, Action.OpenSettingsAgentEngine, Action.OpenSettingsModel,
  Action.OpenSettingsIm, Action.OpenSettingsBrowser, Action.OpenSettingsEmail, Action.OpenSettingsMemory,
  Action.OpenSettingsDreaming, Action.OpenSettingsPlugins,
]);

export function supportsShortcut(action: string) {
  return supportsDesktopTools() || (Object.values(Action).some(key => key === action) && !desktopOnly.has(action));
}

import { describe, expect, test } from 'vitest';

import { i18nService } from '../../services/i18n';
import { MainView } from '../../types/navigation';
import { getSkillTabs, SkillTab } from '../skills/skillTabs';
import { getDirectoryLabel, getVisibleSections, SECTION_VIEWS } from './sections';

describe('capability navigation', () => {
  test.each([
    { kits: false, mcp: false, zh: '技能', en: 'Skills' },
    { kits: true, mcp: false, zh: '套件·技能', en: 'Kits · Skills' },
    { kits: false, mcp: true, zh: '技能·连接器', en: 'Skills · Connectors' },
    { kits: true, mcp: true, zh: '套件·技能·连接器', en: 'Kits · Skills · Connectors' },
  ])('uses the same visible order for labels and destinations (kits=$kits, mcp=$mcp)', features => {
    const sections = getVisibleSections(features);
    const views = sections.map(section => SECTION_VIEWS[section]);
    expect(views[0]).toBe(features.kits ? MainView.Kits : MainView.Skills);
    expect(views.includes(MainView.Connectors)).toBe(features.mcp);
    const previous = i18nService.getLanguage();
    try {
      for (const language of ['zh', 'en'] as const) {
        i18nService.setLanguage(language, { persist: false });
        expect(getDirectoryLabel(key => i18nService.t(key), sections)).toBe(features[language]);
      }
    } finally {
      i18nService.setLanguage(previous, { persist: false });
    }
  });

  test('keeps both local skill tabs when the marketplace is off', () => {
    expect(getSkillTabs(false)).toEqual([SkillTab.BuiltIn, SkillTab.Mine]);
    expect(getSkillTabs(true)).toEqual([SkillTab.Marketplace, SkillTab.BuiltIn, SkillTab.Mine]);
  });
});

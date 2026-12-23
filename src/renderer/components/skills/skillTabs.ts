import { DESKTOP_FEATURES } from '../../../shared/config/server';

export const SkillTab = {
  Mine: 'mine',
  Marketplace: 'marketplace',
  BuiltIn: 'builtIn',
} as const;
export type SkillTab = typeof SkillTab[keyof typeof SkillTab];

export function getSkillTabs(marketplaceEnabled: boolean): readonly SkillTab[] {
  return marketplaceEnabled
    ? [SkillTab.Marketplace, SkillTab.BuiltIn, SkillTab.Mine]
    : [SkillTab.BuiltIn, SkillTab.Mine];
}

export const SKILL_TAB_ORDER = getSkillTabs(DESKTOP_FEATURES.skills);

export const SKILL_TAB_LABEL_KEYS: Record<SkillTab, string> = {
  [SkillTab.Mine]: 'skillGroupMine',
  [SkillTab.Marketplace]: 'skillMarketplace',
  [SkillTab.BuiltIn]: 'skillGroupBuiltIn',
};

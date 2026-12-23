import { DESKTOP_FEATURES } from '../../../shared/config/server';
import { MainView } from '../../types/navigation';

/**
 * Kits, skills and connectors share a directory; their managers stay independent.
 */
export const SkillsConnectorsSection = {
  Kits: 'kits',
  Skills: 'skills',
  Connectors: 'connectors',
} as const;
export type SkillsConnectorsSection = typeof SkillsConnectorsSection[keyof typeof SkillsConnectorsSection];

export const SECTION_VIEWS = {
  [SkillsConnectorsSection.Kits]: MainView.Kits,
  [SkillsConnectorsSection.Skills]: MainView.Skills,
  [SkillsConnectorsSection.Connectors]: MainView.Connectors,
} as const;

// Skills always has a local library, even when its marketplace is disabled.
export function getVisibleSections(features: Pick<typeof DESKTOP_FEATURES, 'kits' | 'mcp'>): SkillsConnectorsSection[] {
  return [
    ...(features.kits ? [SkillsConnectorsSection.Kits] : []),
    SkillsConnectorsSection.Skills,
    ...(features.mcp ? [SkillsConnectorsSection.Connectors] : []),
  ];
}

export const SKILLS_CONNECTORS_SECTION_ORDER = getVisibleSections(DESKTOP_FEATURES);

export const SKILLS_CONNECTORS_SECTION_LABEL_KEYS: Record<SkillsConnectorsSection, string> = {
  [SkillsConnectorsSection.Kits]: 'kits',
  [SkillsConnectorsSection.Skills]: 'skills',
  [SkillsConnectorsSection.Connectors]: 'connectors',
};

export function getDirectoryLabel(translate: (key: string) => string, sections = SKILLS_CONNECTORS_SECTION_ORDER): string {
  return sections.map(section => translate(SKILLS_CONNECTORS_SECTION_LABEL_KEYS[section]))
    .join(translate('capabilityNameSeparator'));
}

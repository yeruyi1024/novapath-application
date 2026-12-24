import { CoreSkillId as Id } from '@shared/skills/constants';

import config from '../../../SKILLs/skills.config.json';

const documents = import.meta.glob<string>('../../../SKILLs/*/SKILL.md', {
  query: '?raw', import: 'default', eager: true,
});

// Keep the desktop catalog and metadata. Only request formats that the local writers can render.
const instructions: Record<Id, string | null> = {
  [Id.Docx]: 'Write a complete Word document in Markdown, starting with a # title. Use ## section headings and readable paragraphs.',
  [Id.Xlsx]: 'Produce an Excel worksheet. Start with a # title and one Markdown pipe table with header and data. Use plain numbers for numeric cells. No formulas, code or commentary.',
  [Id.Pptx]: 'Write a complete slide deck. Use a # deck title and a ## heading for every slide followed by concise bullet points. Limit each slide to five points. Do not output a script.',
  [Id.Pdf]: 'Write a print-ready PDF document as Markdown, starting with a # title. Use ## headings, short paragraphs and lists.',
  [Id.SkillCreator]: 'Create a reusable prompt-only skill. If requirements are missing, ask for them. Otherwise return only SKILL.md with YAML frontmatter delimited by --- lines, name and description strings, and the complete instruction body. No executable tools or scripts.',
  [Id.FrontendDesign]: [documents['../../../SKILLs/frontend-design/SKILL.md']?.replace(/^---[\s\S]*?\n---\s*/, ''),
    'For page creation or revision, return one complete offline HTML document in a single html code fence. Include a short title in the user’s language, viewport, inline CSS and vanilla JS. No CDN, network, external assets, framework imports or build step. Use inline SVG if needed. Include all changes in the full document. Ask a question instead if necessary.',
  ].join('\n\n'),
  [Id.ImageProcessing]: '',
  [Id.WebSearch]: null,
  [Id.Email]: null,
};

export const exportIds = new Set<string>([Id.Docx, Id.Xlsx, Id.Pptx, Id.Pdf, Id.SkillCreator, Id.FrontendDesign]);
export const guidance = 'The iPad client saves the output locally. Reply in the user’s language. Do not invent paths or say a file has already been saved. If the task requires unavailable source data, ask for it instead of inventing it.';

export function builtins(parse: (bytes: Uint8Array, zip: boolean, id: string) => import('../types/skill').Skill) {
  return Object.values(Id)
    .filter(id => config.defaults[id].enabled && instructions[id] != null)
    .sort((a, b) => config.defaults[a].order - config.defaults[b].order)
    .map(id => {
      const source = documents['../../../SKILLs/' + id + '/SKILL.md'];
      const skill = parse(new TextEncoder().encode(source), false, id);
      return { ...skill, isOfficial: true, isBuiltIn: true, canDisable: !config.defaults[id].alwaysEnabled,
        prompt: instructions[id]!, version: source.match(/^version:\s*(.+)$/m)?.[1] };
    });
}

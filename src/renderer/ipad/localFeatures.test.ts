import { LibraryCategory, LibraryItemKind } from '@shared/library/constants';
import { OpenClawProviderId } from '@shared/providers/constants';
import { strToU8, zipSync } from 'fflate';
import { afterEach, expect, test, vi } from 'vitest';

import { PayloadKind, ScheduleKind, SessionTarget, TaskStatus, WakeMode } from '../../scheduledTask/constants';
import { groupLibraryItemsByDateAndSession } from '../components/library/libraryDateGrouping';
import { validateLibraryTaskGroups, validateLibraryTaskItems } from '../components/library/libraryTaskGridValidation';
import { LibraryWindowRefreshStatus, validateLibraryLocalPage } from '../components/library/libraryWindowRefresh';
import { sessions, switchAccount } from './chat';
import { library, selectLibrary } from './library';
import { createSchedules, nextTime } from './schedules';
import { importSkill, readSkill, selectedSkills, selectSkills, skills } from './skills';

vi.mock('../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

const model = OpenClawProviderId.NovapathServer + '/sample';

function setup() {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value) };
  const entries = Array.from({ length: 30 }, (_, i) => ({
    itemId: String(i), name: 'Report-' + i + (i ? '.docx' : '.pptx'), path: '/Workspace/' + i, size: 120, modified: i,
  }));
  const postMessage = vi.fn(async ({ action }: { action: string; payload?: unknown }) => {
    if (action === 'listWorkspace') return { success: true, entries };
    if (action === 'chat') return 'ok';
    if (action === 'load') return [];
    return true;
  });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  return { storage, postMessage, entries };
}

afterEach(async () => {
  vi.useRealTimers();
  await switchAccount(false);
  selectSkills();
  selectLibrary();
  vi.unstubAllGlobals();
});

test('iPad shows all nine local files by modification day, including files beyond the first three', async () => {
  const { entries } = setup();
  entries.length = 9;
  entries.forEach((entry, i) => {
    entry.modified = new Date(2026, 11, i < 4 ? 22 : 23, 17, i).getTime();
    if (i >= 6) entry.name = i + '.png';
  });
  selectLibrary('first');
  const { data } = await library.listLocal();
  expect(data.hasMore).toBe(false);
  expect(data.list[0].latestSession.updatedAt).toBe(entries[8].modified);
  const days = groupLibraryItemsByDateAndSession(data.list, item => item.sortTime, item => item.latestSession.sessionId);
  expect(days.map(day => day.dateKey)).toEqual(['2026-12-23', '2026-12-22']);
  expect(days.map(day => day.sessionBuckets[0].items.map(item => item.itemId))).toEqual([
    ['8', '7', '6', '5', '4'], ['3', '2', '1', '0'],
  ]);
  const slides = await library.listLocal({ category: LibraryCategory.Slides });
  expect(slides.data.list).toEqual([data.list[8]]);
});

test('the desktop list and grid validators accept paged iPad files and account-specific favorites', async () => {
  setup();
  selectLibrary('first');
  const first = await library.listLocal({ pageSize: 10 });
  expect(validateLibraryLocalPage(first.data, { pageSize: 10 }).status).toBe(LibraryWindowRefreshStatus.Success);
  const next = await library.listLocal({ pageSize: 10, cursor: first.data.nextCursor });
  expect(next.data.list[0].itemId).toBe('19');
  const groups = validateLibraryTaskGroups((await library.listLocalTaskGroups()).data, {});
  const options = { sessionId: groups.groups[0].session.sessionId, pageSize: 4 };
  const result = await library.listLocalTaskItems(options);
  expect(result.success && validateLibraryTaskItems(result.data, options).items).toHaveLength(4);
  expect((await library.listLocal({ category: LibraryCategory.Slides, keyword: 'report' })).data.list).toHaveLength(1);
  await library.setFavorite({ ownerScope: 'first', itemId: '1', itemKind: LibraryItemKind.LocalArtifact, favorite: true });
  expect((await library.listLocal({ favoritesOnly: true })).data.list).toHaveLength(1);
  selectLibrary('other');
  expect((await library.listLocal({ favoritesOnly: true })).data.list).toHaveLength(0);
});

test('imports only a prompt descriptor, applies it to the selected turn and respects disable, delete and account changes', async () => {
  const { postMessage } = setup();
  const content = '---\nname: Custom\ndescription: local test\n---\nunique-instructions';
  const archive = zipSync({ 'demo/SKILL.md': strToU8(content), 'demo/bin/run': strToU8('never run') });
  expect(readSkill(archive, true).prompt).toEqual('unique-instructions');
  expect(() => readSkill(strToU8('no frontmatter'), false)).toThrow();
  selectSkills('first');
  await importSkill(new File([content], 'SKILL.md'));
  const id = (await skills.list()).skills.find(skill => !skill.isBuiltIn)!.id;
  await switchAccount(true);
  const result = await sessions.startSession({ prompt: 'hello', modelOverride: model, activeSkillIds: [id] });
  await vi.waitFor(() => expect(postMessage.mock.calls.some(([call]) => call.action === 'chat')).toBe(true));
  const sent = postMessage.mock.calls.find(([call]) => call.action === 'chat');
  expect(JSON.stringify(sent)).toContain('unique-instructions');
  expect(result.session?.messages[0].content).toBe('hello');
  selectSkills('other');
  expect(selectedSkills([id])).toBeNull();
  selectSkills('first');
  await skills.setEnabled({ id, enabled: false });
  expect(selectedSkills([id])).toBeNull();
  await skills.setEnabled({ id, enabled: true });
  expect(selectedSkills([id])).toContain('unique-instructions');
  expect((await skills.delete(id)).success).toBe(true);
  expect(selectedSkills([id])).toBeNull();
});

test('runs overdue tasks once, honors timezone and records completion, stop and follow-up', async () => {
  const { storage } = setup();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  expect(nextTime({ kind: ScheduleKind.Cron, expr: '0 9 * * *', tz: 'Asia/Shanghai' }, Date.now()))
    .toBe(Date.parse('2026-01-01T01:00:00Z'));
  const start = vi.fn(async () => ({ sessionId: 'sid' }));
  const runner = { start, busy: () => false, stop: async () => ({ success: true }), remove: async () => true };
  const scheduler = createSchedules(storage, runner);
  scheduler.select('one');
  const { api } = scheduler;
  const created = await api.create({ name: 'task', description: '', enabled: true, sessionTarget: SessionTarget.Isolated,
    wakeMode: WakeMode.Now, payload: { kind: PayloadKind.AgentTurn, model, message: 'test' },
    schedule: { kind: ScheduleKind.Every, everyMs: 60000 } });
  const id = created.task!.id;
  await api.update(id, { name: 'renamed' });
  await api.toggle(id, false);
  vi.advanceTimersByTime(120000);
  await scheduler.tick();
  expect(start).not.toHaveBeenCalled();
  await api.toggle(id, true);
  vi.advanceTimersByTime(180000);
  await scheduler.tick();
  await scheduler.tick();
  expect(start).toHaveBeenCalledTimes(1);
  scheduler.finish('sid', 'done');
  const run = (await api.listRuns(id)).runs[0];
  expect(run).toMatchObject({ taskName: 'renamed', status: TaskStatus.Success, summary: 'done' });
  expect((await api.runFollowUp({ runId: run.id }))?.sessionId).toBe('sid');
  await api.runManually(id);
  await api.stop(id);
  scheduler.finish('sid');
  expect((await api.listAllRuns()).runs[0].status).toBe(TaskStatus.Stopped);
  scheduler.select('two');
  expect((await api.list()).tasks).toHaveLength(0);
  scheduler.select('one');
  expect((await api.countRuns(id)).count).toBe(2);
  await api.delete(id);
  expect((await api.list()).tasks).toHaveLength(0);
});

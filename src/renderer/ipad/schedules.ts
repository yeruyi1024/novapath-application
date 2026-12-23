import { OpenClawProviderId } from '@shared/providers/constants';
import { Cron } from 'croner';

import { DeliveryMode, PayloadKind, ScheduleKind, TaskStatus } from '../../scheduledTask/constants';
import { createRunFilter } from '../../scheduledTask/runFilter';
import type {
  RunFilter, Schedule, ScheduledTask, ScheduledTaskInput, ScheduledTaskRunEvent,
  ScheduledTaskRunWithName, ScheduledTaskStatusEvent,
} from '../../scheduledTask/types';
import { channel } from './native';

export function nextTime(schedule: Schedule, now: number): number | null {
  if (schedule.kind === ScheduleKind.At) {
    const at = Date.parse(schedule.at);
    if (!Number.isFinite(at)) throw new RangeError();
    return at > now ? at : null;
  }
  if (schedule.kind === ScheduleKind.Every) {
    const anchor = schedule.anchorMs ?? now;
    if (!(schedule.everyMs > 0)) throw new RangeError();
    return anchor > now ? anchor : anchor + (Math.floor((now - anchor) / schedule.everyMs) + 1) * schedule.everyMs;
  }
  if (schedule.expr.trim().split(/\s+/).length !== 5) throw new RangeError();
  return new Cron(schedule.expr, { timezone: schedule.tz || undefined }).nextRun(new Date(now))?.getTime() ?? null;
}

interface Data { tasks: ScheduledTask[]; runs: (ScheduledTaskRunWithName & { read?: boolean })[] }
interface Runner {
  busy: () => boolean;
  start: (task: ScheduledTask) => Promise<{ sessionId?: string; error?: string }>;
  stop: (sessionId: string) => Promise<{ success: boolean }>;
  remove: (taskId: string) => Promise<boolean>;
}

export function createSchedules(storage: Pick<Storage, 'getItem' | 'setItem'>, runner: Runner) {
  let key = '';
  let data: Data = { tasks: [], runs: [] };
  let running: ScheduledTaskRunWithName | undefined;
  let stopping = false;
  const status = channel<ScheduledTaskStatusEvent>();
  const runs = channel<ScheduledTaskRunEvent>();
  const refresh = channel<void>();
  const save = (next: Data) => {
    if (!key) throw new Error('No active account');
    storage.setItem(key, JSON.stringify(next));
    data = next;
  };
  const find = (id: string) => data.tasks.find(task => task.id === id);
  const put = (task: ScheduledTask, run?: ScheduledTaskRunWithName, remove = false) => {
    const tasks = data.tasks.filter(t => t.id !== task.id);
    if (!remove) tasks.unshift(task);
    save({ tasks, runs: run ? [run, ...data.runs.filter(r => r.id !== run.id)] : data.runs });
    status.emit({ taskId: task.id, state: task.state, enabled: task.enabled });
    if (run) runs.emit({ run });
    if (remove) refresh.emit();
  };
  const write = async (input: ScheduledTaskInput, old?: ScheduledTask) => {
    const owner = key;
    const { i18nService } = await import('../services/i18n');
    if (!key || key !== owner || (old && (find(old.id) !== old || old.state.runningAtMs))) return { success: false };
    if (input.payload.kind !== PayloadKind.AgentTurn || !input.payload.model?.startsWith(OpenClawProviderId.NovapathServer + '/')
      || input.payload.workingDirectory || (input.delivery && input.delivery.mode !== DeliveryMode.None)) {
      return { success: false, error: i18nService.t('ipadUnsupportedTool') };
    }
    const now = new Date().toISOString();
    let nextRunAtMs;
    try {
      nextRunAtMs = nextTime(input.schedule, Date.now());
      if (input.enabled && !nextRunAtMs) throw new RangeError();
    } catch {
      return { success: false, error: i18nService.t('ipadInvalidSchedule') };
    }
    const task: ScheduledTask = {
      ...input, id: old?.id ?? crypto.randomUUID(), agentId: input.agentId ?? null, sessionKey: null,
      delivery: { mode: DeliveryMode.None }, createdAt: old?.createdAt ?? now, updatedAt: now,
      state: { lastRunAtMs: null, lastStatus: null, lastError: null, lastDurationMs: null,
        runningAtMs: null, consecutiveErrors: 0, ...old?.state, nextRunAtMs: input.enabled ? nextRunAtMs : null },
    };
    put(task);
    return { success: true, task };
  };
  const finish = (sessionId: string | null, summary?: string, error?: string) => {
    if (!running || running.sessionId !== sessionId) return;
    const task = find(running.taskId);
    if (!task) return;
    const now = Date.now();
    const durationMs = now - Date.parse(running.startedAt);
    const outcome = stopping ? TaskStatus.Stopped : error ? TaskStatus.Error : TaskStatus.Success;
    const run = { ...running, status: outcome, finishedAt: new Date(now).toISOString(), durationMs,
      error: stopping ? null : error ?? null, summary: summary?.slice(0, 500) };
    const nextRunAtMs = task.enabled ? nextTime(task.schedule, now) : null;
    const remove = task.schedule.kind === ScheduleKind.At && task.schedule.deleteAfterRun
      && outcome === TaskStatus.Success && !nextRunAtMs;
    running = undefined;
    stopping = false;
    put({ ...task, enabled: Boolean(nextRunAtMs), state: {
      ...task.state, runningAtMs: null, lastRunAtMs: now - durationMs, lastStatus: outcome,
      lastDurationMs: durationMs, lastError: run.error, nextRunAtMs,
      consecutiveErrors: outcome === TaskStatus.Error ? task.state.consecutiveErrors + 1 : 0,
    } }, run, remove);
  };
  const runManually = async (id: string) => {
    const task = find(id);
    if (!task || running || runner.busy()) return { success: false };
    const now = Date.now();
    const run: ScheduledTaskRunWithName = { taskId: id, taskName: task.name, id: crypto.randomUUID(),
      status: TaskStatus.Running, startedAt: new Date(now).toISOString(), finishedAt: null,
      sessionId: null, sessionKey: null, durationMs: null, error: null };
    const started = { ...task, state: { ...task.state, runningAtMs: now } };
    put(started, run);
    running = run;
    const result = await runner.start(task).catch(() => ({ sessionId: undefined, error: undefined }));
    if (running !== run) return { success: false };
    if (!result.sessionId) {
      const { i18nService } = await import('../services/i18n');
      const error = result.error || i18nService.t('coworkErrorModelServiceUnavailable');
      if (running === run) finish(null, undefined, error);
      return { success: false, error };
    }
    running = { ...run, sessionId: result.sessionId };
    put(started, running);
    return { success: true };
  };
  const list = (id?: string, limit = 50, offset = 0, filter?: RunFilter) => ({
    success: true, runs: data.runs.filter(r => (!id || r.taskId === id) && (!filter?.runIds || filter.runIds.includes(r.id)))
      .filter(createRunFilter(filter)).slice(offset, offset + limit),
  });
  return {
    select(owner?: string) {
      const nextKey = owner ? 'ipad.schedules.' + owner : '';
      if (nextKey === key) return;
      running = undefined;
      stopping = false;
      key = nextKey;
      data = { tasks: [], runs: [] };
      const raw = key && storage.getItem(key);
      if (raw) {
        data = JSON.parse(raw);
        const interrupted = data.runs.find(run => run.status === TaskStatus.Running);
        if (interrupted) {
          running = interrupted;
          stopping = true;
          finish(interrupted.sessionId);
        }
      }
      refresh.emit();
    },
    finish,
    tick() {
      if (!key || running || runner.busy()) return;
      const due = data.tasks.find(t => t.enabled && t.state.nextRunAtMs && t.state.nextRunAtMs <= Date.now());
      if (due) return runManually(due.id);
    },
    api: {
      onStatusUpdate: status.subscribe, onRunUpdate: runs.subscribe, onRefresh: refresh.subscribe,
      list: async () => ({ success: true, ready: true, tasks: data.tasks }),
      get: async (id: string) => ({ success: Boolean(find(id)), task: find(id) }),
      create: (input: ScheduledTaskInput) => write(input),
      update: async (id: string, patch: Partial<ScheduledTaskInput>) => {
        const task = find(id);
        return task ? write({ ...task, ...patch }, task) : { success: false };
      },
      toggle: async (id: string, enabled: boolean) => {
        const task = find(id);
        return task ? write({ ...task, enabled }, task) : { success: false };
      },
      delete: async (id: string, options?: { deleteSessions?: boolean }) => {
        const task = find(id);
        if (!task || running?.taskId === id || (options?.deleteSessions && !await runner.remove(id))
          || find(id) !== task) return { success: false };
        save({ tasks: data.tasks.filter(t => t !== task), runs: data.runs.filter(r => r.taskId !== id) });
        return { success: true };
      },
      runManually,
      stop: async (id: string) => {
        if (!running?.sessionId || running.taskId !== id) return { success: false };
        stopping = true;
        return runner.stop(running.sessionId);
      },
      listRuns: async (id: string, limit?: number, offset?: number, filter?: RunFilter) => list(id, limit, offset, filter),
      listAllRuns: async (limit?: number, offset?: number, filter?: RunFilter) => list(undefined, limit, offset, filter),
      countRuns: async (id: string) => ({ success: true, count: data.runs.filter(r => r.taskId === id).length }),
      runFollowUp: async ({ runId }: { runId: string }) => {
        const run = data.runs.find(r => r.id === runId);
        return run?.sessionId ? { sessionId: run.sessionId, report: run.summary ?? undefined, submissionId: crypto.randomUUID() } : null;
      },
      runNotices: async (readIds = []) => {
        if (key && readIds.length) {
          save({ ...data, runs: data.runs.map(run => readIds.includes(run.id) && run.status !== TaskStatus.Running
            ? { ...run, read: true } : run) });
        }
        return data.runs.filter(run => !run.read && run.status !== TaskStatus.Stopped && find(run.taskId))
          .map(({ id, taskId, status }) => ({ id, taskId, status, deliveryFailed: false }));
      },
      listChannels: async () => ({ success: true, channels: [] }),
    } satisfies Partial<Window['electron']['scheduledTasks']>,
  };
}

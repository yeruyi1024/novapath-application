import type { ListWorkspaceDirectoryResponse } from '../../shared/artifactPreview/blankDocument';
import type { AvailableServerModelEntry } from '../services/auth';
import type { CoworkSession } from '../types/cowork';

type Auth = Window['electron']['auth'];
type Result<K extends keyof Auth> = Auth[K] extends (...args: never[]) => Promise<infer R> ? R : never;

interface Commands {
  restore: Result<'getUser'>;
  login: string | false;
  exchange: Result<'exchange'>;
  logout: boolean;
  open: boolean;
  listWorkspace: ListWorkspaceDirectoryResponse;
  shareDocument: boolean;
  saveExport: string;
  pagePreview: string;
  mediaThumbnail: string;
  media: { status: number; data: unknown };
  skillText: string;
  processImage: string;
  pickDocument: { success: boolean; path?: string; imported?: boolean };
  openDocument: boolean;
  models: AvailableServerModelEntry[];
  pricing: Result<'getPricingCatalog'>;
  quota: Result<'getQuota'>['quota'];
  summary: Result<'getProfileSummary'>['data'];
  chat: string | { text: string; usage?: import('./telemetry').ChatUsage };
  load: CoworkSession[];
  save: boolean;
  stop: boolean;
  cancelLogin: boolean;
}

// Account changes and token refreshes must not overtake pending writes.
export const chatDelta = channel<{ streamId: string; delta: string; reasoning?: string }>();
export const expired = channel<void>();
export const documentActions = channel<string>();
let tail = Promise.resolve();
export function request<K extends keyof Commands>(action: K, payload?: unknown): Promise<Commands[K]> {
  const native = window as unknown as {
    webkit: { messageHandlers: { nova: { postMessage(data: unknown): Promise<Commands[K]> } } };
  };
  const send = () => native.webkit.messageHandlers.nova.postMessage({ action, payload });
  if (action === 'stop' || action === 'cancelLogin' || action === 'open') return send();
  const result = tail.then(send).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'SESSION_EXPIRED') expired.emit();
    throw error;
  });
  tail = result.then(() => undefined, () => undefined);
  return result;
}

export function channel<T>() {
  const listeners = new Set<(event: T) => void>();
  return {
    subscribe(listener: (event: T) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    emit(event: T) { listeners.forEach(listener => listener(event)); },
  };
}

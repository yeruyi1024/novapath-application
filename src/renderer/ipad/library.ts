import {
  getLibraryArtifactTypeForExtension, getLibraryCategoryForExtension, LibraryArtifactType, LibraryAvailability,
  LibraryCategory, LibraryChangeReason, LibraryErrorCode, LibraryGridCursorKind, LibraryGridLimits,
  LibraryGridProtocol, LibraryItemKind, LibraryLimits, LibraryLocalProtocol, LibraryLocalSort, LibraryOrigin,
} from '@shared/library/constants';
import { getLibraryGridQueryKey } from '@shared/library/gridOrdering';
import { compareLibraryLocalItems, getLibraryLocalOrderKey } from '@shared/library/localOrdering';
import type { LibraryChangedPayload, LibraryLocalTaskFilters, LocalArtifactItem } from '@shared/library/types';

import { channel, request } from './native';

const changes = channel<LibraryChangedPayload>();
let key = '';
const sort = LibraryLocalSort.RecentTask;
const success = <T>(data: T) => ({ success: true as const, data });
const failure = async () => ({ success: false as const, code: LibraryErrorCode.NotAvailable,
  error: (await import('../services/i18n')).i18nService.t('libraryInvalidLocalData') });
const favorites = () => new Set<string>(JSON.parse(localStorage.getItem(key) ?? '[]'));

export function selectLibrary(owner?: string) {
  key = owner ? 'ipad.favorites.' + owner : '';
  changes.emit({ reason: LibraryChangeReason.Repair });
}

export function notifyLibraryChange() {
  changes.emit({ reason: LibraryChangeReason.Recorded });
}

export async function importDocument() {
  const result = await request('pickDocument');
  if (result.success) notifyLibraryChange();
  return result;
}

async function files(options: LibraryLocalTaskFilters = {}) {
  const owner = key;
  const result = await request('listWorkspace', {});
  const { i18nService } = await import('../services/i18n');
  if (!owner || owner !== key || !result.success) throw new Error('Workspace unavailable');
  const saved = favorites();
  const entries = result.entries as Array<typeof result.entries[number] & { itemId: string; modified: number; size: number }>;
  const latest = entries.reduce((time, entry) => Math.max(time, entry.modified), 0);
  const session = { sessionId: 'ipad-workspace', agentId: '', title: i18nService.t('ipadFiles'),
    updatedAt: latest, createdAt: latest, lastRelatedAt: latest };
  const items = entries.map((entry): LocalArtifactItem => {
    const extension = entry.name.match(/\.[^.]+$/)?.[0].toLowerCase() ?? '';
    return { itemKind: LibraryItemKind.LocalArtifact, itemId: entry.itemId, title: entry.name, filePath: entry.path,
      extension, category: getLibraryCategoryForExtension(extension) as LocalArtifactItem['category'],
      artifactType: getLibraryArtifactTypeForExtension(extension) ?? LibraryArtifactType.Document,
      sizeBytes: entry.size, fileMtimeMs: entry.modified, createdAt: entry.modified, sortTime: entry.modified,
      origin: LibraryOrigin.Manual, availability: LibraryAvailability.Available,
      relatedSessionCount: 1, latestSession: session, isFavorite: saved.has(entry.itemId) };
  }).filter(item => (!options.favoritesOnly || item.isFavorite)
    && (!options.category || options.category === LibraryCategory.All || item.category === options.category)
    && item.title.toLowerCase().includes(options.keyword?.trim().toLowerCase() ?? '')).sort(compareLibraryLocalItems);
  return { items, session, counts: { total: items.length, available: items.length, missing: 0 } };
}

const encode = (value: object) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function page(items: LocalArtifactItem[], cursor: string | undefined, limit: number, filters?: LibraryLocalTaskFilters) {
  const token = (item: LocalArtifactItem) => encode(filters ? {
    kind: LibraryGridCursorKind.TaskItems, version: LibraryGridProtocol.Version, queryKey: getLibraryGridQueryKey(filters),
    sort, sessionId: item.latestSession.sessionId, itemId: item.itemId, artifactSortTime: item.sortTime,
  } : { ...getLibraryLocalOrderKey(item), version: LibraryLocalProtocol.Version, sort });
  const start = cursor ? items.findIndex(item => token(item) === cursor) + 1 : 0;
  if (cursor && !start) throw new Error('Stale file cursor');
  const list = items.slice(start, start + limit);
  const next = start + list.length < items.length ? token(list[list.length - 1]) : undefined;
  return { list, next };
}

export const library = {
  onChanged: changes.subscribe,
  async listLocal(options = {}) {
    const { items, counts } = await files(options);
    const { list, next } = page(items, options.cursor, options.pageSize ?? LibraryLimits.DefaultPageSize);
    return success({ protocolVersion: LibraryLocalProtocol.Version, sort, counts, list, nextCursor: next, hasMore: !!next } as const);
  },
  async listLocalTaskGroups(options = {}) {
    const { items, counts, session } = await files(options);
    const groups = items.length ? [{ session, matchedFileCount: items.length,
      previewItems: items.slice(0, LibraryGridLimits.PreviewCount) }] : [];
    return success({ protocolVersion: LibraryGridProtocol.Version, sort, counts, groups, hasMoreTasks: false } as const);
  },
  async listLocalTaskItems(options) {
    const { items, session } = await files(options);
    if (options.sessionId !== session.sessionId) return failure();
    const { list, next } = page(items, options.itemCursor, options.pageSize ?? LibraryGridLimits.ItemPageSize, options);
    return success({ protocolVersion: LibraryGridProtocol.Version, sort, session, matchedFileCount: items.length,
      items: list, hasMoreItems: !!next, nextItemCursor: next } as const);
  },
  async getLocalItems({ itemIds }) {
    const items = (await files()).items.filter(item => itemIds.includes(item.itemId));
    return success({ items, unavailableItemIds: itemIds.filter(id => !items.some(item => item.itemId === id)) });
  },
  async getLocalDetail(id) {
    const item = (await files()).items.find(row => row.itemId === id);
    return item ? success({ item, sessions: [] }) : failure();
  },
  async setFavorite({ itemId, favorite }) {
    if (!key) return failure();
    const saved = favorites();
    if (favorite) saved.add(itemId);
    else saved.delete(itemId);
    localStorage.setItem(key, JSON.stringify([...saved]));
    changes.emit({ reason: LibraryChangeReason.Favorite, itemIds: [itemId] });
    return success({ favorite });
  },
  async openLocal(id) {
    const item = (await files()).items.find(row => row.itemId === id);
    return item && await request('shareDocument', item.filePath) ? success(null) : failure();
  },
} satisfies Partial<Window['electron']['library']>;

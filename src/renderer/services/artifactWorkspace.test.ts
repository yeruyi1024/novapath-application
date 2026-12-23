import { afterEach, describe, expect, test, vi } from 'vitest';

import { BlankDocumentKind } from '../../shared/artifactPreview/blankDocument';
import {
  ArtifactBrowserWindowOpenDisposition,
  type ArtifactBrowserWindowOpenEvent,
} from '../../shared/artifactPreview/constants';
import {
  CoworkArtifactScope,
  createBlankWorkspaceDocument,
  listWorkspaceDirectory,
  pickLocalFileForPreview,
  probeWorkspaceGitStatus,
  subscribeArtifactBrowserWindowOpen,
  subscribeWorkspaceFileAdded,
} from './artifactWorkspace';

describe('workspace requests before and after the first message', () => {
  afterEach(() => vi.unstubAllGlobals());

  test.each([CoworkArtifactScope.Home, 'saved-session', undefined])('routes scope %s', async sessionId => {
    const artifact = {
      listWorkspaceDirectory: vi.fn(),
      createBlankDocument: vi.fn().mockResolvedValue({ success: true }),
      probeGitWorkspace: vi.fn(),
    };
    vi.stubGlobal('window', { electron: { artifact } });
    const cwd = '/selected/project';
    const source = { sessionId, cwd };
    const target = sessionId === CoworkArtifactScope.Home ? { cwd } : source;
    const listing = { targetPath: cwd + '/docs', includeHidden: true };
    const document = { kind: BlankDocumentKind.Word, baseName: 'Draft' };
    await listWorkspaceDirectory({ ...source, ...listing });
    await createBlankWorkspaceDocument({ ...source, ...document });
    await probeWorkspaceGitStatus(source);
    expect(artifact.listWorkspaceDirectory.mock.calls[0][0]).toStrictEqual({ ...target, ...listing });
    expect(artifact.createBlankDocument.mock.calls[0][0]).toStrictEqual({ ...target, ...document });
    expect(artifact.probeGitWorkspace.mock.calls[0][0]).toStrictEqual(target);
    expect(source.sessionId).toBe(sessionId);
  });

  test('refreshes files after creation or import, but not after cancellation or rejection', async () => {
    const createBlankDocument = vi.fn()
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValue({ success: true });
    const selectFile = vi.fn()
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({ success: true, path: '/existing.docx' })
      .mockResolvedValue({ success: true, path: '/Workspace/import.docx', imported: true });
    vi.stubGlobal('window', { electron: { artifact: { createBlankDocument }, dialog: { selectFile } } });
    const refresh = vi.fn();
    const unsubscribe = subscribeWorkspaceFileAdded(refresh);
    try {
      await createBlankWorkspaceDocument({ kind: BlankDocumentKind.Word });
      await pickLocalFileForPreview();
      await pickLocalFileForPreview();
      expect(refresh).not.toHaveBeenCalled();
      await createBlankWorkspaceDocument({ kind: BlankDocumentKind.Word });
      expect(refresh).toHaveBeenCalledTimes(1);
      await pickLocalFileForPreview();
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
    await pickLocalFileForPreview();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

describe('subscribeArtifactBrowserWindowOpen', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  test('multiplexes multiple tab subscribers onto a single IPC listener and unsubscribes cleanly', () => {
    let ipcCallback: ((event: ArtifactBrowserWindowOpenEvent) => void) | undefined;
    const unsubscribeIpc = vi.fn();
    const onBrowserWindowOpen = vi.fn((callback: (event: ArtifactBrowserWindowOpenEvent) => void) => {
      ipcCallback = callback;
      return unsubscribeIpc;
    });

    (globalThis as { window?: unknown }).window = {
      electron: {
        artifact: {
          onBrowserWindowOpen,
        },
      },
    };

    const listenerA = vi.fn();
    const listenerB = vi.fn();
    const offA = subscribeArtifactBrowserWindowOpen(listenerA);
    const offB = subscribeArtifactBrowserWindowOpen(listenerB);

    expect(onBrowserWindowOpen).toHaveBeenCalledTimes(1);

    const payload: ArtifactBrowserWindowOpenEvent = {
      webContentsId: 9,
      url: 'https://www.baidu.com/s?wd=test',
      disposition: ArtifactBrowserWindowOpenDisposition.ForegroundTab,
      referrer: 'https://www.baidu.com/',
    };
    ipcCallback?.(payload);

    expect(listenerA).toHaveBeenCalledWith(payload);
    expect(listenerB).toHaveBeenCalledWith(payload);

    offA();
    expect(unsubscribeIpc).not.toHaveBeenCalled();

    offB();
    expect(unsubscribeIpc).toHaveBeenCalledTimes(1);

    // Subscribing again re-registers the underlying IPC listener.
    const listenerC = vi.fn();
    const offC = subscribeArtifactBrowserWindowOpen(listenerC);
    expect(onBrowserWindowOpen).toHaveBeenCalledTimes(2);
    offC();
    expect(unsubscribeIpc).toHaveBeenCalledTimes(2);
  });
});

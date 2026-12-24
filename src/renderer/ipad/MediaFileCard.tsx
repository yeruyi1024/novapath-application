import { ChevronRightIcon, PhotoIcon, PlayCircleIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';

import { i18nService } from '../services/i18n';
import { request } from './native';

export default function MediaFileCard({ path }: { path: string }) {
  const [src, setSrc] = useState('');
  const video = /\.mp4$/i.test(path);
  useEffect(() => {
    let live = true;
    void request('mediaThumbnail', path).then(value => {
      if (live) setSrc(value);
    }).catch(() => { /* The native viewer can still open the original file. */ });
    return () => { live = false; };
  }, [path]);
  return (
    <button type="button" onClick={() => void window.electron.shell.openPath(path)}
      className="inline-flex w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-surface text-left text-foreground hover:bg-surface-raised">
      <span className="relative flex w-full items-center justify-center bg-surface-raised">
        {src && <img src={src} alt="" className="max-h-96 w-full object-contain" />}
        {video && <PlayCircleIcon className={src ? 'absolute h-12 w-12 rounded-full bg-black/40 text-white' : 'my-4 h-9 w-9 text-secondary'} />}
        {!video && !src && <PhotoIcon className="my-4 h-9 w-9 text-secondary" />}
      </span>
      <span className="flex w-full items-center gap-3 p-3">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{path.split('/').pop()}</span>
        <span className="shrink-0 text-xs text-secondary">{i18nService.t('artifactPreview')}</span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-secondary" />
      </span>
    </button>
  );
}

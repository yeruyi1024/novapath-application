import { ArrowPathIcon, ArrowsPointingInIcon, ArrowsPointingOutIcon, ShareIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';

import Modal from '../components/common/Modal';
import FileTypeIcon from '../components/icons/fileTypes/FileTypeIcon';
import { i18nService } from '../services/i18n';
import { request } from './native';

const t = (key: string) => i18nService.t(key);
const control = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface-raised active:bg-surface-raised';

export default function PagePreview({ path, close }: { path: string; close: () => void }) {
  const [url, setUrl] = useState('');
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = path.split('/').pop() || path;
  const ResizeIcon = expanded ? ArrowsPointingInIcon : ArrowsPointingOutIcon;

  useEffect(() => {
    let live = true;
    setUrl('');
    setFailed(false);
    void request('pagePreview', path).then(value => {
      if (live) setUrl(value);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [path, revision]);

  const share = async () => {
    if (!await request('shareDocument', path).catch(() => false)) {
      window.dispatchEvent(new CustomEvent('app:showToast', { detail: t('openFileFailed') }));
    }
  };

  return (
    <Modal onClose={close} onEscape={close}
      overlayClassName="fixed inset-0 z-[150] flex justify-end bg-black/30"
      className={`flex h-full min-w-0 flex-col border-l border-border bg-background shadow-modal ${expanded ? 'w-full' : 'w-[90%] landscape:w-[60%]'}`}>
      <div className="flex shrink-0 items-center gap-1 border-b border-border bg-surface px-3 py-1">
        <FileTypeIcon fileName={name} className="h-5 w-5 shrink-0" />
        <h2 className="min-w-0 flex-1 truncate px-2 text-sm font-medium text-foreground">{name}</h2>
        <button className={control} onClick={() => setRevision(value => value + 1)} aria-label={t('artifactRefresh')}><ArrowPathIcon className="h-5 w-5" /></button>
        <button className={control} onClick={() => void share()} aria-label={t('ipadPageShare')}><ShareIcon className="h-5 w-5" /></button>
        <button className={control} onClick={() => setExpanded(!expanded)} aria-label={t(expanded ? 'artifactBrowserRestorePanelWidth' : 'artifactBrowserExpandPanel')}><ResizeIcon className="h-5 w-5" /></button>
        <button className={control} onClick={close} aria-label={t('close')}><XMarkIcon className="h-5 w-5" /></button>
      </div>
      {url && !failed
        ? <iframe title={name} sandbox="allow-scripts" referrerPolicy="no-referrer" src={url}
          className="min-h-0 w-full flex-1 border-0 bg-white" onError={() => setFailed(true)} />
        : <p role="status" className="m-auto text-sm text-secondary">{t(failed ? 'openFileFailed' : 'loading')}</p>}
    </Modal>
  );
}

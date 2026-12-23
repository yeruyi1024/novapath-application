import { ArrowTopRightOnSquareIcon, EyeIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';

import Modal from '../components/common/Modal';
import FileTypeIcon from '../components/icons/fileTypes/FileTypeIcon';
import { i18nService } from '../services/i18n';
import { documentActions, request } from './native';

const t = (key: string) => i18nService.t(key);
const actionClass = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition-colors active:bg-surface-raised disabled:opacity-50';

export default function DocumentActions() {
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => documentActions.subscribe(file => {
    setFailed(false);
    setPath(file);
  }), []);

  if (!path) return null;
  const name = path.split('/').pop() || path;
  const close = () => setPath('');
  const open = async (external: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const success = external
        ? await request('shareDocument', path)
        : await request('openDocument', {
          path, back: t('back'), readOnly: t('ipadDocumentReadOnly'),
          scheme: getComputedStyle(document.documentElement).colorScheme,
        });
      if (success) close();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={close} onEscape={close} className="modal-content mx-4 w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-surface shadow-modal">
      <div className="flex items-center gap-3 px-5 py-4">
        <FileTypeIcon fileName={name} className="h-9 w-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="break-all text-base font-semibold text-foreground">{name}</h2>
          <p className="mt-1 text-sm text-secondary">{t('ipadDocumentReadOnly')}</p>
        </div>
        <button type="button" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface-raised" onClick={close} aria-label={t('close')}>
          <XMarkIcon className="h-5 w-5" />
        </button>
      </div>
      {failed && <p role="alert" className="px-5 pb-3 text-sm text-destructive">{t('openFileFailed')}</p>}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-4">
        <button type="button" disabled={busy} onClick={() => void open(true)}
          className={`${actionClass} bg-background hover:bg-surface-raised`}>
          <ArrowTopRightOnSquareIcon className="h-4 w-4 text-secondary" />
          {t('artifactOpenWithApp')}
        </button>
        <button type="button" disabled={busy} onClick={() => void open(false)}
          className={`${actionClass} bg-surface-raised hover:border-foreground/15`}>
          <EyeIcon className="h-4 w-4 text-secondary" />
          {t('artifactPreview')}
        </button>
      </div>
    </Modal>
  );
}

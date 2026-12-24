import { PaperClipIcon } from '@heroicons/react/24/outline';
import { useRef } from 'react';

import { i18nService } from '../services/i18n';
import type { DraftAttachment } from '../store/slices/coworkSlice';

export default function ImageAttachment({ disabled, add }: { disabled: boolean; add: (attachment: DraftAttachment) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const pick = (file?: File) => {
    if (!file) return;
    const fail = () => window.dispatchEvent(new CustomEvent('app:showToast', { detail: i18nService.t('ipadMediaLimit') }));
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
      fail();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!input.current) return;
      add({ name: file.name, path: 'inline:' + crypto.randomUUID(), mimeType: file.type,
        dataUrl: String(reader.result), isImage: true, byteSize: file.size });
    };
    reader.onerror = fail;
    reader.readAsDataURL(file);
  };
  return (
    <>
      <button type="button" disabled={disabled} aria-label={i18nService.t('ipadAddImage')} onClick={() => input.current?.click()}
        className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-surface-raised disabled:opacity-50">
        <PaperClipIcon className="h-5 w-5" />
      </button>
      <input ref={input} hidden type="file" accept="image/png,image/jpeg,image/webp"
        onChange={event => { pick(event.target.files?.[0]); event.target.value = ''; }} />
    </>
  );
}

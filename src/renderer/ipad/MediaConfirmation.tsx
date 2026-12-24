import { MediaType } from '@shared/media/defaultPolicy';
import { useEffect, useRef, useState } from 'react';

import Modal from '../components/common/Modal';
import { i18nService } from '../services/i18n';
import type { MediaModel } from '../types/mediaGeneration';
import { closeMediaDialog, fixedVideoTier, media, type MediaDialog, mediaDialog, videoOptions } from './media';

const t = (key: string) => i18nService.t(key);
const field = 'min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground';
const label = 'flex min-w-0 flex-col gap-1.5 text-sm text-secondary';

function Options({ dialog, close }: { dialog: MediaDialog; close: () => void }) {
  const [models, setModels] = useState<MediaModel[]>();
  const [model, setModel] = useState(dialog.modelId ?? '');
  const [prompt, setPrompt] = useState(dialog.prompt);
  const [ratio, setRatio] = useState('');
  const [duration, setDuration] = useState('');
  const [resolution, setResolution] = useState('');
  const [reference, setReference] = useState(dialog.reference ?? '');
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const video = dialog.type === MediaType.Video;
  const tier = video && fixedVideoTier(model);
  const seconds = duration || (tier ? '2' : '');
  const minimum = tier ? 2 : 1;
  const maximum = tier ? 45 : 60;
  const selected = models?.find(row => row.modelId === model);

  useEffect(() => {
    let live = true;
    void media.getModels(dialog.type).then(result => {
      if (!live) return;
      const rows = (result.models ?? []) as MediaModel[];
      setModels(rows);
      if (!rows.some(row => row.modelId === dialog.modelId)) setModel('');
    });
    return () => { live = false; };
  }, [dialog]);

  const onFile = (file?: File) => {
    setInvalid(Boolean(file));
    setReference('');
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (input.current?.files?.[0] !== file) return;
      setReference(String(reader.result));
      setInvalid(false);
    };
    reader.readAsDataURL(file);
  };

  const submit = () => {
    if (!selected || !prompt.trim() || invalid) return;
    dialog.resolve({ mediaType: dialog.type, model, prompt: prompt.trim(), params: {
      ...(video ? videoOptions(model, ratio, seconds, resolution) : { n: 1, ...(ratio && { aspectRatio: ratio }) }),
      ...(reference && (video ? { firstFrame: reference } : { images: [reference] })),
    } });
  };

  return (
    <Modal onClose={close} onEscape={close} className="modal-content mx-4 max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl border border-border bg-surface shadow-modal">
      <h2 className="border-b border-border px-5 py-4 text-base font-semibold text-foreground">
        {t(video ? 'mediaVideoGenerationMenuItem' : 'mediaImageGenerationMenuItem')}
      </h2>
      <div className="space-y-3 px-5 py-4">
        <textarea className={field} rows={3} value={prompt} aria-label={t('ipadMediaPrompt')} onChange={event => setPrompt(event.target.value)} />
        <select className={field} value={model} aria-label={t('mediaModelPicker')} onChange={event => setModel(event.target.value)}>
          <option value="">{t(!models ? 'mediaLoadingModels' : models.length ? 'mediaModelPicker' : 'mediaNoModels')}</option>
          {models?.map(row => <option key={row.modelId} value={row.modelId}>{row.displayName || row.modelId}</option>)}
        </select>
        <div className="flex gap-3">
          <label className={label}>{t('ipadMediaRatio')}
            <select className={field} value={ratio} onChange={event => setRatio(event.target.value)}>
              <option value="">{t('mediaAuto')}</option>
              {['1:1', '16:9', '9:16', '4:3', '3:4'].map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          {video && <>
            <label className={label}>{t('ipadMediaDuration')}
              <input className={field} type="number" min={minimum} max={maximum} placeholder={tier ? '2' : t('mediaAuto')} value={duration} onChange={event => setDuration(event.target.value)} />
            </label>
            <label className={label}>{t('ipadMediaResolution')}
              <select className={field} disabled={Boolean(tier)} value={tier || resolution} onChange={event => setResolution(event.target.value)}>
                <option value="">{t('mediaAuto')}</option>
                {['480p', '720p', '1080p'].map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
          </>}
        </div>
        <label className={label}>{t(video ? 'ipadMediaFrame' : 'ipadMediaRef')}
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => onFile(event.target.files?.[0])} />
        </label>
        {invalid && <p className="text-xs text-secondary">{t('ipadMediaLimit')}</p>}
        {reference && <img className="max-h-24 rounded-lg" alt={t('ipadMediaRef')} src={reference} />}
        {reference && <button className="text-sm text-secondary" onClick={() => {
          if (input.current) input.current.value = '';
          onFile();
        }}>{t('delete')}</button>}
        {tier && <p className="text-sm text-secondary">{tier} · {seconds} s · {t('ipadMediaMuted')}</p>}
        <p className="text-sm text-secondary">{selected?.pricingDescription} {t('ipadMediaBilling')}</p>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
        <button className="min-h-11 rounded-lg border border-border px-4 text-sm text-foreground" onClick={close}>{t('cancel')}</button>
        <button className="min-h-11 rounded-lg bg-foreground px-4 text-sm text-background disabled:opacity-40"
          disabled={!selected || !prompt.trim() || invalid || Boolean(seconds && (!Number.isInteger(+seconds) || +seconds < minimum || +seconds > maximum))}
          onClick={submit}>{t('ipadMediaStart')}</button>
      </div>
    </Modal>
  );
}

export default function MediaConfirmation() {
  const [dialog, setDialog] = useState<MediaDialog>();
  useEffect(() => {
    const unsubscribe = mediaDialog.subscribe(setDialog);
    return () => { unsubscribe(); closeMediaDialog(); };
  }, []);
  if (!dialog) return null;
  return <Options dialog={dialog} close={() => dialog.resolve()} />;
}

import { i18nService } from './i18n';

export async function openAccountPage(url: string, onOpened: () => void): Promise<void> {
  try {
    const result = await window.electron.shell.openExternal(url);
    if (result.success) {
      onOpened();
      return;
    }
  } catch (error) {
    console.warn('[AccountPage] Failed to open browser', error);
  }
  window.dispatchEvent(new CustomEvent('app:showToast', {
    detail: i18nService.t('accountPageOpenFailed'),
  }));
}

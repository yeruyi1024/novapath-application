import serviceSettings from '../../../shared/config/services.json';
export const NimDownloadPlatform = {
  Android: 'android',
  Ios: 'ios',
} as const;

export type NimDownloadPlatform = typeof NimDownloadPlatform[keyof typeof NimDownloadPlatform];

export const NimDownloadQrImage = {
  [NimDownloadPlatform.Android]: `${serviceSettings.integrationOrigins.yx_web_nosdn_netease_im}/common/e093fd33c08db9ef2bd5d9764725effb/image.png`,
  [NimDownloadPlatform.Ios]: `${serviceSettings.integrationOrigins.yx_web_nosdn_netease_im}/common/41ae96122f6810e37d421c2ddf4d8372/yunxin-im.png`,
} as const;

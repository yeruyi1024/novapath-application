import { CDN_HOSTS } from '../config/server';

// Public CDN origins used by the expert configuration publisher (Luna NOS).
const EXPERT_CDN_HOSTS = new Set<string>([CDN_HOSTS.shared, CDN_HOSTS.common]);

export function isExpertAssetUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && EXPERT_CDN_HOSTS.has(url.hostname)
      && !url.port && !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

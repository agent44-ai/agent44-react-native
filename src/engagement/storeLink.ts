import type { Agent44Client } from '../client';
import { isAllowedStoreLink, openExternal } from '../core/links';
import { sdkLog } from '../core/log';

/**
 * Where an update's "Update now" sends the user:
 *
 * 1. the store link the message carries (`store_url`), when it's `https://`;
 * 2. on Android, Google Play's page for the package name;
 * 3. on iOS, the App Store page Apple's public lookup API finds for the bundle id.
 *
 * Resolves undefined when there's no store page. Rejects when Apple's lookup can't be
 * reached, so the caller can try again later.
 */
export async function resolveStoreLink(client: Agent44Client, storeUrl: string | undefined): Promise<string | undefined> {
  const link = storeUrl?.trim() ?? '';
  if (link !== '') {
    if (isAllowedStoreLink(link)) return link;
    sdkLog(`agent44: ignored the store link ${link}: only https:// links are opened. Looking for the app's store page instead.`);
  }
  const device = client.device;
  const bundleId = device.bundleId?.trim();
  if (!bundleId) return undefined;
  if (device.platform === 'android') return `https://play.google.com/store/apps/details?id=${encodeURIComponent(bundleId)}`;
  if (device.platform !== 'ios') return undefined;
  // The user's storefront first (an app can be missing from the US store), then the default.
  const country = region(device.locale);
  for (const c of country ? [country, undefined] : [undefined]) {
    const query = `bundleId=${encodeURIComponent(bundleId)}${c ? `&country=${c}` : ''}`;
    const json = await client.http.getPublicJson(`https://itunes.apple.com/lookup?${query}`);
    const results = json && typeof json === 'object' ? (json as { results?: unknown }).results : undefined;
    const app = Array.isArray(results) && results.length > 0 ? (results[0] as Record<string, unknown>) : undefined;
    if (!app || typeof app !== 'object') continue;
    const id = app.trackId;
    if (typeof id === 'number' && Number.isInteger(id)) return `https://apps.apple.com/app/id${id}`;
    const page = typeof app.trackViewUrl === 'string' ? app.trackViewUrl : undefined;
    if (page && isAllowedStoreLink(page)) return page;
  }
  return undefined;
}

/** `gb` from `en-GB` (or `tw` from `zh-Hant-TW`); undefined without a region. */
export function region(locale: string | undefined): string | undefined {
  if (!locale) return undefined;
  const parts = locale.split(/[-_]/);
  if (parts.length < 2) return undefined;
  const last = parts[parts.length - 1]!;
  return /^[A-Za-z]{2}$/.test(last) ? last.toLowerCase() : undefined;
}

/** Opens the app's store page. Resolves false when there's none or it couldn't be opened. */
export async function openStore(client: Agent44Client, storeUrl: string | undefined): Promise<boolean> {
  let target: string | undefined;
  try {
    target = await resolveStoreLink(client, storeUrl);
  } catch (e) {
    sdkLog(`agent44: finding the store page failed: ${String(e)}`);
  }
  return target !== undefined && (await openExternal(target));
}

import { Linking } from 'react-native';

import { Agent44ArgumentError } from './errors';
import { sdkLog } from './log';

const schemeFormat = /^[a-z][a-z0-9+.-]*$/;

interface ParsedLink {
  scheme: string;
  host: string;
  rest: string;
}

/** The scheme, host and the rest of `link`, without depending on a URL polyfill. */
export function parseLink(link: string): ParsedLink | undefined {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):(.*)$/s.exec(link.trim());
  if (!match) return undefined;
  const scheme = match[1]!.toLowerCase();
  const rest = match[2]!;
  let host = '';
  if (rest.startsWith('//')) {
    const authority = rest.slice(2).split(/[/?#]/, 1)[0] ?? '';
    host = authority.replace(/^[^@]*@/, '').replace(/:\d*$/, '');
  }
  return { scheme, host, rest };
}

/**
 * The schemes given to `Agent44.configure({ deepLinkSchemes })`, cleaned up: trimmed,
 * lowercased, without a trailing `:` or `://`, blanks dropped. Throws for one that isn't a URL scheme.
 */
export function parseDeepLinkSchemes(schemes: Iterable<string>): Set<string> {
  const result = new Set<string>();
  for (const given of schemes) {
    let scheme = given.trim().toLowerCase();
    if (scheme.endsWith('://')) scheme = scheme.slice(0, -3);
    else if (scheme.endsWith(':')) scheme = scheme.slice(0, -1);
    if (scheme === '') continue;
    if (!schemeFormat.test(scheme)) {
      throw new Agent44ArgumentError(`Not a URL scheme: "${given}". Pass the part before "://", like "myapp".`);
    }
    result.add(scheme);
  }
  return result;
}

/** A push campaign's link: `https://` with a host, or a deep link with one of the app's own schemes. */
export function isAllowedCampaignLink(link: string, schemes: Set<string>): boolean {
  const url = parseLink(link);
  if (!url) return false;
  if (url.scheme === 'https') return url.host !== '';
  return schemes.has(url.scheme);
}

/**
 * Links in what the SDK shows (messages, attachments, help content, updates): `https://`
 * and `http://` with a host, `mailto:` and `tel:` with an address or number, and deep
 * links with one of the app's own schemes. Anything else (`intent:`, `javascript:`,
 * `file:`, `data:`, another app's scheme…) is refused.
 */
export function isAllowedContentLink(link: string, schemes: Set<string>): boolean {
  const url = parseLink(link);
  if (!url) return false;
  if (url.scheme === 'https' || url.scheme === 'http') return url.host !== '';
  if (url.scheme === 'mailto' || url.scheme === 'tel') return url.rest.replace(/[?#].*$/, '') !== '';
  return schemes.has(url.scheme);
}

/**
 * Where "Powered by agent44" leads, opened in the browser: agent44.ai, tagged with the
 * surface that sent the visit. Every SDK and the web messenger link the same way, each
 * with its own `utm_source` (agent44-nextjs `lib/powered-by.ts`).
 */
export const POWERED_BY_URL = 'https://agent44.ai/?utm_source=react_native_sdk&utm_medium=referral&utm_campaign=powered_by';

/** An update's store page: an `https://` link with a host. */
export function isAllowedStoreLink(link: string): boolean {
  const url = parseLink(link);
  return url !== undefined && url.scheme === 'https' && url.host !== '';
}

/** Opens `link` from what the SDK shows, when `isAllowedContentLink` lets it. Resolves false otherwise. */
export async function openContentLink(link: string, schemes: Set<string>): Promise<boolean> {
  if (!isAllowedContentLink(link, schemes)) {
    sdkLog(
      `agent44: ignored the link ${link}: only https://, http://, mailto: and tel: links and the deepLinkSchemes given to ` +
        `configure (${schemes.size === 0 ? 'none' : [...schemes].join(', ')}) are opened.`,
    );
    return false;
  }
  return openExternal(link.trim());
}

/** Opens `url` with the system (the store app, else the browser). Resolves false when nothing opens it. */
export async function openExternal(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch (e) {
    sdkLog(`agent44: opening ${url} failed: ${String(e)}`);
    return false;
  }
}

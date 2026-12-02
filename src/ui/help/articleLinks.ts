import { parseLink } from '../../core/links';

const EMBED_PARAM = 'a44_embed';

/** `page` with the SDK's embed marker (`?a44_embed=sdk`), so the help center's page leaves views and contact clicks to the SDK. */
export function embedded(page: string): string {
  const [beforeHash, hash] = splitOnce(page, '#');
  const [base, query] = splitOnce(beforeHash, '?');
  const params = (query ?? '')
    .split('&')
    .filter((p) => p !== '' && p.split('=')[0] !== EMBED_PARAM);
  params.push(`${EMBED_PARAM}=sdk`);
  return `${base}?${params.join('&')}${hash !== undefined ? `#${hash}` : ''}`;
}

/** `url` over `https://`, or undefined when it isn't a whole web address. */
export function webPage(url: string | undefined): string | undefined {
  const link = url ? parseLink(url) : undefined;
  if (!link || link.host === '') return undefined;
  if (link.scheme === 'https') return url!.trim();
  if (link.scheme === 'http') return url!.trim().replace(/^http:/i, 'https:');
  return undefined;
}

export const hostOf = (url: string): string | undefined => {
  const link = parseLink(url);
  return link && link.host !== '' ? link.host.toLowerCase() : undefined;
};

/** The public id of the help center article at `url` (on one of `hosts`), else undefined. */
export function articleIdIn(url: string, hosts: Set<string>): string | undefined {
  const link = parseLink(url);
  if (!link || (link.scheme !== 'https' && link.scheme !== 'http') || !hosts.has(link.host.toLowerCase())) return undefined;
  const path = link.rest.replace(/^\/\/[^/]*/, '').split(/[?#]/)[0] ?? '';
  const segments = path.split('/').filter(Boolean);
  const at = segments.indexOf('articles');
  if (at < 0 || (at > 0 && segments[at - 1] !== 'help-center') || at + 1 >= segments.length) return undefined;
  return /^([0-9a-z]{10})(?:-[a-z0-9-]*)?$/.exec(segments[at + 1]!)?.[1];
}

/** Whether two links are the same, ignoring a trailing `/`, the `#fragment` and the host's case. */
export function sameLink(a: string, b: string): boolean {
  const norm = (u: string) => {
    const link = parseLink(u);
    if (!link) return u;
    const rest = link.rest.split('#')[0]!.replace(/\/(\?|$)/, '$1');
    return `${link.scheme}:${rest.replace(/^\/\/[^/?#]*/, (h) => h.toLowerCase())}`;
  };
  return norm(a) === norm(b);
}

function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)];
}

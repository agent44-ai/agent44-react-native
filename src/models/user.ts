import { Agent44ArgumentError } from '../core/errors';
import { parseLink } from '../core/links';

/** The signed-in user, for `Agent44.identify`. */
export interface Agent44User {
  /** Your app's own user id. Use one that can't be guessed (a database id or UUID). */
  userId: string;
  email?: string;
  name?: string;
  /** In any format; shown to your team as written. */
  phone?: string;
  /** An `https://` image the team sees next to the user. */
  avatarUrl?: string;
  company?: Agent44Company;
  /**
   * Identity verification: the HMAC-SHA256 of `userId` keyed with your workspace's whole
   * identity secret (`a44_idv_…`), as lowercase hex. Compute it on your server, never in the app.
   */
  signature?: string;
  /**
   * Identity verification with a sign-in provider (Firebase Auth's ID token, Supabase Auth's
   * access token, or an OpenID Connect provider's token), for a workspace that connected one.
   * Its `sub` must be `userId`. Either this or `signature` proves the user. When it expires
   * the SDK asks `onTokenExpired` (a `configure` option) for a fresh one; pass refreshed
   * tokens with `Agent44.updateUserToken`.
   */
  token?: string;
  /** Custom attributes, merged into what's stored (a null value removes one). */
  attributes?: Record<string, unknown>;
}

export interface Agent44Company {
  name?: string;
  /** The company's website. */
  url?: string;
  description?: string;
  employment?: { title?: string; role?: string };
  geolocation?: { city?: string; country?: string };
}

/** Colours for `Agent44.trackEvent`, as they appear on the user's timeline. */
export type Agent44EventColor = 'black' | 'blue' | 'brown' | 'green' | 'grey' | 'orange' | 'pink' | 'purple' | 'red' | 'yellow';

const emailFormat = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const hexFormat = /^[0-9a-fA-F]{64}$/;

const present = (value: string | undefined): value is string => value !== undefined && value.trim() !== '';

export function isHttpUrl(value: string): boolean {
  const url = parseLink(value);
  return url !== undefined && (url.scheme === 'http' || url.scheme === 'https') && url.host !== '';
}

/** Throws `Agent44ArgumentError` for an empty id, a malformed email, avatar, company URL or signature. */
export function validateUser(user: Agent44User): void {
  if (typeof user.userId !== 'string' || user.userId.trim() === '') throw new Agent44ArgumentError('userId must not be empty');
  const mail = user.email?.trim();
  if (mail && !emailFormat.test(mail)) throw new Agent44ArgumentError('email is not an email address');
  if (user.avatarUrl !== undefined && !isHttpUrl(user.avatarUrl)) throw new Agent44ArgumentError('avatarUrl must be an http(s) URL');
  const sig = user.signature?.trim();
  if (sig && !hexFormat.test(sig)) throw new Agent44ArgumentError('signature must be a 64-character hex HMAC-SHA256');
  if (user.company?.url !== undefined && !isHttpUrl(user.company.url)) {
    throw new Agent44ArgumentError('company.url must be an http(s) URL');
  }
}

/** The `/v1/identify` fields for this user (without ids and attributes). */
export function userProfileJson(user: Agent44User): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (present(user.email)) out.email = user.email.trim();
  if (present(user.name)) out.name = user.name.trim();
  if (present(user.phone)) out.phone = user.phone.trim();
  if (present(user.avatarUrl)) out.avatar_url = user.avatarUrl.trim();
  const c = user.company;
  if (c) {
    const company: Record<string, unknown> = {};
    if (present(c.name)) company.name = c.name.trim();
    if (present(c.url)) company.url = c.url.trim();
    if (present(c.description)) company.description = c.description.trim();
    if (c.employment) {
      const e: Record<string, unknown> = {};
      if (present(c.employment.title)) e.title = c.employment.title.trim();
      if (present(c.employment.role)) e.role = c.employment.role.trim();
      company.employment = e;
    }
    if (c.geolocation) {
      const g: Record<string, unknown> = {};
      if (present(c.geolocation.city)) g.city = c.geolocation.city.trim();
      if (present(c.geolocation.country)) g.country = c.geolocation.country.trim();
      company.geolocation = g;
    }
    out.company = company;
  }
  return out;
}

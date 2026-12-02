import { Agent44Error } from '../core/errors';
import type { Agent44Strings } from './strings';

/**
 * A sentence for an error, in `strings`' words, by what went wrong: offline, too many
 * tries, agent44's side, gone, not allowed, refused. The server's own message (English,
 * sometimes technical, "Unexpected response") never reaches the screen.
 */
export function describeError(error: unknown, strings: Agent44Strings): string {
  if (!(error instanceof Agent44Error)) return strings.somethingWentWrong;
  const status = error.statusCode;
  if (status === undefined) return strings.offline;
  if (status === 429) return strings.errorRateLimited;
  if (status >= 500) return strings.errorServer;
  if (status === 404 || status === 410) return strings.errorNotFound;
  if (status === 401 || status === 403) return strings.errorUnauthorized;
  if (status >= 400) return strings.errorRejected;
  // A 2xx or 3xx that wasn't agent44's JSON (a captive portal's page).
  return strings.somethingWentWrong;
}

import { Agent44ArgumentError } from '../core/errors';
import { assertJsonEncodable, type Agent44Http } from '../core/http';
import { sdkError } from '../core/log';
import type { Agent44EventColor } from '../models/user';

/** The current user's segments and timeline events. */
export class UsersApi {
  private static readonly segment = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  private static readonly eventName = /^[A-Za-z0-9][A-Za-z0-9 _.:-]{0,99}$/;

  constructor(private readonly http: Agent44Http) {}

  /**
   * Adds segments to the user, or with `overwrite` replaces them all (at most 50 per user,
   * more is a 422). Rejects with `Agent44ArgumentError` for a segment that isn't 1–64 of
   * `a-z`, `0-9`, `-` and `_`, starting with a letter or digit (after trimming and lowercasing).
   */
  async setSegments(segments: string[], overwrite = false): Promise<void> {
    const cleaned = new Set<string>();
    for (const raw of segments) {
      const segment = String(raw).trim().toLowerCase();
      if (!UsersApi.segment.test(segment)) {
        throw new Agent44ArgumentError(`Segment "${raw}": use 1–64 lowercase letters, digits, - or _`);
      }
      cleaned.add(segment);
    }
    if (cleaned.size === 0 && !overwrite) return;
    await this.http.postJson('/v1/segments', { body: { segments: [...cleaned], overwrite } });
  }

  /**
   * Adds an event to the user's timeline. Best effort: network and server errors are
   * logged, never thrown, and so is `data` that can't be encoded as JSON. An invalid
   * `name` throws `Agent44ArgumentError` synchronously.
   */
  trackEvent(name: string, options: { data?: Record<string, unknown>; color?: Agent44EventColor } = {}): Promise<void> {
    const trimmed = String(name).trim();
    if (!UsersApi.eventName.test(trimmed)) {
      throw new Agent44ArgumentError(`Event name "${name}": use 1–100 letters, digits, spaces or _ . : -`);
    }
    const data = options.data ?? {};
    const body: Record<string, unknown> = { name: trimmed, color: options.color ?? 'blue' };
    if (Object.keys(data).length > 0) body.data = data;
    body.occurred_at = new Date().toISOString();
    try {
      assertJsonEncodable(body, 'data');
    } catch (e) {
      sdkError('tracking', e, `agent44: tracking "${trimmed}" failed: ${String(e)}`);
      return Promise.resolve();
    }
    return this.http.postJson('/v1/events', { body }).then(
      () => undefined,
      (e: unknown) => sdkError('tracking', e, `agent44: tracking "${trimmed}" failed: ${String(e)}`),
    );
  }
}

import { targeting, type DeviceContext } from '../core/device';
import { Agent44ArgumentError, Agent44Error } from '../core/errors';
import type { Agent44Http } from '../core/http';
import type { IdentityStore } from '../core/identity';
import { list, type Json } from '../core/json';
import { sdkError } from '../core/log';
import { parseThread, type ConversationThread } from '../models/conversation';
import { parseMediaResolver, type MediaResolver } from '../models/doc';
import {
  parseChangelogEntry,
  parseChangelogPage,
  parseInAppMessage,
  parsePost,
  type ChangelogEntry,
  type ChangelogPage,
  type InAppMessage,
  type InAppMessageEvent,
  type Post,
} from '../models/engagement';

/** Changelog, posts and in-app messages (force updates, What's New, announcements, chats). */
export class EngagementApi {
  constructor(
    private readonly http: Agent44Http,
    private readonly device: () => DeviceContext,
    private readonly identity: IdentityStore,
  ) {}

  /**
   * What this app can show beyond the basics, sent to `/v1/prompts` as `caps`: agent44 leaves
   * out a message that needs one that isn't here. `Agent44.configure` sets the ones its
   * screens handle (`survey`, `triggers`, `deep_link` with deep link schemes, `push_prompt`
   * with a permission callback). Drawing messages yourself? Add what you handle.
   */
  capabilities: Set<string> = new Set();

  /** Whether this device already allows notifications: messages whose button asks for that are then left out. */
  pushGranted: () => boolean = () => false;

  /** Newest first. Pass `nextBefore` as `before` for the next page. */
  async changelog(options: { before?: string; limit?: number; withDoc?: boolean } = {}): Promise<ChangelogPage> {
    const limit = Math.min(30, Math.max(1, options.limit ?? 10));
    const json = await this.http.getJson('/v1/changelog', {
      query: { ...targeting(this.device()), before: options.before, limit: `${limit}`, doc: options.withDoc === false ? '0' : undefined },
    });
    return parseChangelogPage(json);
  }

  /** One changelog entry; a 404 when it isn't for this device. */
  async changelogEntry(id: string): Promise<{ entry: ChangelogEntry; media: MediaResolver }> {
    const json = await this.http.getJson(`/v1/changelog/${encodeURIComponent(id)}`, { query: targeting(this.device()) });
    const entry = parseChangelogEntry(json);
    if (!entry) throw new Agent44Error('Entry not found', { statusCode: 404 });
    return { entry, media: parseMediaResolver(json) };
  }

  /** The posts for this device. */
  async posts(options: { withDoc?: boolean } = {}): Promise<{ posts: Post[]; media: MediaResolver }> {
    const json = await this.http.getJson('/v1/posts', {
      query: { ...targeting(this.device()), doc: options.withDoc ? undefined : '0' },
    });
    return { posts: list(json.posts, parsePost), media: parseMediaResolver(json) };
  }

  /** One post; a 404 when it isn't for this device. */
  async post(id: string): Promise<{ post: Post; media: MediaResolver }> {
    const json = await this.http.getJson(`/v1/posts/${encodeURIComponent(id)}`, { query: targeting(this.device()) });
    const post = parsePost(json);
    if (!post) throw new Agent44Error('Post not found', { statusCode: 404 });
    return { post, media: parseMediaResolver(json) };
  }

  /**
   * The in-app messages to show now, most important first (show only the first). Sends the
   * device's system (`os_version`, and `os_api_level` on Android), so the server leaves out
   * an update whose new build this device can't install.
   */
  async inAppMessages(): Promise<InAppMessage[]> {
    const device = this.device();
    const json = await this.http.getJson('/v1/prompts', {
      query: {
        platform: device.platform,
        app_version: device.appVersion,
        previous_version: this.identity.previousVersion,
        os_version: device.osVersion,
        os_api_level: device.osApiLevel?.toString(),
        caps: this.capabilities.size === 0 ? undefined : [...this.capabilities].sort().join(','),
        push: this.pushGranted() ? 'granted' : undefined,
      },
    });
    const media = parseMediaResolver(json);
    return list(json.prompts, (j: Json) => parseInAppMessage(j, media));
  }

  /** Records what the viewer did. Never rejects: events are best effort. */
  track(messageId: string, event: InAppMessageEvent): Promise<void> {
    const appVersion = this.device().appVersion;
    return this.http
      .postJson(`/v1/prompts/${encodeURIComponent(messageId)}/events`, {
        body: { type: event, ...(appVersion !== undefined ? { app_version: appVersion } : {}) },
      })
      .then(
        () => undefined,
        (e: unknown) => sdkError('tracking', e, `agent44: recording ${event} for in-app message ${messageId} failed: ${String(e)}`),
      );
  }

  /**
   * Sends the viewer's answer to a survey message: `score` for an NPS (0–10) or a rating
   * (1–5), `choice` the index of the option picked, `comment` what they wrote. At least one.
   * agent44 counts it as the message's click, so don't `track` one too.
   *
   * Rejects with `Agent44ArgumentError` with nothing to send, and `Agent44Error` when agent44
   * can't be reached or refuses the answer (422 when it doesn't fit the survey).
   */
  async respondToSurvey(messageId: string, answer: { score?: number; choice?: number; comment?: string }): Promise<void> {
    const text = answer.comment?.trim();
    if (answer.score === undefined && answer.choice === undefined && !text) {
      throw new Agent44ArgumentError('Give a score, a choice or a comment.');
    }
    const appVersion = this.device().appVersion;
    await this.http.postJson(`/v1/prompts/${encodeURIComponent(messageId)}/response`, {
      body: {
        ...(answer.score !== undefined ? { score: answer.score } : {}),
        ...(answer.choice !== undefined ? { choice: answer.choice } : {}),
        ...(text ? { comment: text } : {}),
        ...(appVersion !== undefined ? { app_version: appVersion } : {}),
      },
    });
  }

  /** What this session has already reported for analytics (`<kind>:<id>:<event>`). */
  private readonly reported = new Set<string>();

  /**
   * Counts a changelog update for the dashboard's analytics: `shown` when it's on screen (in
   * the list, or as the home's card), `clicked` when the user opens it. Each is sent once per
   * update and session. Never rejects.
   */
  trackChangelog(entryId: string, event: 'shown' | 'clicked'): Promise<void> {
    const key = `changelog:${entryId}:${event}`;
    if (this.reported.has(key)) return Promise.resolve();
    this.reported.add(key);
    const appVersion = this.device().appVersion;
    return this.http
      .postJson(`/v1/changelog/${encodeURIComponent(entryId)}/events`, {
        body: { type: event, ...(appVersion !== undefined ? { app_version: appVersion } : {}) },
      })
      .then(
        () => undefined,
        (e: unknown) => {
          // A workspace whose server doesn't count changelog views yet: not a failure.
          if (e instanceof Agent44Error && e.statusCode === 404) return;
          sdkError('tracking', e, `agent44: recording ${event} for changelog update ${entryId} failed: ${String(e)}`);
        },
      );
  }

  /** Counts a post the same way: `shown` when its card is on screen, `clicked` when it's opened. Once per post and session. */
  trackPost(postId: string, event: 'shown' | 'clicked'): Promise<void> {
    const key = `post:${postId}:${event}`;
    if (this.reported.has(key)) return Promise.resolve();
    this.reported.add(key);
    return this.track(postId, event);
  }

  /** Replies to a chat message: opens a conversation (the teammate's message, then this). */
  async replyToChat(messageId: string, body: string): Promise<ConversationThread> {
    const json = await this.http.postJson(`/v1/prompts/${encodeURIComponent(messageId)}/reply`, { body: { body } });
    const thread = json ? parseThread(json) : undefined;
    if (!thread) throw new Agent44Error('Unexpected response');
    return thread;
  }
}

import { targeting, type DeviceContext } from '../core/device';
import { Agent44Error } from '../core/errors';
import type { Agent44Http, Query } from '../core/http';
import type { IdentityStore } from '../core/identity';
import { list } from '../core/json';
import { sdkError } from '../core/log';
import {
  parseArticle,
  parseArticleSummary,
  parseAskEvent,
  parseHelpCenterInfo,
  parseHelpCollection,
  type AskEvent,
  type HelpArticle,
  type HelpArticleSummary,
  type HelpCenterInfo,
  type HelpCollection,
} from '../models/help';

/**
 * The workspace's help center: published articles only, already filtered to this device's
 * platform and app version. No identifier is ever in a URL: the server reads the user from
 * the identity headers every request carries.
 */
export class HelpApi {
  constructor(
    private readonly http: Agent44Http,
    private readonly device: () => DeviceContext,
    private readonly identity: IdentityStore,
  ) {}

  private reader(extra: Query = {}): Query {
    return { ...targeting(this.device()), ...extra };
  }

  /** Undefined when the workspace has no help center for the app (a 404). */
  async info(): Promise<HelpCenterInfo | undefined> {
    try {
      return parseHelpCenterInfo(await this.http.getJson('/v1/help'));
    } catch (e) {
      if (e instanceof Agent44Error && e.isNotFound) return undefined;
      throw e;
    }
  }

  /** All collections of a tab (default: the first), flat; nest them by `parentId`. */
  async collections(tabId?: string): Promise<HelpCollection[]> {
    const json = await this.http.getJson('/v1/help/collections', { query: this.reader({ tab: tabId }) });
    return list(json.collections, parseHelpCollection);
  }

  /** The articles of a tab or collection, or the featured ones. */
  async articles(options: { tabId?: string; collectionId?: string; featured?: boolean } = {}): Promise<HelpArticleSummary[]> {
    const json = await this.http.getJson('/v1/help/articles', {
      query: this.reader({ tab: options.tabId, collection: options.collectionId, featured: options.featured ? '1' : undefined }),
    });
    return list(json.articles, parseArticleSummary);
  }

  /** One article with its body; a 404 when it isn't for this device. */
  async article(id: string): Promise<HelpArticle> {
    const json = await this.http.getJson(`/v1/help/articles/${encodeURIComponent(id)}`, { query: this.reader() });
    const article = parseArticle(json);
    if (!article) throw new Agent44Error('Article not found', { statusCode: 404 });
    return article;
  }

  /** Full-text search; up to 20 results. Under 2 characters returns none without asking agent44. */
  async search(query: string): Promise<HelpArticleSummary[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const json = await this.http.getJson('/v1/help/search', {
      query: this.reader({ q: q.length > 200 ? q.slice(0, 200) : q }),
      cache: false,
    });
    return list(json.results, parseArticleSummary);
  }

  /** "Was this helpful?": -1, 0 or 1 (clamped). One per device per article. */
  async feedback(articleId: string, rating: number, comment?: string): Promise<void> {
    const body: Record<string, unknown> = {
      rating: Math.max(-1, Math.min(1, Math.trunc(rating))),
      device_id: this.identity.anonymousId,
    };
    if (comment !== undefined && comment.trim() !== '') body.comment = comment.trim();
    await this.http.postJson(`/v1/help/articles/${encodeURIComponent(articleId)}/feedback`, { body });
  }

  /** Records that the article was read. Never rejects. */
  trackView(articleId: string): Promise<void> {
    return this.event('article_view', articleId);
  }

  /** Records a tap on "contact us". Never rejects. */
  trackContactClick(articleId?: string): Promise<void> {
    return this.event('contact_click', articleId);
  }

  private event(type: string, articleId?: string): Promise<void> {
    return this.http
      .postJson('/v1/help/events', { body: { type, ...(articleId !== undefined ? { article_id: articleId } : {}) } })
      .then(
        () => undefined,
        (e: unknown) => sdkError('tracking', e, `agent44: recording ${type} failed: ${String(e)}`),
      );
  }

  /**
   * Ask AI: an answer from the help center, streamed. Always ends with exactly one `done`
   * or `failed`, and never throws: a dropped connection, a stall or a stream that closes
   * mid-answer is a `failed` event with its reason.
   */
  async *ask(question: string): AsyncGenerator<AskEvent> {
    const q = question.trim();
    if (q.length < 3) {
      yield { type: 'failed', limited: false, message: 'Ask a question of at least 3 characters', reason: 'rejected' };
      return;
    }
    let failed: AskEvent;
    try {
      for await (const line of this.http.postNdjson('/v1/help/ask', {
        query: this.reader(),
        body: { question: q.length > 300 ? q.slice(0, 300) : q, device_id: this.identity.anonymousId },
      })) {
        const parsed = parseAskEvent(line);
        if (!parsed) continue;
        yield parsed;
        if (parsed.type === 'done' || parsed.type === 'failed') return;
      }
      failed = { type: 'failed', limited: false, message: 'The answer was cut off', reason: 'interrupted' };
      sdkError('ask_ai', new Agent44Error('The answer was cut off'), 'agent44: an Ask AI answer was cut off');
    } catch (e) {
      if (e instanceof Agent44Error) {
        failed = { type: 'failed', limited: e.isRateLimited, message: e.message, reason: e.isNetworkError ? 'network' : 'rejected' };
        if (!e.isRateLimited) sdkError('ask_ai', e, `agent44: Ask AI failed: ${String(e)}`);
      } else {
        failed = { type: 'failed', limited: false, message: 'Something went wrong', reason: 'unexpected' };
        sdkError('ask_ai', e, `agent44: Ask AI failed: ${String(e)}`);
      }
    }
    yield failed;
  }
}

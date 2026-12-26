import { Agent44ArgumentError, Agent44Error } from '../core/errors';
import type { Agent44Http, UploadFile } from '../core/http';
import { bool, list, obj, str, type Json } from '../core/json';
import { uuid } from '../core/random';
import type { ContentAnswer } from '../models/content';
import {
  parseConversation,
  parseMessage,
  parseThread,
  parseUploadedAttachment,
  type Conversation,
  type ConversationThread,
  type Message,
  type SavedEmail,
  type UploadedAttachment,
} from '../models/conversation';
import { parseMessengerSettings, type MessengerSettings, type StarterAnswer } from '../models/messenger';

/** The messenger: settings, conversations, messages and attachments. */
export class ConversationsApi {
  /** Attachment types the server accepts (10 MB each, up to 10 per message). */
  static readonly allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain']);
  static readonly maxAttachmentBytes = 10 * 1024 * 1024;
  static readonly maxAttachments = 10;
  /** The header agent44 sends with a conversation: seconds to wait before polling it again. */
  static readonly pollAfterHeaderName = 'x-a44-poll-after';

  /**
   * What the app's chat can draw, sent with every message the user writes so agent44 knows
   * what it may send back: `confirm_card` lets the AI agent ask the user to confirm an
   * action. Empty by default; `Agent44.configure` declares what the SDK's own screens draw.
   */
  capabilities: Set<string> = new Set();

  constructor(
    private readonly http: Agent44Http,
    private readonly onSettings?: (settings: MessengerSettings) => void,
  ) {}

  /** The workspace's name, look and availability. */
  async settings(): Promise<MessengerSettings> {
    const settings = parseMessengerSettings(await this.http.getJson('/v1/messenger'));
    this.onSettings?.(settings);
    return settings;
  }

  /** The user's 50 most recent conversations, newest first. */
  async list(): Promise<Conversation[]> {
    const json = await this.http.getJson('/v1/conversations', { cache: false });
    return list(json.conversations, parseConversation);
  }

  /** A new id for a message about to be sent: a random UUID. Keep it for every retry of that message. */
  static newClientId(): string {
    return uuid();
  }

  /** Opens a conversation with the user's first message. Safe to repeat with the same `clientId`. */
  async create(options: {
    body: string;
    subject?: string;
    attachmentIds?: string[];
    answer?: ContentAnswer;
    clientId?: string;
    /**
     * The messenger's starter the chat showed (`MessengerSettings.starter`) and how the
     * user answered it: the response then also has the starter's greeting and question,
     * and what the workflow said next. A starter that's no longer the published one is
     * ignored.
     */
    starter?: StarterAnswer;
  }): Promise<ConversationThread> {
    const body: Json = { body: options.body };
    if (options.subject !== undefined) body.subject = options.subject;
    if (options.attachmentIds?.length) body.attachments = options.attachmentIds;
    Object.assign(body, ConversationsApi.answerJson(options.answer));
    if (options.clientId !== undefined) body.client_id = options.clientId;
    if (options.starter !== undefined) {
      body.starter = { workflow: options.starter.workflow, version: options.starter.version, choice: options.starter.choice };
    }
    this.addCapabilities(body);
    return ConversationsApi.thread(await this.http.postJson('/v1/conversations', { body }));
  }

  /**
   * A conversation and its latest `limit` messages (200 by default), oldest first. With
   * `since`, only newer messages (polling); with `before` and `beforeId`, the page before
   * that message (paging back). Throws `Agent44ArgumentError` for since with before,
   * beforeId without before, or a limit outside 1–200.
   */
  get(id: string, options: { since?: string; before?: string; beforeId?: string; limit?: number } = {}): Promise<ConversationThread> {
    const { since, before, beforeId, limit } = options;
    if (since !== undefined && before !== undefined) throw new Agent44ArgumentError('Pass since or before, not both');
    if (beforeId !== undefined && before === undefined) throw new Agent44ArgumentError('beforeId needs before');
    if (limit !== undefined && (limit < 1 || limit > 200)) throw new Agent44ArgumentError('limit must be 1 to 200');
    return this.fetchThread(id, { since, before, before_id: beforeId, limit: limit?.toString() });
  }

  private async fetchThread(id: string, query: Record<string, string | undefined>): Promise<ConversationThread> {
    const response = await this.http.getJsonWithHeaders(`/v1/conversations/${encodeURIComponent(id)}`, { query });
    return ConversationsApi.thread(response.body, ConversationsApi.pollAfterHeader(response.headers[ConversationsApi.pollAfterHeaderName]));
  }

  /** The header's value in ms: whole seconds from 1 to 3600, else undefined. */
  static pollAfterHeader(value: string | undefined): number | undefined {
    const trimmed = value?.trim() ?? '';
    if (!/^-?\d+$/.test(trimmed)) return undefined;
    const seconds = parseInt(trimmed, 10);
    return seconds < 1 || seconds > 3600 ? undefined : seconds * 1000;
  }

  /** Sends a message. Never retried by itself; safe to repeat with the same `clientId`. */
  async send(
    conversationId: string,
    options: { body: string; attachmentIds?: string[]; answer?: ContentAnswer; clientId?: string },
  ): Promise<Message> {
    const body: Json = { body: options.body };
    if (options.attachmentIds?.length) body.attachments = options.attachmentIds;
    Object.assign(body, ConversationsApi.answerJson(options.answer));
    if (options.clientId !== undefined) body.client_id = options.clientId;
    this.addCapabilities(body);
    const json = await this.http.postJson(`/v1/conversations/${encodeURIComponent(conversationId)}/messages`, { body });
    return ConversationsApi.message(json);
  }

  /**
   * Answers the AI agent's confirm card: `confirm` true runs the action it names, false
   * cancels it. Resolves to the card's message as it now stands. Never retried; never call it
   * again by itself: the user's tap is what counts. Rejects with 409 when the card was already
   * answered, expired or a teammate took over (`confirmRefusal` reads the card back from it),
   * and 404 when there's no such card.
   */
  async confirm(conversationId: string, messageId: string, confirm: boolean): Promise<Message> {
    const json = await this.http.postJson(
      `/v1/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/confirm`,
      { body: { decision: confirm ? 'confirm' : 'cancel' } },
    );
    return ConversationsApi.message(json);
  }

  /** The card as it now stands, from a 409 that `confirm` rejected with; undefined for any other error. */
  static confirmRefusal(error: unknown): Message | undefined {
    if (!(error instanceof Agent44Error) || error.statusCode !== 409) return undefined;
    const message = obj(error.body?.message);
    return message ? parseMessage(message) : undefined;
  }

  private addCapabilities(body: Json): void {
    if (this.capabilities.size > 0) body.capabilities = [...this.capabilities].sort();
  }

  private static message(json: Json | undefined): Message {
    const message = obj(json?.message);
    const parsed = message ? parseMessage(message) : undefined;
    if (!parsed) throw new Agent44Error('Unexpected response');
    return parsed;
  }

  /** Marks everything in the conversation read. */
  async markRead(conversationId: string): Promise<void> {
    await this.http.postJson(`/v1/conversations/${encodeURIComponent(conversationId)}/read`);
  }

  /** Rates a closed conversation 1–5. Throws `Agent44ArgumentError` synchronously outside 1–5. */
  rate(conversationId: string, rating: number, comment?: string): Promise<void> {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Agent44ArgumentError('rating must be 1 to 5');
    const body: Json = { rating };
    if (comment !== undefined && comment.trim() !== '') body.comment = comment.trim();
    return this.http.postJson(`/v1/conversations/${encodeURIComponent(conversationId)}/rating`, { body }).then(() => undefined);
  }

  /**
   * Saves the user's email address on this conversation's contact, so the team's replies
   * reach them by email (`Conversation.askEmail`). agent44 emails the address a link to
   * confirm it. Resolves to the address kept: a contact with a confirmed one keeps it.
   * Rejects with 422 for an address that isn't one and 409 before anyone has written.
   */
  async saveEmail(conversationId: string, email: string): Promise<SavedEmail> {
    const sent = email.trim();
    const json = await this.http.postJson(`/v1/conversations/${encodeURIComponent(conversationId)}/email`, { body: { email: sent } });
    return { email: str(json?.email) ?? sent, confirmed: bool(json?.confirmed) };
  }

  /**
   * Uploads a file to attach to the next message. Rejects with 415 for a type outside
   * `allowedTypes` and 413 for a file known to be over 10 MB, before uploading.
   */
  async upload(file: UploadFile & { size?: number }): Promise<UploadedAttachment> {
    if (!ConversationsApi.allowedTypes.has(file.type)) {
      throw new Agent44Error('Attach an image, a PDF or a text file', { statusCode: 415 });
    }
    if (file.size !== undefined && file.size > ConversationsApi.maxAttachmentBytes) {
      throw new Agent44Error('Files can be up to 10 MB', { statusCode: 413 });
    }
    const json = await this.http.upload('/v1/attachments', { field: 'file', file });
    return parseUploadedAttachment(json);
  }

  /** The content type for a file name, or undefined when it can't be attached. */
  static contentTypeFor(filename: string): string | undefined {
    const ext = filename.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'png':
        return 'image/png';
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg';
      case 'webp':
        return 'image/webp';
      case 'gif':
        return 'image/gif';
      case 'pdf':
        return 'application/pdf';
      case 'txt':
      case 'log':
        return 'text/plain';
      default:
        return undefined;
    }
  }

  private static answerJson(answer: ContentAnswer | undefined): Json {
    if (!answer) return {};
    return {
      ...(answer.messageId !== undefined ? { reply_to: answer.messageId } : {}),
      choice: { id: answer.id, value: answer.value },
    };
  }

  private static thread(json: Json | undefined, pollAfterMs?: number): ConversationThread {
    const thread = json ? parseThread(json, pollAfterMs) : undefined;
    if (!thread) throw new Agent44Error('Unexpected response');
    return thread;
  }
}

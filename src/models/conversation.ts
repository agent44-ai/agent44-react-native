import { bool, date, integer, list, obj, str, strOr, type Json } from '../core/json';
import { parseMessageContent, type MessageContent } from './content';

export type ConversationStatus = 'open' | 'closed';

/** Who wrote a message: the app's user, the AI agent, or a teammate. */
export type MessageAuthor = 'user' | 'agent' | 'teammate';

/**
 * Who a message from `'agent'` is: the AI agent (its own answers, and a workflow set to
 * speak as it), or a workflow speaking under the workspace's name (an initials tile,
 * never the AI agent's face or the AI label).
 */
export type SenderKind = 'ai_agent' | 'workflow';

const author = (value: unknown): MessageAuthor | undefined =>
  value === 'user' || value === 'agent' || value === 'teammate' ? value : undefined;

/** Who is writing a reply right now. */
export interface ConversationTyping {
  /** `agent` for the AI agent (label it as AI, like its messages), else `teammate`. */
  author: 'agent' | 'teammate';
  name: string;
}

export interface Conversation {
  id: string;
  subject?: string;
  status: ConversationStatus;
  /** `sdk`, `web` or `email`. */
  channel: string;
  createdAt: Date;
  lastMessageAt: Date;
  lastMessagePreview?: string;
  lastMessageAuthor?: MessageAuthor;
  /** The last message is from the team and the user hasn't read it. */
  unread: boolean;
  /** The user's 1–5 rating, once given. */
  rating?: number;
  /** Closed, the workspace asks for ratings, and there's none yet. */
  ratingRequested: boolean;
  /** Who is writing a reply right now, as of the last load. */
  typing?: ConversationTyping;
  /**
   * agent44 asks for the user's email address here, so the team's reply reaches them after
   * they've left: no address on file, open, waiting on the team, and the workspace asks.
   * Save one with `conversations.saveEmail`.
   */
  askEmail: boolean;
}

/** An address saved with `conversations.saveEmail`. */
export interface SavedEmail {
  /** Where the team's replies go: the address sent, or one the contact already had confirmed. */
  email: string;
  /** The user has already clicked the link agent44 emails to confirm it. */
  confirmed: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  /** The content type, e.g. `image/png`. */
  type: string;
  size: number;
  /** A signed link that expires within two hours; reload the conversation for a fresh one. */
  url: string;
}

export interface MessageSource {
  n: number;
  title: string;
  url: string;
}

export interface Message {
  id: string;
  author: MessageAuthor;
  /** The AI agent's name, a teammate's first name, or undefined for the user. */
  authorName?: string;
  authorAvatarUrl?: string;
  /** Plain text, may contain newlines. */
  body: string;
  attachments: Attachment[];
  /** Help articles the AI agent cited as `[n]`. */
  sources: MessageSource[];
  /**
   * For `author: 'agent'`: the AI agent, or a workflow speaking under the workspace's
   * name (`sender_kind`). Undefined for people, and from a server that doesn't say (an
   * agent message is then the AI agent).
   */
  senderKind?: SenderKind;
  /** Rich content (a picker, a field, a carousel…), from a workflow. */
  content?: MessageContent;
  /** For the user's own messages, the id the app sent it with, lowercase. */
  clientId?: string;
  createdAt: Date;
  /** `created_at` exactly as the server sent it (microseconds), for `?since=` and `?before=`. */
  createdAtRaw: string;
}

/** A file uploaded with `POST /v1/attachments`, to send with a message. */
export interface UploadedAttachment {
  id: string;
  name: string;
  type: string;
  size: number;
}

/** A conversation with a page of its messages (oldest first). */
export interface ConversationThread {
  conversation: Conversation;
  messages: Message[];
  /** The page left messages out (older ones for the latest page and `before` pages). */
  hasMore: boolean;
  /** How soon agent44 suggests polling again, in ms (its `X-A44-Poll-After` header). */
  pollAfterMs?: number;
}

export const isClosed = (c: Conversation): boolean => c.status === 'closed';
export const isFromUser = (m: Message): boolean => m.author === 'user';

/**
 * Written by the AI agent: label it as AI and give it the AI agent's face. False for a
 * workflow's messages (`senderKind: 'workflow'`), which speak as the workspace.
 */
export const isFromAiAgent = (m: { author: MessageAuthor; senderKind?: SenderKind }): boolean =>
  m.author === 'agent' && m.senderKind !== 'workflow';

export function parseSenderKind(value: unknown): SenderKind | undefined {
  return value === 'ai_agent' || value === 'workflow' ? value : undefined;
}
export const isImage = (a: { type: string }): boolean => a.type.startsWith('image/');

export function parseTyping(value: unknown): ConversationTyping | undefined {
  const json = obj(value);
  const name = json ? str(json.name)?.trim() : undefined;
  if (!json || !name) return undefined;
  return { author: author(json.author) === 'agent' ? 'agent' : 'teammate', name };
}

export function parseConversation(json: Json): Conversation | undefined {
  const id = str(json.id);
  if (id === undefined) return undefined;
  const created = date(json.created_at) ?? new Date();
  const out: Conversation = {
    id,
    status: json.status === 'closed' ? 'closed' : 'open',
    channel: strOr(json.channel, 'sdk'),
    createdAt: created,
    lastMessageAt: date(json.last_message_at) ?? created,
    unread: bool(json.unread),
    ratingRequested: bool(json.rating_requested),
    askEmail: bool(json.ask_email),
  };
  const subject = str(json.subject);
  if (subject !== undefined) out.subject = subject;
  const preview = str(json.last_message_preview);
  if (preview !== undefined) out.lastMessagePreview = preview;
  const last = author(json.last_message_author);
  if (last !== undefined) out.lastMessageAuthor = last;
  const rating = integer(json.rating);
  if (rating !== undefined) out.rating = rating;
  const typing = parseTyping(json.typing);
  if (typing !== undefined) out.typing = typing;
  return out;
}

export function parseAttachment(json: Json): Attachment | undefined {
  const id = str(json.id);
  const url = str(json.url);
  if (id === undefined || url === undefined) return undefined;
  return {
    id,
    name: strOr(json.name, 'file'),
    type: strOr(json.type, 'application/octet-stream'),
    size: integer(json.size) ?? 0,
    url,
  };
}

export function parseMessage(json: Json): Message | undefined {
  const id = str(json.id);
  const who = author(json.author);
  const created = str(json.created_at);
  if (id === undefined || who === undefined || created === undefined) return undefined;
  const createdAt = new Date(created);
  const out: Message = {
    id,
    author: who,
    body: strOr(json.body, ''),
    attachments: list(json.attachments, parseAttachment),
    sources: list(json.sources, (s): MessageSource | undefined => {
      const n = integer(s.n);
      const url = str(s.url);
      return n === undefined || url === undefined ? undefined : { n, title: strOr(s.title, ''), url };
    }),
    createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    createdAtRaw: created,
  };
  const name = str(json.author_name);
  if (name !== undefined) out.authorName = name;
  const avatar = str(json.author_avatar_url);
  if (avatar !== undefined) out.authorAvatarUrl = avatar;
  const senderKind = who === 'agent' ? parseSenderKind(json.sender_kind) : undefined;
  if (senderKind !== undefined) out.senderKind = senderKind;
  const content = obj(json.content);
  const parsed = content ? parseMessageContent(content) : undefined;
  if (parsed) out.content = parsed;
  const clientId = str(json.client_id)?.toLowerCase();
  if (clientId !== undefined) out.clientId = clientId;
  return out;
}

/** This message under `clientId`, when the server didn't say which send it was. */
export const withClientId = (message: Message, clientId: string): Message =>
  message.clientId !== undefined ? message : { ...message, clientId };

export function parseUploadedAttachment(json: Json): UploadedAttachment {
  return {
    id: strOr(json.id, ''),
    name: strOr(json.name, 'file'),
    type: strOr(json.type, 'application/octet-stream'),
    size: integer(json.size) ?? 0,
  };
}

export function parseThread(json: Json, pollAfterMs?: number): ConversationThread | undefined {
  const conversation = obj(json.conversation);
  const parsed = conversation ? parseConversation(conversation) : undefined;
  if (!parsed) return undefined;
  const thread: ConversationThread = {
    conversation: parsed,
    messages: list(json.messages, parseMessage),
    hasMore: bool(json.has_more),
  };
  if (pollAfterMs !== undefined) thread.pollAfterMs = pollAfterMs;
  return thread;
}

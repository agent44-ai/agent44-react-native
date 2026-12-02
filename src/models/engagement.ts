import { bool, date, list, obj, str, strOr, strings, type Json } from '../core/json';
import { parseDoc, parseMediaResolver, type Doc, type MediaResolver } from './doc';

/** A changelog update (`/v1/changelog`). */
export interface ChangelogEntry {
  id: string;
  title: string;
  excerpt?: string;
  /** `new`, `improved` and/or `fixed`. */
  labels: string[];
  version?: string;
  publishedAt: Date;
  /** The update's main image, shown above its title: an absolute URL. */
  image?: string;
  /** The web page, when the public changelog is on. */
  url?: string;
  /** The body; undefined when listed without docs. */
  doc?: Doc;
}

export interface ChangelogPage {
  entries: ChangelogEntry[];
  /** Pass as `before` for the next page; undefined when there's no more. */
  nextBefore?: string;
  media: MediaResolver;
}

export type PostDisplay = 'snippet' | 'full';

/** News shown on the messenger's home (`/v1/posts`). */
export interface Post {
  id: string;
  title: string;
  excerpt?: string;
  /** `full` opens the post by itself once. */
  display: PostDisplay;
  publishedAt: Date;
  /** The post's main image, shown above its title: an absolute URL. */
  image?: string;
  doc?: Doc;
}

export type InAppMessageKind = 'forceUpdate' | 'recommendedUpdate' | 'whatsNew' | 'announcement' | 'chat' | 'survey';
export type InAppMessageStyle = 'modal' | 'sheet' | 'banner';
export type InAppMessageFrequency = 'once' | 'everyLaunch' | 'untilClicked';
/**
 * What the primary button does. `deepLink` opens `url` with the app's own scheme; `requestPush` asks for
 * notification permission; `openChat` opens a new chat, where the workspace's AI agent answers first when it's on.
 */
export type InAppMessageAction = 'dismiss' | 'openStore' | 'url' | 'openChangelog' | 'deepLink' | 'requestPush' | 'openChat';
/** What a survey asks for: a 0–10 score, 1–5 stars, one of its options, or words. */
export type InAppSurveyKind = 'nps' | 'rating' | 'choice' | 'text';

/** The question a survey message asks (its `title` is the question). */
export interface InAppSurvey {
  kind: InAppSurveyKind;
  /** The choices of a `choice` survey; an answer is the index of one. */
  options: string[];
  /** Whether to offer an optional written follow-up. */
  comment: boolean;
  /** A `rating` at or above this (4 or 5) is offered the store page afterwards. */
  storeThreshold?: number;
}
/** What a viewer did with an in-app message or post. */
export type InAppMessageEvent = 'shown' | 'clicked' | 'dismissed';

export interface InAppMessageButton {
  label: string;
  action: InAppMessageAction;
  url?: string;
}

/** The changelog update a What's New message shows. */
export interface InAppMessageEntry {
  id: string;
  title: string;
  version?: string;
  labels: string[];
  doc: Doc;
  url?: string;
}

/**
 * An in-app message: a force or recommended update, What's New, an announcement (modal,
 * sheet or banner) or a chat from a teammate. Text is plain, never HTML.
 */
export interface InAppMessage {
  id: string;
  kind: InAppMessageKind;
  style: InAppMessageStyle;
  title: string;
  body: string;
  imageUrl?: string;
  primary: InAppMessageButton;
  secondary?: { label: string };
  /** False only for force updates: no close button, no back gesture. */
  dismissible: boolean;
  frequency: InAppMessageFrequency;
  latestVersion?: string;
  storeUrl?: string;
  sender?: { name: string; avatarUrl?: string };
  entry?: InAppMessageEntry;
  /** When set, the message isn't for launch: it shows when the app tracks an event with this name (compared without case). */
  triggerEvent?: string;
  /** The question, for a `survey`. */
  survey?: InAppSurvey;
  media: MediaResolver;
}

const SURVEY_KINDS = new Set<string>(['nps', 'rating', 'choice', 'text']);

export function parseInAppSurvey(value: unknown): InAppSurvey | undefined {
  const json = obj(value);
  if (!json || typeof json.kind !== 'string' || !SURVEY_KINDS.has(json.kind)) return undefined;
  const kind = json.kind as InAppSurveyKind;
  const options = strings(json.options);
  // A choice with nothing to choose from can't be answered.
  if (kind === 'choice' && options.length === 0) return undefined;
  const out: InAppSurvey = { kind, options, comment: bool(json.comment, false) };
  if (kind === 'rating' && (json.store_threshold === 4 || json.store_threshold === 5)) out.storeThreshold = json.store_threshold;
  return out;
}

export function parseChangelogEntry(json: Json): ChangelogEntry | undefined {
  const id = str(json.id);
  if (id === undefined) return undefined;
  const out: ChangelogEntry = {
    id,
    title: strOr(json.title, ''),
    labels: strings(json.labels),
    publishedAt: date(json.published_at) ?? new Date(),
  };
  const excerpt = str(json.excerpt);
  if (excerpt !== undefined) out.excerpt = excerpt;
  const version = str(json.version);
  if (version !== undefined) out.version = version;
  const image = str(json.image);
  if (image !== undefined) out.image = image;
  const url = str(json.url);
  if (url !== undefined) out.url = url;
  if (json.doc !== undefined && json.doc !== null) out.doc = parseDoc(json.doc);
  return out;
}

export function parseChangelogPage(json: Json): ChangelogPage {
  const next = str(json.next_before);
  return {
    entries: list(json.entries, parseChangelogEntry),
    ...(next !== undefined ? { nextBefore: next } : {}),
    media: parseMediaResolver(json),
  };
}

export function parsePost(json: Json): Post | undefined {
  const id = str(json.id);
  if (id === undefined) return undefined;
  const out: Post = {
    id,
    title: strOr(json.title, ''),
    display: json.display === 'full' ? 'full' : 'snippet',
    publishedAt: date(json.published_at) ?? new Date(),
  };
  const excerpt = str(json.excerpt);
  if (excerpt !== undefined) out.excerpt = excerpt;
  const image = str(json.image);
  if (image !== undefined) out.image = image;
  if (json.doc !== undefined && json.doc !== null) out.doc = parseDoc(json.doc);
  return out;
}

const KINDS: Record<string, InAppMessageKind> = {
  force_update: 'forceUpdate',
  recommended_update: 'recommendedUpdate',
  whats_new: 'whatsNew',
  announcement: 'announcement',
  chat: 'chat',
  survey: 'survey',
};

export function parseInAppMessage(json: Json, media: MediaResolver): InAppMessage | undefined {
  const id = str(json.id);
  const kind = typeof json.kind === 'string' && Object.hasOwn(KINDS, json.kind) ? KINDS[json.kind] : undefined;
  // A kind this SDK version doesn't know is skipped rather than drawn wrong.
  if (id === undefined || kind === undefined) return undefined;
  const survey = kind === 'survey' ? parseInAppSurvey(json.survey) : undefined;
  // A survey whose question this SDK version can't ask is skipped too.
  if (kind === 'survey' && !survey) return undefined;
  const primary = obj(json.primary) ?? {};
  const secondary = obj(json.secondary);
  const sender = obj(json.sender);
  const entry = obj(json.entry);
  const action: InAppMessageAction =
    primary.action === 'open_store'
      ? 'openStore'
      : primary.action === 'url'
        ? 'url'
        : primary.action === 'open_changelog'
          ? 'openChangelog'
          : primary.action === 'deep_link'
            ? 'deepLink'
            : primary.action === 'request_push'
              ? 'requestPush'
              : primary.action === 'open_chat'
                ? 'openChat'
                : 'dismiss';
  const primaryUrl = str(primary.url);
  const out: InAppMessage = {
    id,
    kind,
    style: json.style === 'sheet' ? 'sheet' : json.style === 'banner' ? 'banner' : 'modal',
    title: strOr(json.title, ''),
    body: strOr(json.body, ''),
    primary: { label: strOr(primary.label, 'OK'), action, ...(primaryUrl !== undefined ? { url: primaryUrl } : {}) },
    dismissible: bool(json.dismissible, kind !== 'forceUpdate'),
    frequency: json.frequency === 'every_launch' ? 'everyLaunch' : json.frequency === 'until_clicked' ? 'untilClicked' : 'once',
    media,
  };
  const image = str(json.image_url);
  if (image !== undefined) out.imageUrl = image;
  if (secondary) out.secondary = { label: strOr(secondary.label, 'Not now') };
  const latest = str(json.latest_version);
  if (latest !== undefined) out.latestVersion = latest;
  const store = str(json.store_url);
  if (store !== undefined) out.storeUrl = store;
  if (sender) {
    const avatar = str(sender.avatar_url);
    out.sender = { name: strOr(sender.name, ''), ...(avatar !== undefined ? { avatarUrl: avatar } : {}) };
  }
  const trigger = str(obj(json.trigger)?.event);
  if (trigger !== undefined) out.triggerEvent = trigger;
  if (survey) out.survey = survey;
  const entryId = entry ? str(entry.id) : undefined;
  if (entry && entryId !== undefined) {
    const version = str(entry.version);
    const url = str(entry.url);
    out.entry = {
      id: entryId,
      title: strOr(entry.title, ''),
      labels: strings(entry.labels),
      doc: parseDoc(entry.doc),
      ...(version !== undefined ? { version } : {}),
      ...(url !== undefined ? { url } : {}),
    };
  }
  return out;
}


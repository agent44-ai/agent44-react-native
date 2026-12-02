import { bool, date, integer, list, obj, str, strOr, type Json } from '../core/json';
import { parseDoc, parseMediaResolver, type Doc, type MediaResolver } from './doc';

/** The help center's name and look (`GET /v1/help`). */
export interface HelpCenterInfo {
  name: string;
  locale: string;
  url: string;
  brandColor?: string;
  heroTitle: string;
  searchPlaceholder: string;
  /** Ask AI is on for this help center. */
  aiAnswers: boolean;
  aiIntro: string;
  contactUrl?: string;
  contactLabel: string;
  /** Sections of the help center; the first is home. One tab means no tab bar. */
  tabs: HelpTab[];
}

export interface HelpTab {
  id: string;
  name: string;
}

export interface HelpCollection {
  id: string;
  tabId?: string;
  /** The parent collection for a sub-collection (up to three levels). */
  parentId?: string;
  name: string;
  description?: string;
  icon?: string;
  articleCount: number;
}

/** An article in a list or search result. */
export interface HelpArticleSummary {
  /** The article's public id (10 characters). */
  id: string;
  title: string;
  excerpt?: string;
  tabId?: string;
  collectionId?: string;
  featured: boolean;
  updatedAt?: Date;
  /** The article's web page. */
  url: string;
  /** Search results only: text around the match, with matches between « and ». */
  snippet?: string;
}

export interface HelpHeading {
  id: string;
  text: string;
  level: number;
}

export interface HelpArticle extends HelpArticleSummary {
  author?: string;
  headings: HelpHeading[];
  doc: Doc;
  media: MediaResolver;
}

/** One event of an Ask AI answer, as it streams in. */
export type AskEvent =
  /** The articles the answer is drawn from. A second, empty list after text means the model declined: clear what was shown. */
  | { type: 'sources'; sources: AskSource[] }
  /** More answer text. Cites sources as `[n]`. */
  | { type: 'delta'; text: string }
  /** `answered` false when nothing in the help center answers the question. */
  | { type: 'done'; answered: boolean; answerId?: string }
  /** The answer couldn't be given. Ends the stream, like `done`. */
  | { type: 'failed'; limited: boolean; message: string; reason: AskFailure };

/** Why an Ask AI answer failed. */
export type AskFailure = 'rejected' | 'network' | 'interrupted' | 'unexpected';

export interface AskSource {
  n: number;
  title: string;
  href: string;
  heading?: string;
  /** The article's public id, to open it with `Agent44.showArticle`. */
  articleId?: string;
}

const optional = <K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, string>);

export function parseHelpCenterInfo(json: Json): HelpCenterInfo {
  return {
    name: strOr(json.name, 'Help'),
    locale: strOr(json.locale, 'en'),
    url: strOr(json.url, ''),
    ...optional('brandColor', str(json.brand_color)),
    heroTitle: strOr(json.hero_title, 'How can we help?'),
    searchPlaceholder: strOr(json.search_placeholder, 'Search for articles'),
    aiAnswers: bool(json.ai_answers),
    aiIntro: strOr(json.ai_intro, ''),
    ...optional('contactUrl', str(json.contact_url)),
    contactLabel: strOr(json.contact_label, 'Contact us'),
    tabs: list(json.tabs, (t): HelpTab | undefined => {
      const id = str(t.id);
      return id === undefined ? undefined : { id, name: strOr(t.name, '') };
    }),
  };
}

export function parseHelpCollection(json: Json): HelpCollection | undefined {
  const id = str(json.id);
  if (id === undefined) return undefined;
  return {
    id,
    ...optional('tabId', str(json.tab_id)),
    ...optional('parentId', str(json.parent_id)),
    name: strOr(json.name, ''),
    ...optional('description', str(json.description)),
    ...optional('icon', str(json.icon)),
    articleCount: integer(json.article_count) ?? 0,
  };
}

export function parseArticleSummary(json: Json): HelpArticleSummary | undefined {
  const id = str(json.id);
  if (id === undefined) return undefined;
  const updatedAt = date(json.updated_at);
  return {
    id,
    title: strOr(json.title, ''),
    ...optional('excerpt', str(json.excerpt)),
    ...optional('tabId', str(json.tab_id)),
    ...optional('collectionId', str(json.collection_id)),
    featured: bool(json.featured),
    ...(updatedAt ? { updatedAt } : {}),
    url: strOr(json.url, ''),
    ...optional('snippet', str(json.snippet)),
  };
}

export function parseArticle(json: Json): HelpArticle | undefined {
  const summary = parseArticleSummary(json);
  if (!summary) return undefined;
  const author = typeof json.author === 'string' ? json.author : str(obj(json.author)?.name);
  return {
    ...summary,
    ...optional('author', author),
    headings: list(json.headings, (h): HelpHeading | undefined => {
      const id = str(h.id);
      return id === undefined ? undefined : { id, text: strOr(h.text, ''), level: integer(h.level) ?? 2 };
    }),
    doc: parseDoc(json.doc),
    media: parseMediaResolver(json),
  };
}

const articlePath = /\/help-center\/articles\/([0-9a-z]{10})(?:-[^/?#]*)?(?:[?#].*)?$/;

/** The public id in a help center article URL (`…/help-center/articles/<id>-<slug>`). */
export const publicArticleId = (href: string): string | undefined => articlePath.exec(href)?.[1];

export function parseAskSource(json: Json): AskSource | undefined {
  const n = integer(json.n);
  const href = str(json.href);
  if (n === undefined || href === undefined) return undefined;
  return {
    n,
    title: strOr(json.title, ''),
    href,
    ...optional('heading', str(json.heading)),
    ...optional('articleId', str(json.publicId) ?? publicArticleId(href)),
  };
}

/** One NDJSON line of `/v1/help/ask` as an event; undefined for lines the SDK doesn't know (the `{"status":"thinking"}` heartbeat). */
export function parseAskEvent(json: Json): AskEvent | undefined {
  if (Array.isArray(json.sources)) return { type: 'sources', sources: list(json.sources, parseAskSource) };
  if (typeof json.delta === 'string') return { type: 'delta', text: json.delta };
  if (json.done === true) {
    const answerId = str(json.answerId);
    return { type: 'done', answered: bool(json.answered), ...(answerId !== undefined ? { answerId } : {}) };
  }
  if (typeof json.error === 'string') {
    return {
      type: 'failed',
      limited: json.error === 'limit',
      message: strOr(json.message, 'AI answers are unavailable right now'),
      reason: 'rejected',
    };
  }
  return undefined;
}

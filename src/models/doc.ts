import { integer, list, obj, str, type Json } from '../core/json';

/**
 * Rich content from agent44 (changelog updates, posts, What's New, help articles):
 * ProseMirror (Tiptap) JSON limited to a fixed set of nodes and marks. Anything
 * unknown is kept and skipped when drawn, so newer content never breaks an older SDK.
 */
export interface Doc {
  content: DocNode[];
}

export interface DocNode {
  /** `paragraph`, `heading`, `text`, `bulletList`, `image`, `callout`, `table`… */
  type: string;
  attrs: Json;
  content: DocNode[];
  /** For `text` nodes. */
  text?: string;
  marks: DocMark[];
}

export interface DocMark {
  /** `bold`, `italic`, `underline`, `strike`, `code` or `link` (with `href`). */
  type: string;
  attrs: Json;
}

export const emptyDoc: Doc = { content: [] };

export function parseDocNode(json: Json): DocNode | undefined {
  const type = str(json.type);
  if (type === undefined) return undefined;
  const node: DocNode = {
    type,
    attrs: obj(json.attrs) ?? {},
    content: list(json.content, parseDocNode),
    marks: list(json.marks, (m): DocMark | undefined => {
      const t = str(m.type);
      return t === undefined ? undefined : { type: t, attrs: obj(m.attrs) ?? {} };
    }),
  };
  const text = str(json.text);
  if (text !== undefined) node.text = text;
  return node;
}

export function parseDoc(value: unknown): Doc {
  const json = obj(value);
  if (!json) return emptyDoc;
  return { content: list(json.content, parseDocNode) };
}

export const nodeAttr = (node: DocNode, key: string): string | undefined => str(node.attrs[key]);
export const nodeIntAttr = (node: DocNode, key: string): number | undefined => integer(node.attrs[key]);

export function nodePlainText(node: DocNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const sep = node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock' ? '' : '\n';
  return node.content.map(nodePlainText).join(sep);
}

/** All the text, for previews. */
export const docPlainText = (doc: Doc): string =>
  doc.content
    .map(nodePlainText)
    .filter((t) => t !== '')
    .join('\n');

/**
 * Turns image `src` paths in a Doc into URLs: the path with `media_prefix` replaced by
 * `media_base`. Images can be resized with `?w=` (64…2048).
 */
export interface MediaResolver {
  base?: string;
  prefix?: string;
}

export const noMedia: MediaResolver = {};
export const MEDIA_WIDTHS = [64, 128, 256, 512, 1024, 2048];

export function parseMediaResolver(json: Json): MediaResolver {
  const base = str(json.media_base);
  const prefix = str(json.media_prefix);
  return { ...(base !== undefined ? { base } : {}), ...(prefix !== undefined ? { prefix } : {}) };
}

/** The URL for `src`, sized to at least `width` × `pixelRatio` when it's agent44's media. */
export function resolveMedia(media: MediaResolver, src: string | undefined, width?: number, pixelRatio = 1): string | undefined {
  if (!src) return undefined;
  let url: string;
  if (src.startsWith('https://') || src.startsWith('http://')) {
    url = src;
  } else if (media.base !== undefined && media.prefix !== undefined && src.startsWith(media.prefix)) {
    url = `${media.base}${src.slice(media.prefix.length)}`;
  } else {
    return undefined;
  }
  if (width === undefined || media.base === undefined || !url.startsWith(media.base)) return url;
  const wanted = width * pixelRatio;
  const w = MEDIA_WIDTHS.find((x) => x >= wanted) ?? MEDIA_WIDTHS[MEDIA_WIDTHS.length - 1];
  return `${url}${url.includes('?') ? '&' : '?'}w=${w}`;
}

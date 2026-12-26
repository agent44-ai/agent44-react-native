import { bool, date, integer, list, str, strOr, type Json } from '../core/json';

/**
 * Rich content in a chat message: what a workflow sends, or what the app shows
 * locally with `Agent44.showMessage`. On the wire it's the message's `content` object,
 * with a `type` key.
 */
export type MessageContent =
  | TextContent
  | FileContent
  | AnimationContent
  | AudioContent
  | PickerContent
  | FieldContent
  | CarouselContent
  | ConfirmContent;

export interface TextContent {
  type: 'text';
  text: string;
}

export interface FileContent {
  type: 'file';
  name: string;
  url: string;
  mimeType: string;
}

/** A GIF or other animated image. */
export interface AnimationContent {
  type: 'animation';
  url: string;
  mimeType?: string;
}

export interface AudioContent {
  type: 'audio';
  url: string;
  mimeType: string;
  /** Length in seconds. */
  duration: number;
}

/**
 * How a picker is drawn: buttons inside the message (the default), or quick replies,
 * chips over the message box for the newest message only, gone once answered.
 */
export type PickerStyle = 'buttons' | 'quick_replies';

/** A question with buttons to choose from. The user's choice is sent as their reply. */
export interface PickerContent {
  type: 'picker';
  /** Your id for the question, reported back in `PickerAnswered`. */
  id: string;
  text: string;
  choices: PickerChoice[];
  required?: boolean;
  /** `'quick_replies'` draws the choices as chips over the message box. Undefined means buttons. */
  style?: PickerStyle;
}

export interface PickerChoice {
  value: string;
  label: string;
  selected?: boolean;
  /** An emoji shown before the label. */
  icon?: string;
}

/** A question with a text box. The answer is sent as the user's reply. */
export interface FieldContent {
  type: 'field';
  /** Your id for the question, reported back in `FieldSubmitted`. */
  id: string;
  text: string;
  /** The text box's placeholder. */
  explain: string;
  /** The answer already given, if any. */
  value?: string;
  required?: boolean;
  /** `email` for a workflow's Email question (draw it with an email keyboard). */
  format?: 'email';
}

/** Cards the user swipes through, each with links. */
export interface CarouselContent {
  type: 'carousel';
  text: string;
  targets: CarouselTarget[];
}

export interface CarouselTarget {
  title: string;
  description: string;
  /** An image URL for the top of the card. */
  image?: string;
  actions?: CarouselAction[];
}

export interface CarouselAction {
  label: string;
  url: string;
}

/** Where a confirm card stands. Any status this version doesn't know reads as `expired`. */
export type ConfirmStatus = 'waiting' | 'confirmed' | 'done' | 'failed' | 'cancelled' | 'expired';
const confirmStatuses: readonly ConfirmStatus[] = ['waiting', 'confirmed', 'done', 'failed', 'cancelled', 'expired'];

/**
 * The AI agent asking the user to confirm an action it would take for them (cancel a
 * subscription, change a booking). Nothing happens until they tap `confirmLabel`; typing
 * "yes" doesn't count. Answer with `ConversationsApi.confirm`.
 */
export interface ConfirmContent {
  type: 'confirm';
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  /** When the card stops taking an answer; undefined when agent44 didn't say. */
  expiresAt?: Date;
  status: ConfirmStatus;
}

/** Whether a confirm card's buttons still do something at `now`. */
export const isConfirmOpen = (card: ConfirmContent, now: Date = new Date()): boolean =>
  card.status === 'waiting' && (card.expiresAt === undefined || now.getTime() < card.expiresAt.getTime());

/** The user's answer to a picker or field, sent with their reply message. */
export interface ContentAnswer {
  /** The picker's or field's id. */
  id: string;
  /** The choice's value, or the text typed. */
  value: string;
  /** The server message that asked, when it came from the server (a workflow). */
  messageId?: string;
}

/** A plain-text version, for previews and screen readers. */
export function contentSummary(content: MessageContent): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'file':
      return content.name;
    case 'animation':
      return 'GIF';
    case 'audio':
      return 'Audio';
    case 'picker':
    case 'field':
    case 'carousel':
      return content.text;
    case 'confirm':
      return content.body ? `${content.title}\n${content.body}` : content.title;
  }
}

/** The choice already made, if any. */
export const selectedChoice = (picker: PickerContent): PickerChoice | undefined => picker.choices.find((c) => c.selected);

/** Whether the picker's choices are quick replies (chips over the message box). */
export const isQuickReplies = (content: MessageContent | undefined): content is PickerContent =>
  content?.type === 'picker' && content.style === 'quick_replies';

/** The picker with `value` chosen (and nothing else), as agent44 marks an answer. */
export const answeredPicker = (picker: PickerContent, value: string): PickerContent => ({
  ...picker,
  choices: picker.choices.map((c) => ({ ...c, selected: c.value === value })),
});

/** Undefined for an unknown or malformed type, so newer servers never crash older apps. */
export function parseMessageContent(json: Json): MessageContent | undefined {
  switch (json.type) {
    case 'text': {
      const text = str(json.text);
      return text === undefined ? undefined : { type: 'text', text };
    }
    case 'file': {
      const url = str(json.url);
      return url === undefined
        ? undefined
        : { type: 'file', name: strOr(json.name, 'file'), url, mimeType: strOr(json.mime_type, 'application/octet-stream') };
    }
    case 'animation': {
      const url = str(json.url);
      return url === undefined ? undefined : { type: 'animation', url, mimeType: strOr(json.mime_type, 'image/gif') };
    }
    case 'audio': {
      const url = str(json.url);
      return url === undefined
        ? undefined
        : { type: 'audio', url, mimeType: strOr(json.mime_type, 'audio/mpeg'), duration: integer(json.duration) ?? 0 };
    }
    case 'picker': {
      const id = str(json.id);
      const choices = list(json.choices, (c): PickerChoice | undefined => {
        const value = str(c.value);
        if (value === undefined) return undefined;
        const icon = str(c.icon);
        return { value, label: strOr(c.label, value), selected: bool(c.selected), ...(icon !== undefined ? { icon } : {}) };
      });
      if (id === undefined || choices.length === 0) return undefined;
      return {
        type: 'picker',
        id,
        text: strOr(json.text, ''),
        choices,
        required: bool(json.required),
        ...(json.style === 'quick_replies' ? { style: 'quick_replies' as const } : {}),
      };
    }
    case 'field': {
      const id = str(json.id);
      if (id === undefined) return undefined;
      const value = str(json.value);
      return {
        type: 'field',
        id,
        text: strOr(json.text, ''),
        explain: strOr(json.explain, ''),
        ...(value !== undefined ? { value } : {}),
        required: bool(json.required),
        ...(json.format === 'email' ? { format: 'email' as const } : {}),
      };
    }
    case 'carousel': {
      const targets = list(json.targets, (t): CarouselTarget | undefined => {
        const title = str(t.title);
        if (title === undefined) return undefined;
        const image = str(t.image);
        return {
          title,
          description: strOr(t.description, ''),
          ...(image !== undefined ? { image } : {}),
          actions: list(t.actions, (a): CarouselAction | undefined => {
            const url = str(a.url);
            return url === undefined ? undefined : { label: strOr(a.label, url), url };
          }),
        };
      });
      return targets.length === 0 ? undefined : { type: 'carousel', text: strOr(json.text, ''), targets };
    }
    case 'confirm': {
      const title = str(json.title);
      if (title === undefined) return undefined;
      const status = confirmStatuses.find((s) => s === json.status) ?? 'expired';
      const expiresAt = date(json.expires_at);
      return {
        type: 'confirm',
        title,
        body: strOr(json.body, ''),
        confirmLabel: strOr(json.confirm_label, 'Confirm'),
        cancelLabel: strOr(json.cancel_label, 'Cancel'),
        ...(expiresAt !== undefined ? { expiresAt } : {}),
        status,
      };
    }
    default:
      return undefined;
  }
}

/** The wire form of `content` (snake_case keys). */
export function messageContentToJson(content: MessageContent): Json {
  switch (content.type) {
    case 'text':
      return { type: 'text', text: content.text };
    case 'file':
      return { type: 'file', name: content.name, url: content.url, mime_type: content.mimeType };
    case 'animation':
      return { type: 'animation', url: content.url, mime_type: content.mimeType ?? 'image/gif' };
    case 'audio':
      return { type: 'audio', url: content.url, mime_type: content.mimeType, duration: content.duration };
    case 'picker':
      return {
        type: 'picker',
        id: content.id,
        text: content.text,
        required: content.required ?? false,
        ...(content.style === 'quick_replies' ? { style: 'quick_replies' } : {}),
        choices: content.choices.map((c) => ({
          value: c.value,
          label: c.label,
          selected: c.selected ?? false,
          ...(c.icon !== undefined ? { icon: c.icon } : {}),
        })),
      };
    case 'field':
      return {
        type: 'field',
        id: content.id,
        text: content.text,
        explain: content.explain,
        required: content.required ?? false,
        ...(content.value !== undefined ? { value: content.value } : {}),
        ...(content.format !== undefined ? { format: content.format } : {}),
      };
    case 'carousel':
      return {
        type: 'carousel',
        text: content.text,
        targets: content.targets.map((t) => ({
          title: t.title,
          description: t.description,
          ...(t.image !== undefined ? { image: t.image } : {}),
          actions: (t.actions ?? []).map((a) => ({ label: a.label, url: a.url })),
        })),
      };
    case 'confirm':
      return {
        type: 'confirm',
        title: content.title,
        body: content.body,
        confirm_label: content.confirmLabel,
        cancel_label: content.cancelLabel,
        ...(content.expiresAt !== undefined ? { expires_at: content.expiresAt.toISOString() } : {}),
        status: content.status,
      };
  }
}

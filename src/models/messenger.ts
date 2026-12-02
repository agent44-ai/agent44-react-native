import { bool, integer, list, obj, str, strOr, type Json } from '../core/json';
import { parseMessageContent, type MessageContent, type PickerContent } from './content';
import { parseSenderKind, type SenderKind } from './conversation';

/** Which side of the screen the launcher sits on (Settings › Messenger). */
export type LauncherPosition = 'left' | 'right';

/** How long the team usually takes to reply, as set in Settings › Inbox. */
export type ReplyTime = 'minutes' | 'hour' | 'hours' | 'day';

export interface TeamMember {
  name: string;
  avatarUrl?: string;
}

export interface MessengerHelpCenter {
  name: string;
  url: string;
  aiAnswers: boolean;
  searchPlaceholder: string;
}

/** The workspace's messenger: name, look and availability (`GET /v1/messenger`). */
export interface MessengerSettings {
  name: string;
  logoUrl?: string;
  /** Lowercase hex such as `#2f6bff`, or undefined for the default. */
  brandColor?: string;
  /** Someone is within office hours right now. */
  teamOnline: boolean;
  replyTime: ReplyTime;
  /** A ready-made sentence such as "Usually replies in a few minutes". */
  expectedReply: string;
  /** The AI agent's name when it answers first. */
  aiAgentName?: string;
  /** Closed conversations ask for a rating. */
  csat: boolean;
  greeting: string;
  intro: string;
  showHelp: boolean;
  /** Whether the messenger has an Updates tab (Design studio › Messenger); the newest update still shows on Home. True from a server that doesn't send it. */
  showUpdates: boolean;
  helpCenter?: MessengerHelpCenter;
  /** Up to three teammates to show in the chat's header. */
  team: TeamMember[];
  position: LauncherPosition;
  /** Whether agent44 stores a message once per client id, so a send can be made again safely. */
  idempotentSends: boolean;
  /**
   * What a new chat opens with: a workflow's greeting and a question with quick replies
   * (AI agent › Workflows). Undefined when the workspace has none for this app.
   */
  starter?: WorkflowStarter;
}

/**
 * What a new chat opens with (`starter` on `GET /v1/messenger`): a workflow's greeting,
 * then a question whose choices are quick replies. The same for every user of the app,
 * and nothing is stored until the user answers: send `starterAnswer(starter, choice)`
 * with the chat's first message (`ConversationsApi.create`'s `starter`), and agent44
 * writes the greeting, the question and what the workflow says next into the new
 * conversation.
 */
export interface WorkflowStarter {
  /** The workflow's id (its slug). */
  workflow: string;
  /** The published version shown, sent back so agent44 knows which one the user saw. */
  version: number;
  /** Who the messages are from: the AI agent's name, or the workspace's. */
  senderName: string;
  senderKind: SenderKind;
  /** The greeting's contents, then the question (the last one). */
  messages: MessageContent[];
}

/** A starter the user answered, sent with the chat's first message. */
export interface StarterAnswer {
  workflow: string;
  version: number;
  /** The tapped quick reply's value, or null when the user typed their message. */
  choice: string | null;
}

/** The answer to send back: `choice` is the tapped quick reply's value; leave it out when the user typed. */
export const starterAnswer = (starter: WorkflowStarter, choice?: string): StarterAnswer => ({
  workflow: starter.workflow,
  version: starter.version,
  choice: choice ?? null,
});

/** The starter's question: the last message, when it's a picker. */
export function starterQuestion(starter: WorkflowStarter): PickerContent | undefined {
  const last = starter.messages[starter.messages.length - 1];
  return last?.type === 'picker' ? last : undefined;
}

/** Undefined unless `value` is a starter this SDK can draw. */
export function parseWorkflowStarter(value: unknown): WorkflowStarter | undefined {
  const json = obj(value);
  if (!json) return undefined;
  const workflow = str(json.workflow);
  const version = integer(json.version);
  const sender = obj(json.sender) ?? {};
  const messages = list(json.messages, parseMessageContent);
  if (workflow === undefined || version === undefined || messages.length === 0) return undefined;
  return {
    workflow,
    version,
    senderName: strOr(sender.name, ''),
    senderKind: parseSenderKind(sender.kind) ?? 'workflow',
    messages,
  };
}

/** A stored `StarterAnswer` (the outbox's), or undefined. */
export function parseStarterAnswer(value: unknown): StarterAnswer | undefined {
  const json = obj(value);
  const workflow = json ? str(json.workflow) : undefined;
  const version = json ? integer(json.version) : undefined;
  if (!json || workflow === undefined || version === undefined) return undefined;
  return { workflow, version, choice: str(json.choice) ?? null };
}

const REPLY_TIMES: ReplyTime[] = ['minutes', 'hour', 'hours', 'day'];

export function parseMessengerSettings(json: Json): MessengerSettings {
  const team = obj(json.team) ?? {};
  const messenger = obj(json.messenger) ?? {};
  const help = obj(json.help_center);
  const replyTime = REPLY_TIMES.find((v) => v === team.reply_time) ?? 'hours';
  const out: MessengerSettings = {
    name: strOr(json.name, ''),
    teamOnline: bool(team.online),
    replyTime,
    expectedReply: strOr(team.expected_reply, ''),
    csat: bool(json.csat),
    greeting: strOr(messenger.greeting, ''),
    intro: strOr(messenger.intro, ''),
    showHelp: bool(messenger.show_help, true),
    showUpdates: bool(messenger.show_updates, true),
    team: list(team.avatars, (m): TeamMember | undefined => {
      const name = str(m.name);
      if (name === undefined) return undefined;
      const avatarUrl = str(m.avatar_url);
      return avatarUrl === undefined ? { name } : { name, avatarUrl };
    }).slice(0, 3),
    position: messenger.position === 'left' ? 'left' : 'right',
    idempotentSends: bool(json.idempotent_sends),
  };
  const logo = str(json.logo_url);
  if (logo !== undefined) out.logoUrl = logo;
  const brand = str(json.brand_color);
  if (brand !== undefined) out.brandColor = brand;
  const ai = str(obj(json.ai_agent)?.name);
  if (ai !== undefined) out.aiAgentName = ai;
  const starter = parseWorkflowStarter(json.starter);
  if (starter !== undefined) out.starter = starter;
  if (help) {
    out.helpCenter = {
      name: strOr(help.name, ''),
      url: strOr(help.url, ''),
      aiAnswers: bool(help.ai_answers),
      searchPlaceholder: strOr(help.search_placeholder, 'Search for help'),
    };
  }
  return out;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const replyWords = /\b(repl(y|ies|ied)|respond(s|ed)?|response|answer(s|ed)?|get back)\b/;
const timeWords = /\b(minutes?|mins?|hours?|days?|business day|soon|shortly|moment|instantly|right away|asap|within|same day|today)\b/;

/** Whether `intro` already says when the team replies, so a note with `expectedReply` would say it twice. */
export function introMentionsReplyTime(settings: MessengerSettings): boolean {
  const text = words(settings.intro);
  if (text === '') return false;
  const expected = words(settings.expectedReply);
  if (expected !== '' && text.includes(expected)) return true;
  return replyWords.test(text) && timeWords.test(text);
}

import { ConversationsApi } from '../api/conversations';
import type { Agent44Client, LocalMessage } from '../client';
import {
  answeredPicker,
  isQuickReplies,
  type ConfirmContent,
  type ContentAnswer,
  type FieldContent,
  type MessageContent,
  type PickerChoice,
  type PickerContent,
} from '../models/content';
import {
  isClosed,
  isFromUser,
  type Attachment,
  type Conversation,
  type Message,
  type MessageSource,
  type SavedEmail,
  type SenderKind,
} from '../models/conversation';
import type { Agent44Event } from '../models/events';
import { starterAnswer, type MessengerSettings, type WorkflowStarter } from '../models/messenger';
import { openConversations } from '../ui/routes';
import { MessageOutbox, type OutboxSent, type OutgoingAttachment, type OutgoingMessage } from './outbox';

/** One bubble in the thread: a message from agent44, one the app showed locally, or one on its way. */
export interface ChatEntry {
  id: string;
  author: 'user' | 'agent' | 'teammate';
  authorName?: string;
  avatarUrl?: string;
  /** For the team's side: the AI agent or a workflow (`Message.senderKind`). */
  senderKind?: SenderKind;
  body: string;
  attachments: Array<Attachment & { localUri?: string }>;
  sources: MessageSource[];
  content?: MessageContent;
  createdAt: Date;
  /** Shown by the app with `showMessage` or `welcomeMessages`: never sent to agent44. */
  isLocal: boolean;
  /** From the messenger's starter, drawn before the conversation exists. */
  isStarter?: boolean;
  /** The user's unsent message's client id, when it's on its way or failed. */
  clientId?: string;
  outgoing?: { status: OutgoingMessage['status']; retryable: boolean };
}

export interface ChatControllerOptions {
  conversationId?: string;
  /** Find the user's latest open conversation, else start a new one. */
  resumeLatest?: boolean;
  /** How often to check for new messages while the chat is visible (ms). Default 4 s. */
  pollIntervalMs?: number;
  describe: (error: unknown) => string;
}

export const MIN_POLL_MS = 2000;
export const MAX_POLL_MS = 60_000;

/**
 * The chat's state and behaviour, without any drawing: a port of agent44-flutter's
 * `_ConversationScreenState`. Polls with `?since=` while visible (sooner when
 * `X-A44-Poll-After` asks, backing off after failures), pages back with `before`,
 * settles the outbox's messages when they come back, marks replies read and reports
 * `chatOpened`, `chatClosed`, `messageReceived`, `pickerAnswered` and `fieldSubmitted`.
 */
export class ChatController {
  readonly pollIntervalMs: number;
  id?: string;
  startedNew: boolean;
  conversation?: Conversation;
  messages: Message[] = [];
  settings?: MessengerSettings;
  loadError?: unknown;
  answerError?: string;
  busyEntry?: string;
  loading = false;
  loadedOnce = false;
  hasOlder = false;
  loadingOlder = false;
  olderError?: unknown;

  private readonly answered = new Map<string, MessageContent>();
  /** When the chat opened: the time the messenger's starter is drawn at. */
  private readonly openedAt = new Date();
  private readonly localImages = new Map<string, string>();
  private readonly sentHere = new Set<string>();
  private resolving?: Promise<void>;
  private openedReported = false;
  private thread: string;
  private cursor?: string;
  private poll?: ReturnType<typeof setTimeout>;
  private checking?: Promise<void>;
  private checkAgain = false;
  private checkAgainFull = false;
  private failures = 0;
  private visible = true;
  private registered?: string;
  private disposed = false;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(
    private readonly client: Agent44Client,
    private readonly options: ChatControllerOptions,
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? 4000;
    this.id = options.conversationId;
    this.startedNew = options.conversationId === undefined && !options.resumeLatest;
    this.thread = this.id ?? client.outbox.newThread;
    if (this.id !== undefined || options.resumeLatest) this.loading = true;
  }

  // ---- Lifecycle ------------------------------------------------------------------

  start(settings?: MessengerSettings): void {
    this.settings = settings;
    const client = this.client;
    this.unsubscribers.push(
      client.conversationActivity.subscribe((id) => {
        if (id === this.id) void this.refresh();
      }),
      client.localMessagesChanged.subscribe(() => this.changed()),
      client.outbox.changes.subscribe(() => this.changed()),
      client.outbox.sent.subscribe((sent) => this.onSent(sent)),
    );
    client.conversations.settings().then(
      (s) => {
        this.settings = s;
        this.changed();
      },
      () => undefined,
    );
    if (this.id === undefined && this.options.resumeLatest) {
      // Written while the conversation is looked up: shown at once, sent to the one found.
      client.outbox.hold(this.thread);
      this.resolving = this.resolveLatest();
    } else {
      this.reportOpened();
      client.outbox.retryFailed(this.thread);
      if (this.id !== undefined) void this.refresh(true);
    }
    this.syncOpen();
  }

  dispose(): void {
    if (this.disposed) return;
    this.reportOpened();
    this.client.emit({ type: 'chatClosed', conversationId: this.id });
    this.disposed = true;
    this.track(undefined);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    if (this.poll) clearTimeout(this.poll);
    this.listeners.clear();
  }

  /** On screen and in the foreground: polls. Covered, hidden or in the background: waits. */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.syncOpen();
    if (visible && this.id !== undefined && this.loadedOnce) {
      void this.refresh();
      this.client.outbox.retryFailed(this.thread);
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Bumps with each change (for `useSyncExternalStore`). */
  get snapshot(): number {
    return this.version;
  }

  private changed(): void {
    if (this.disposed) return;
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  private emit(event: Agent44Event): void {
    this.client.emit(event);
  }

  private reportOpened(): void {
    if (this.openedReported) return;
    this.openedReported = true;
    this.emit({ type: 'chatOpened', conversationId: this.id });
  }

  private syncOpen(): void {
    this.track(this.visible ? this.id : undefined);
  }

  private track(id: string | undefined): void {
    if (this.registered === id) return;
    if (this.registered !== undefined) openConversations.remove(this.registered);
    if (id !== undefined) openConversations.add(id);
    this.registered = id;
  }

  private async resolveLatest(): Promise<void> {
    let id: string | undefined;
    try {
      const conversations = await withTimeout(this.client.conversations.list(), 10_000);
      id = conversations.find((c) => !isClosed(c))?.id;
    } catch {
      // Offline or too slow: start a new one; sending tells the user what's wrong.
    }
    this.client.outbox.release(this.thread, id);
    this.thread = this.client.outbox.resolve(this.thread);
    this.client.outbox.retryFailed(this.thread);
    this.resolving = undefined;
    if (this.disposed) return;
    this.id = id;
    this.startedNew = id === undefined;
    this.loading = id !== undefined;
    this.syncOpen();
    this.reportOpened();
    this.changed();
    if (id !== undefined) void this.refresh(true);
  }

  // ---- Loading --------------------------------------------------------------------

  /** Checks for new messages now (a full reload with `full`). Calls during a check run once after it. */
  refresh(full = false): Promise<void> {
    if (this.checking) {
      this.checkAgain = true;
      this.checkAgainFull ||= full;
      return this.checking;
    }
    if (this.id === undefined || this.disposed) return Promise.resolve();
    if (this.poll) clearTimeout(this.poll);
    const run = (async () => {
      let nextFull = full;
      do {
        this.checkAgain = this.checkAgainFull = false;
        const next = await this.check(nextFull);
        nextFull = this.checkAgainFull;
        if (!this.checkAgain) this.schedulePoll(next);
      } while (this.checkAgain && !this.disposed);
      this.checking = undefined;
    })();
    this.checking = run;
    return run;
  }

  private schedulePoll(delay: number): void {
    if (this.poll) clearTimeout(this.poll);
    if (this.disposed || this.id === undefined) return;
    this.poll = setTimeout(() => {
      if (this.disposed) return;
      if (this.visible) void this.refresh();
      else this.schedulePoll(MAX_POLL_MS);
    }, delay);
  }

  /** The wait before the next poll: the server's suggestion, clamped, or backing off after failures. */
  nextPoll(suggested: number | undefined): number {
    if (this.failures > 0) return Math.min(MAX_POLL_MS, this.pollIntervalMs * (1 << Math.min(6, this.failures)));
    if (suggested === undefined) return this.pollIntervalMs;
    return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, suggested));
  }

  private async check(full: boolean): Promise<number> {
    const id = this.id;
    if (id === undefined || this.disposed) return this.pollIntervalMs;
    try {
      const since = full ? undefined : this.cursor;
      const thread = await this.client.conversations.get(id, since !== undefined ? { since } : {});
      if (this.disposed) return this.pollIntervalMs;
      const recovered = this.failures > 0;
      this.failures = 0;
      const last = thread.messages[thread.messages.length - 1];
      if (last) this.cursor = last.createdAtRaw;
      const known = new Set(this.messages.map((m) => m.id));
      const fresh = thread.messages.filter((m) => !known.has(m.id));
      const announce = this.loadedOnce;
      const kept = since === undefined ? this.olderThan(thread.messages) : [];
      this.loadError = undefined;
      this.loading = false;
      this.loadedOnce = true;
      if (full) {
        // Just sent from here, and newer than this page: the page was read before it was stored.
        const page = new Set(thread.messages.map((m) => m.id));
        const newest = last?.createdAt;
        const justSent = this.messages.filter(
          (m) => this.sentHere.has(m.id) && !page.has(m.id) && (newest === undefined || m.createdAt > newest),
        );
        this.messages = [...kept, ...thread.messages, ...justSent];
      } else {
        this.messages = [...this.messages, ...fresh].sort(byTime);
      }
      if (since === undefined && kept.length === 0) this.hasOlder = thread.hasMore;
      this.conversation = thread.conversation;
      this.changed();
      // A confirm card's action finished when the AI agent writes again: a poll only brings
      // new messages, so reload the page for the card's own new status.
      if (since !== undefined && fresh.some((m) => !isFromUser(m)) && this.messages.some(confirmRunning)) {
        this.checkAgain = this.checkAgainFull = true;
      }
      const ids = thread.messages.map((m) => m.clientId).filter((c): c is string => c !== undefined);
      this.client.outbox.settle(this.thread, ids);
      if (recovered) this.client.outbox.retryFailed(this.thread);
      if (announce) {
        for (const m of fresh) if (!isFromUser(m)) this.emit({ type: 'messageReceived', conversationId: id, message: m });
      }
      if (thread.conversation.unread || fresh.some((m) => !isFromUser(m))) {
        this.client.conversations.markRead(id).catch(() => undefined);
      }
      // A full page means more came than fit: fetch the rest straight away.
      if (since !== undefined && thread.hasMore && fresh.length > 0) return 0;
      return this.nextPoll(thread.pollAfterMs);
    } catch (e) {
      if (this.disposed) return this.pollIntervalMs;
      this.failures++;
      if (this.loading) {
        this.loadError = e;
        this.changed();
      }
      return this.nextPoll(undefined);
    }
  }

  private olderThan(page: Message[]): Message[] {
    const ids = new Set(page.map((m) => m.id));
    const first = this.messages.findIndex((m) => ids.has(m.id));
    return first <= 0 ? [] : this.messages.slice(0, first);
  }

  /** Loads the page before the oldest message shown (the user scrolled to the top). */
  async loadOlder(): Promise<void> {
    const id = this.id;
    const oldest = this.messages[0];
    if (id === undefined || !this.hasOlder || this.loadingOlder || this.olderError !== undefined || !oldest || this.disposed) return;
    this.loadingOlder = true;
    this.olderError = undefined;
    this.changed();
    try {
      const page = await this.client.conversations.get(id, { before: oldest.createdAtRaw, beforeId: oldest.id });
      if (this.disposed || this.id !== id || this.messages[0]?.id !== oldest.id) return;
      const known = new Set(this.messages.map((m) => m.id));
      const older = page.messages.filter((m) => !known.has(m.id));
      this.messages = [...older, ...this.messages];
      // A page with nothing new can't move the cursor, so asking again would loop.
      this.hasOlder = page.hasMore && older.length > 0;
    } catch (e) {
      this.olderError = e;
    } finally {
      this.loadingOlder = false;
      this.changed();
    }
  }

  retryOlder(): void {
    this.olderError = undefined;
    void this.loadOlder();
  }

  retryLoad(): void {
    this.loadError = undefined;
    this.loading = true;
    this.changed();
    void this.refresh(true);
  }

  // ---- Sending --------------------------------------------------------------------

  /**
   * Queues the user's message: on screen at once, sent in the background by the outbox.
   * A new chat that shows the messenger's starter opens its conversation from it (agent44
   * matches typed text to a choice's label).
   */
  queue(body: string, attachments: OutgoingAttachment[] = []): void {
    for (const a of attachments) if (a.localUri) this.localImages.set(a.id, a.localUri);
    const opening = this.opening;
    this.client.outbox.add(this.thread, body, attachments, opening ? starterAnswer(opening) : undefined);
  }

  /**
   * The messenger's starter, while this is a new chat that hasn't opened its conversation
   * yet: drawn as its sender's messages, its question's choices as quick replies. Once the
   * first message opens the conversation, agent44 has written the same messages, and the
   * thread shows them instead.
   */
  get opening(): WorkflowStarter | undefined {
    return this.startedNew && this.id === undefined && this.messages.length === 0 ? this.settings?.starter : undefined;
  }

  /** The newest bubble's question, when its choices are quick replies still waiting for an answer (not while closed). */
  quickReplies(entries: ChatEntry[]): { entry: ChatEntry; picker: PickerContent } | undefined {
    const last = entries[entries.length - 1];
    const content = last?.content;
    if (!last || this.isClosed || last.author === 'user' || !isQuickReplies(content) || content.choices.some((c) => c.selected)) {
      return undefined;
    }
    return { entry: last, picker: content };
  }

  private onSent(sent: OutboxSent): void {
    if (this.disposed || sent.thread !== this.client.outbox.resolve(this.thread)) return;
    this.thread = sent.thread;
    const { message, opened } = sent;
    if (message) this.sentHere.add(message.id);
    if (sent.started && opened) {
      this.id = opened.conversation.id;
      this.conversation = opened.conversation;
      this.loadedOnce = true;
      const known = new Set(this.messages.map((m) => m.id));
      const added = opened.messages.filter((m) => !known.has(m.id)).map((m) => (m.id === message?.id ? message : m));
      this.messages = [...this.messages, ...added].sort(byTime);
      this.hasOlder = opened.hasMore;
      this.olderError = undefined;
      this.syncOpen();
      this.changed();
      this.schedulePoll(this.soonAfterSend);
      if (!message) void this.refresh(true);
      return;
    }
    if (!message) return;
    if (!this.messages.some((m) => m.id === message.id)) {
      this.messages = [...this.messages, message].sort(byTime);
      this.changed();
    }
    if (this.conversation && isClosed(this.conversation)) void this.refresh(true);
    else if (!this.checking) this.schedulePoll(this.soonAfterSend);
  }

  private get soonAfterSend(): number {
    return this.pollIntervalMs > MAX_POLL_MS ? this.pollIntervalMs : 1000;
  }

  /** Sends a picker's or field's answer right away (not through the outbox: it changes the question). */
  private async sendAnswer(body: string, answer: ContentAnswer): Promise<void> {
    if (this.resolving) await this.resolving;
    if (this.disposed) return;
    const conversations = this.client.conversations;
    if (this.id === undefined) {
      const thread = await conversations.create({ body, answer });
      if (this.disposed) return;
      this.id = thread.conversation.id;
      this.conversation = thread.conversation;
      this.loadedOnce = true;
      this.messages = [...thread.messages];
      this.hasOlder = thread.hasMore;
      this.olderError = undefined;
      this.syncOpen();
      this.schedulePoll(this.pollIntervalMs);
      const sent = [...thread.messages].reverse().find(isFromUser) ?? thread.messages[thread.messages.length - 1];
      if (sent) this.emit({ type: 'messageSent', conversationId: thread.conversation.id, message: sent });
      else void this.refresh(true);
    } else {
      const id = this.id;
      const message = await conversations.send(id, { body, answer });
      if (this.disposed) return;
      if (!this.messages.some((m) => m.id === message.id)) this.messages = [...this.messages, message];
      this.emit({ type: 'messageSent', conversationId: id, message });
      if (this.conversation && isClosed(this.conversation)) void this.refresh(true);
      else if (!this.checking) this.schedulePoll(this.pollIntervalMs);
    }
    this.changed();
  }

  private async answer(entry: ChatEntry, label: string, answer: ContentAnswer, updated: MessageContent, event: Agent44Event): Promise<void> {
    this.busyEntry = entry.id;
    this.answerError = undefined;
    this.changed();
    try {
      await this.sendAnswer(label, answer);
      if (entry.isLocal) this.client.updateLocalMessage(entry.id, updated);
      else this.answered.set(entry.id, updated);
      this.emit(event);
    } catch (e) {
      this.answerError = this.options.describe(e);
    } finally {
      this.busyEntry = undefined;
      this.changed();
    }
  }

  choose(entry: ChatEntry, picker: PickerContent, choice: PickerChoice): Promise<void> {
    if (entry.isStarter) {
      // The starter's question: the choice opens the conversation, sent like a typed message.
      const opening = this.opening;
      if (!opening) return Promise.resolve();
      this.client.outbox.add(this.thread, choice.label, [], starterAnswer(opening, choice.value));
      this.emit({ type: 'pickerAnswered', pickerId: picker.id, value: choice.value, label: choice.label });
      return Promise.resolve();
    }
    return this.answer(
      entry,
      choice.label,
      { id: picker.id, value: choice.value, ...(entry.isLocal ? {} : { messageId: entry.id }) },
      answeredPicker(picker, choice.value),
      { type: 'pickerAnswered', pickerId: picker.id, value: choice.value, label: choice.label },
    );
  }

  submitField(entry: ChatEntry, field: FieldContent, value: string): Promise<void> {
    return this.answer(
      entry,
      value,
      { id: field.id, value, ...(entry.isLocal ? {} : { messageId: entry.id }) },
      { ...field, value },
      { type: 'fieldSubmitted', fieldId: field.id, value },
    );
  }

  /**
   * Confirm or Cancel on the AI agent's confirm card. Never repeated by itself: a refusal
   * (answered, expired, taken over) shows the card as it now stands.
   */
  async confirm(entry: ChatEntry, _card: ConfirmContent, confirm: boolean): Promise<void> {
    const id = this.id;
    if (id === undefined || entry.isLocal || this.busyEntry !== undefined) return;
    this.busyEntry = entry.id;
    this.answerError = undefined;
    this.changed();
    let updated: Message | undefined;
    try {
      updated = await this.client.conversations.confirm(id, entry.id, confirm);
    } catch (e) {
      updated = ConversationsApi.confirmRefusal(e);
      this.answerError = this.options.describe(e);
    }
    if (this.disposed) return;
    this.busyEntry = undefined;
    if (updated) {
      const card = updated;
      this.messages = this.messages.map((m) => (m.id === card.id ? card : m));
    }
    this.changed();
    // The AI agent writes how it went next.
    if (this.id === id && !this.checking) this.schedulePoll(this.soonAfterSend);
  }

  retry(entry: ChatEntry): void {
    if (entry.clientId) this.client.outbox.retry(this.thread, entry.clientId);
  }

  discard(entry: ChatEntry): void {
    if (entry.clientId) this.client.outbox.discard(this.thread, entry.clientId);
  }

  // ---- What's shown ---------------------------------------------------------------

  /** The thread's bubbles, oldest first; the user's unsent messages always last. */
  entries(): ChatEntry[] {
    const settings = this.settings;
    const name = settings?.aiAgentName ?? (settings && settings.name !== '' ? settings.name : undefined);
    const avatar = settings?.team[0]?.avatarUrl ?? settings?.logoUrl;
    const closed = this.conversation !== undefined && isClosed(this.conversation);
    const entries: ChatEntry[] = [
      ...this.messages.map((m) => this.fromMessage(m)),
      ...(this.startedNew ? this.client.welcomeMessages.map((m) => fromLocal(m, name, avatar)) : []),
      ...(this.opening ? starterEntries(this.opening, this.openedAt) : []),
      ...(closed ? [] : this.client.localMessages.map((m) => fromLocal(m, name, avatar))),
    ];
    entries.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const stored = new Set(this.messages.map((m) => m.clientId).filter((c): c is string => c !== undefined));
    for (const o of this.client.outbox.items(this.thread)) {
      if (!stored.has(o.clientId)) entries.push(fromOutgoing(o));
    }
    return entries;
  }

  private fromMessage(m: Message): ChatEntry {
    const content = this.answered.get(m.id) ?? m.content;
    return {
      id: m.id,
      author: m.author,
      authorName: m.authorName,
      avatarUrl: m.authorAvatarUrl,
      ...(m.senderKind !== undefined ? { senderKind: m.senderKind } : {}),
      // A quick-reply question's body also lists its choices, for apps that can't draw
      // them: the chips do that here, so the bubble shows the question alone.
      // A confirm card's body repeats its title and details as text: the card draws them.
      body: content?.type === 'confirm' ? '' : isQuickReplies(content) ? content.text : m.body,
      attachments: m.attachments.map((a) => ({ ...a, localUri: this.localImages.get(a.id) })),
      sources: m.sources,
      ...(content ? { content } : {}),
      createdAt: m.createdAt,
      isLocal: false,
      ...(m.clientId !== undefined ? { clientId: m.clientId } : {}),
    };
  }

  /** Who's writing a reply now (not while closed). */
  get typing(): Conversation['typing'] {
    return this.conversation && !isClosed(this.conversation) ? this.conversation.typing : undefined;
  }

  /** The user has written and nobody from the team has yet. */
  get waitingForTeam(): boolean {
    return (
      this.id !== undefined &&
      this.messages.length > 0 &&
      this.messages.every(isFromUser) &&
      !(this.conversation && isClosed(this.conversation)) &&
      this.typing === undefined
    );
  }

  get isClosed(): boolean {
    return this.conversation !== undefined && isClosed(this.conversation);
  }

  /**
   * Saves the address from the "Get the reply by email" card. It's kept by conversation for
   * as long as the app runs, so the line saying where replies go stays after the next read
   * stops asking.
   */
  async saveEmail(email: string): Promise<SavedEmail | undefined> {
    const id = this.conversation?.id;
    if (!id) return undefined;
    const saved = await this.client.conversations.saveEmail(id, email);
    savedEmails.set(id, saved);
    this.changed();
    return saved;
  }

  /** The address saved from this conversation's email card, if any. */
  get savedEmail(): SavedEmail | undefined {
    const id = this.conversation?.id;
    return id ? savedEmails.get(id) : undefined;
  }

  /** Whether the user closed this conversation's email card. */
  get emailCardDismissed(): boolean {
    const id = this.conversation?.id;
    return id ? dismissedEmailCards.has(id) : false;
  }

  dismissEmailCard(): void {
    const id = this.conversation?.id;
    if (!id) return;
    dismissedEmailCards.add(id);
    this.changed();
  }

  async rate(rating: number, comment?: string): Promise<void> {
    const id = this.conversation?.id;
    if (!id) return;
    await this.client.conversations.rate(id, rating, comment);
    await this.refresh(true);
  }
}

/** Addresses saved from the email card, and the cards closed, by conversation, while the app runs. */
const savedEmails = new Map<string, SavedEmail>();
const dismissedEmailCards = new Set<string>();

function fromLocal(m: LocalMessage, name: string | undefined, avatar: string | undefined): ChatEntry {
  return {
    id: m.id,
    author: 'teammate',
    ...(name !== undefined ? { authorName: name } : {}),
    ...(avatar !== undefined ? { avatarUrl: avatar } : {}),
    // A quick-reply question's chips are drawn over the message box: its bubble shows the question.
    body: isQuickReplies(m.content) ? m.content.text : '',
    attachments: [],
    sources: [],
    content: m.content,
    createdAt: m.createdAt,
    isLocal: true,
  };
}

/** The starter's messages, drawn as if its sender had written them at `at`. */
function starterEntries(starter: WorkflowStarter, at: Date): ChatEntry[] {
  return starter.messages.map((content, i) => ({
    id: `starter:${i}`,
    author: 'agent' as const,
    ...(starter.senderName !== '' ? { authorName: starter.senderName } : {}),
    senderKind: starter.senderKind,
    body: content.type === 'text' ? content.text : isQuickReplies(content) ? content.text : '',
    attachments: [],
    sources: [],
    ...(content.type !== 'text' ? { content } : {}),
    createdAt: at,
    isLocal: false,
    isStarter: true,
  }));
}

function fromOutgoing(o: OutgoingMessage): ChatEntry {
  return {
    id: `outgoing:${o.clientId}`,
    author: 'user',
    body: o.body,
    attachments: o.attachments.map((a) => ({ id: a.id, name: a.name, type: a.type, size: a.size, url: a.localUri ?? '', localUri: a.localUri })),
    sources: [],
    createdAt: o.createdAt,
    isLocal: false,
    clientId: o.clientId,
    outgoing: { status: o.status, retryable: MessageOutbox.isRetryable(o.error) },
  };
}

const byTime = (a: Message, b: Message): number => {
  const t = a.createdAt.getTime() - b.createdAt.getTime();
  return t !== 0 ? t : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** A confirm card the user confirmed, whose action hasn't reported back yet. */
function confirmRunning(m: Message): boolean {
  return m.content?.type === 'confirm' && m.content.status === 'confirmed';
}

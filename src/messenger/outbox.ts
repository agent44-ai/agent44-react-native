import { ConversationsApi } from '../api/conversations';
import { Agent44Error } from '../core/errors';
import { sdkError } from '../core/log';
import { Emitter } from '../core/observable';
import { isFromUser, withClientId, type ConversationThread, type Message } from '../models/conversation';
import { parseStarterAnswer, type StarterAnswer } from '../models/messenger';

/** Where a message the user sent stands until agent44 has it. */
export type OutgoingStatus = 'sending' | 'failed';

/** A file already uploaded for an outgoing message. */
export interface OutgoingAttachment {
  /** The upload's id. */
  id: string;
  name: string;
  type: string;
  size: number;
  /** The file on the device, to show in the bubble before the server's copy is fetched. In memory only. */
  localUri?: string;
}

/** A message the user sent that agent44 doesn't have yet. */
export interface OutgoingMessage {
  /** Its id here, and the message's `clientId` once it's sent. */
  clientId: string;
  body: string;
  attachments: OutgoingAttachment[];
  /** When the user pressed Send, on this device's clock. */
  createdAt: Date;
  status: OutgoingStatus;
  /** Why it failed. Undefined while sending, and for a message restored after a restart. */
  error?: unknown;
  /**
   * The messenger's starter the user answered with this message, when it's the first
   * message of a new chat that showed one. Sent with it when it opens the conversation.
   */
  starter?: StarterAnswer;
}

/** A message went in. */
export interface OutboxSent {
  /** The conversation's id. */
  thread: string;
  /** The thread's name when the message was written (a made-up one when this send opened the conversation). */
  from: string;
  started: boolean;
  item: OutgoingMessage;
  /** The stored message, under the item's client id. */
  message?: Message;
  /** The conversation as it was opened, when `started`. */
  opened?: ConversationThread;
}

const NEW_PREFIX = 'new:';

/**
 * The messages the user has sent that aren't in yet. Port of agent44-flutter's `MessageOutbox`:
 *
 * - One at a time per thread, in the order written. In a new chat the first message opens
 *   the conversation and the rest go into it.
 * - Every message has a client id, made before the first attempt and kept for every retry.
 *   It only retries unasked once agent44 has said it stores client ids (`serverDedupes`).
 * - A failure is kept, never dropped, and unsent messages are saved on the device.
 * - The server's copy wins: when the message comes back by any road, `settle` drops the local one.
 */
export class MessageOutbox {
  static readonly storageKey = 'outbox';

  private readonly api: ConversationsApi;
  private readonly read?: (key: string) => Promise<string | null | undefined>;
  private readonly write?: (key: string, value: string | null) => Promise<void>;
  private readonly onSent?: (sent: OutboxSent) => void;
  private readonly sleep: (ms: number) => Promise<void>;
  /** How long to wait before each automatic retry of a message that got no answer (ms). */
  readonly retryDelays: number[];

  private readonly lists = new Map<string, OutgoingMessage[]>();
  private readonly aliases = new Map<string, string>();
  private readonly running = new Set<string>();
  private readonly held = new Set<string>();
  /** Fires after every change to any thread's messages. */
  readonly changes = new Emitter<void>();
  /** Fires when a message went in, just before it leaves its thread's list. */
  readonly sent = new Emitter<OutboxSent>();
  private newSeq = 1;
  private saving: Promise<void> = Promise.resolve();
  private closed = false;
  private dedupes = false;

  constructor(options: {
    api: ConversationsApi;
    read?: (key: string) => Promise<string | null | undefined>;
    write?: (key: string, value: string | null) => Promise<void>;
    retryDelays?: number[];
    onSent?: (sent: OutboxSent) => void;
    sleep?: (ms: number) => Promise<void>;
  }) {
    this.api = options.api;
    this.read = options.read;
    this.write = options.write;
    this.retryDelays = options.retryDelays ?? [1000, 3000];
    this.onSent = options.onSent;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Whether agent44 stores a message once per client id. Turning true sends what was waiting for it. */
  get serverDedupes(): boolean {
    return this.dedupes;
  }

  set serverDedupes(value: boolean) {
    if (this.dedupes === value) return;
    this.dedupes = value;
    if (value) this.retryFailed();
  }

  /** The name of a chat that has no conversation yet. */
  get newThread(): string {
    return `${NEW_PREFIX}${this.newSeq}`;
  }

  static isNewThread(thread: string): boolean {
    return thread.startsWith(NEW_PREFIX);
  }

  /** Whether a send that failed with `error` can work if tried again as it is. */
  static isRetryable(error: unknown): boolean {
    return !(error instanceof Agent44Error) || error.isNetworkError || (error.statusCode ?? 0) >= 500;
  }

  /** A thread's current name: the conversation's id once a made-up name's chat has one. */
  resolve(thread: string): string {
    return this.aliases.get(thread) ?? thread;
  }

  /** The thread's unsent messages, oldest first. */
  items(thread: string): readonly OutgoingMessage[] {
    return this.lists.get(this.resolve(thread)) ?? [];
  }

  get isEmpty(): boolean {
    return this.lists.size === 0;
  }

  /**
   * Queues a message and starts sending it. `starter` goes with it when it opens the
   * thread's conversation (a new chat that showed the messenger's starter).
   */
  add(thread: string, body: string, attachments: OutgoingAttachment[] = [], starter?: StarterAnswer): OutgoingMessage {
    const key = this.resolve(thread);
    const item: OutgoingMessage = {
      clientId: ConversationsApi.newClientId(),
      body,
      attachments: [...attachments],
      createdAt: new Date(),
      status: 'sending',
      ...(starter ? { starter } : {}),
    };
    this.set(key, [...(this.lists.get(key) ?? []), item]);
    void this.run(key);
    return item;
  }

  /** "Try again" on a failed message: the same message, under the same id. */
  retry(thread: string, clientId: string): void {
    const key = this.resolve(thread);
    const items = this.lists.get(key);
    if (!items?.some((i) => i.clientId === clientId && i.status === 'failed')) return;
    this.set(
      key,
      items.map((i) => (i.clientId === clientId ? sendingAgain(i) : i)),
    );
    void this.run(key);
  }

  /** Tries again every message that failed for a reason that may have passed. Nothing until `serverDedupes`. */
  retryFailed(thread?: string): void {
    if (!this.dedupes) return;
    const only = thread === undefined ? undefined : this.resolve(thread);
    for (const key of [...this.lists.keys()]) {
      if (only !== undefined && key !== only) continue;
      const items = this.lists.get(key)!;
      const again = (i: OutgoingMessage) => i.status === 'failed' && MessageOutbox.isRetryable(i.error);
      if (!items.some(again)) continue;
      this.set(
        key,
        items.map((i) => (again(i) ? sendingAgain(i) : i)),
      );
      void this.run(key);
    }
  }

  /** Deletes an unsent message. One whose request is already on its way may still arrive. */
  discard(thread: string, clientId: string): void {
    this.remove(this.resolve(thread), new Set([clientId]));
  }

  /** agent44 has these messages (they came back in a poll): drops the local copies. */
  settle(thread: string, clientIds: Iterable<string>): void {
    this.remove(this.resolve(thread), new Set(clientIds));
  }

  /** Keeps the thread's messages waiting (still shown as sending) until `release`. */
  hold(thread: string): void {
    this.held.add(this.resolve(thread));
  }

  /** Lets the thread's messages go; with `into`, the chat turned out to be that conversation. */
  release(thread: string, into?: string): void {
    let key = this.resolve(thread);
    if (!this.held.delete(key)) return;
    if (into !== undefined && into !== key) key = this.rename(key, into);
    void this.run(key);
  }

  /** Forgets every unsent message, on the device too: the user signed out. */
  clear(): Promise<void> {
    this.lists.clear();
    this.aliases.clear();
    this.held.clear();
    this.newSeq++;
    this.notify();
    return this.save();
  }

  /** Loads the messages a previous run left unsent, as failed. Never throws. */
  async restore(): Promise<void> {
    if (!this.read) return;
    try {
      const raw = await this.read(MessageOutbox.storageKey);
      if (raw == null) return;
      const decoded: unknown = JSON.parse(raw);
      const threads =
        decoded && typeof decoded === 'object' && (decoded as { v?: unknown }).v === 1
          ? (decoded as { threads?: unknown }).threads
          : undefined;
      if (!threads || typeof threads !== 'object' || Array.isArray(threads)) return;
      for (const [thread, entries] of Object.entries(threads as Record<string, unknown>)) {
        if (!Array.isArray(entries)) continue;
        const key = MessageOutbox.isNewThread(thread) ? this.newThread : thread;
        const items = entries.map(fromJson).filter((i): i is OutgoingMessage => i !== undefined);
        if (items.length) this.lists.set(key, [...(this.lists.get(key) ?? []), ...items]);
      }
      if (this.lists.size) this.notify();
    } catch (e) {
      sdkError('storage', e, `agent44: reading unsent messages failed: ${String(e)}`);
    }
  }

  close(): void {
    this.closed = true;
    this.changes.close();
    this.sent.close();
  }

  /** For tests: resolves once everything so far is written. */
  get saved(): Promise<void> {
    return this.saving;
  }

  // ---- Sending -------------------------------------------------------------------

  private async run(thread: string): Promise<void> {
    let key = this.resolve(thread);
    if (this.running.has(key) || this.held.has(key) || this.closed) return;
    this.running.add(key);
    try {
      while (!this.closed && !this.held.has(key)) {
        const item = this.lists.get(key)?.find((i) => i.status === 'sending');
        if (!item) return;
        let outcome: { message?: Message; opened?: ConversationThread } | undefined;
        try {
          outcome = await this.deliver(key, item);
        } catch (e) {
          const failed = (this.lists.get(key) ?? []).map((i) =>
            i.clientId === item.clientId ? { ...i, status: 'failed' as const, error: e } : i,
          );
          if (failed.length) this.set(key, failed);
          continue;
        }
        if (!outcome) continue;
        const from = key;
        const opened = outcome.opened;
        const started = opened !== undefined && opened.conversation.id !== key;
        if (started) {
          this.running.delete(key);
          key = this.rename(key, opened.conversation.id);
          this.running.add(key);
        }
        const event: OutboxSent = { thread: key, from, started, item, message: outcome.message, opened };
        this.onSent?.(event);
        this.sent.emit(event);
        this.set(
          key,
          (this.lists.get(key) ?? []).filter((i) => i.clientId !== item.clientId),
        );
      }
    } finally {
      this.running.delete(key);
    }
  }

  private async deliver(key: string, item: OutgoingMessage): Promise<{ message?: Message; opened?: ConversationThread } | undefined> {
    for (let attempt = 0; ; attempt++) {
      try {
        const ids = item.attachments.map((a) => a.id);
        if (MessageOutbox.isNewThread(key)) {
          const opened = await this.api.create({
            body: item.body,
            attachmentIds: ids,
            clientId: item.clientId,
            ...(item.starter ? { starter: item.starter } : {}),
          });
          const mine = [...opened.messages].reverse().find(isFromUser) ?? opened.messages[opened.messages.length - 1];
          return { message: mine ? withClientId(mine, item.clientId) : undefined, opened };
        }
        const message = await this.api.send(key, { body: item.body, attachmentIds: ids, clientId: item.clientId });
        return { message: withClientId(message, item.clientId) };
      } catch (e) {
        if (!this.dedupes || attempt >= this.retryDelays.length || !MessageOutbox.isRetryable(e) || this.closed) throw e;
        await this.sleep(this.retryDelays[attempt]!);
        const still = this.lists.get(key)?.some((i) => i.clientId === item.clientId && i.status === 'sending') ?? false;
        if (!still) return undefined;
      }
    }
  }

  private rename(from: string, to: string): string {
    const items = this.lists.get(from);
    this.lists.delete(from);
    for (const [alias, target] of [...this.aliases]) {
      if (target === from) this.aliases.set(alias, to);
    }
    this.aliases.set(from, to);
    if (this.held.delete(from)) this.held.add(to);
    if (from === this.newThread) this.newSeq++;
    if (items?.length) this.lists.set(to, [...(this.lists.get(to) ?? []), ...items]);
    this.notify();
    void this.save();
    return to;
  }

  private remove(key: string, clientIds: Set<string>): void {
    const items = this.lists.get(key);
    if (!items || clientIds.size === 0 || !items.some((i) => clientIds.has(i.clientId))) return;
    this.set(
      key,
      items.filter((i) => !clientIds.has(i.clientId)),
    );
  }

  private set(key: string, items: OutgoingMessage[]): void {
    if (items.length === 0) this.lists.delete(key);
    else this.lists.set(key, items);
    this.notify();
    void this.save();
  }

  private notify(): void {
    this.changes.emit();
  }

  private save(): Promise<void> {
    const write = this.write;
    if (!write) return Promise.resolve();
    this.saving = this.saving.then(async () => {
      try {
        await write(
          MessageOutbox.storageKey,
          this.lists.size === 0
            ? null
            : JSON.stringify({ v: 1, threads: Object.fromEntries([...this.lists].map(([k, v]) => [k, v.map(toJson)])) }),
        );
      } catch (e) {
        sdkError('storage', e, `agent44: saving unsent messages failed: ${String(e)}`);
      }
    });
    return this.saving;
  }
}

function sendingAgain(i: OutgoingMessage): OutgoingMessage {
  const { error: _error, ...rest } = i;
  return { ...rest, status: 'sending' };
}

function toJson(i: OutgoingMessage): Record<string, unknown> {
  return {
    client_id: i.clientId,
    body: i.body,
    created_at: i.createdAt.toISOString(),
    ...(i.starter ? { starter: { workflow: i.starter.workflow, version: i.starter.version, choice: i.starter.choice } } : {}),
    ...(i.attachments.length
      ? { attachments: i.attachments.map((a) => ({ id: a.id, name: a.name, type: a.type, size: a.size })) }
      : {}),
  };
}

function fromJson(value: unknown): OutgoingMessage | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.client_id !== 'string' || v.client_id === '' || typeof v.body !== 'string') return undefined;
  const created = typeof v.created_at === 'string' ? new Date(v.created_at) : new Date();
  const starter = parseStarterAnswer(v.starter);
  return {
    ...(starter ? { starter } : {}),
    clientId: v.client_id,
    body: v.body,
    createdAt: Number.isNaN(created.getTime()) ? new Date() : created,
    status: 'failed',
    attachments: Array.isArray(v.attachments)
      ? v.attachments.flatMap((a): OutgoingAttachment[] => {
          if (!a || typeof a !== 'object') return [];
          const x = a as Record<string, unknown>;
          if (typeof x.id !== 'string') return [];
          return [
            {
              id: x.id,
              name: typeof x.name === 'string' ? x.name : 'file',
              type: typeof x.type === 'string' ? x.type : 'application/octet-stream',
              size: typeof x.size === 'number' ? Math.trunc(x.size) : 0,
            },
          ];
        })
      : [],
  };
}

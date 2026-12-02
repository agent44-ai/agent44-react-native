import type { Agent44Client } from '../client';
import { sdkError, sdkLog } from '../core/log';
import type { InAppMessage, InAppMessageEvent } from '../models/engagement';
import { resolveStoreLink } from './storeLink';

/** Return true to draw a message yourself: the SDK then won't, and you report events with `Agent44.client.engagement.track`. */
export type InAppMessageHandler = (message: InAppMessage) => boolean;

/**
 * Shows a message on screen and resolves when it's gone. Returns undefined when nothing
 * can show it yet (no `<Agent44Provider>` mounted): the check runs again later.
 */
export type InAppMessagePresenter = (
  message: InAppMessage,
  onEvent: (event: InAppMessageEvent) => void,
  storeLink: string | undefined,
) => Promise<void> | undefined;

/**
 * Fetches the in-app messages for this launch, shows the most important one, and reports
 * what the viewer did. Port of agent44-flutter's `InAppMessageCoordinator`:
 *
 * - Runs once per launch. A check that didn't finish (offline, no provider yet) runs again
 *   at the next `check` or `retryIfIncomplete` (the app comes back to the foreground).
 * - A force update is shown only with a store page to send the user to; without one it's
 *   skipped, and the next message shows instead.
 * - Shows only the first message: the server orders them force update, recommended update,
 *   What's New, modal, chat, banner.
 * - Keeps its own record of what was seen and clicked, as a fallback for the server's.
 * - A message with a `triggerEvent` isn't for launch: it's held, and `onEvent` shows it when
 *   the app tracks that event (once per launch each). An event tracked before the launch check
 *   has its messages, or while another message is on screen, waits (the last
 *   `maxPendingEvents`, for up to `pendingEventMs`) and is matched once the check lands or the
 *   message on screen closes, so an event early in a session isn't lost.
 */
export class InAppMessageCoordinator {
  static readonly prepareTimeoutMs = 3000;
  /** How long a tracked event waits for its message (the launch check, or the message on screen). */
  static readonly pendingEventMs = 60_000;
  static readonly maxPendingEvents = 10;
  private static readonly seenKey = 'in_app.seen';
  private static readonly clickedKey = 'in_app.clicked';

  handler?: InAppMessageHandler;
  private attempted = false;
  private checked = false;
  private running = false;
  private showing = false;
  /** Messages waiting for their event, as the last check returned them. */
  private held: InAppMessage[] = [];
  /** Whether a check has returned the messages (`held` is real, not just empty). */
  private loaded = false;
  /** Events tracked before the check landed or while a message was on screen, oldest first. */
  private pending: Array<{ event: string; at: number }> = [];
  private readonly triggered = new Set<string>();

  constructor(
    private readonly client: Agent44Client,
    private readonly present: () => InAppMessagePresenter | undefined,
    handler?: InAppMessageHandler,
    private readonly prepare?: () => Promise<void>,
  ) {
    this.handler = handler;
  }

  /** Fetches and shows the message for this launch. Resolves to the message shown (or handed to the handler). */
  async check(force = false): Promise<InAppMessage | undefined> {
    if (this.showing || this.running || (this.checked && !force)) return undefined;
    this.attempted = this.running = true;
    try {
      return await this.run();
    } finally {
      this.running = false;
    }
  }

  /** Runs the launch check again if one started but didn't finish. */
  retryIfIncomplete(): Promise<InAppMessage | undefined> {
    return this.attempted && !this.checked ? this.check() : Promise.resolve(undefined);
  }

  private async run(): Promise<InAppMessage | undefined> {
    let messages: InAppMessage[];
    try {
      messages = await this.client.engagement.inAppMessages();
    } catch (e) {
      sdkError('in_app_messages', e, `agent44: checking in-app messages failed, retrying when the app resumes: ${String(e)}`);
      return undefined;
    }
    this.held = messages.filter((m) => m.triggerEvent !== undefined);
    this.loaded = true;
    const shown = await this.showFirst(messages.filter((m) => m.triggerEvent === undefined));
    if (shown.finished) this.checked = true;
    // Events tracked while the check ran: shown now, or once the launch message closes.
    return shown.message ?? (await this.showPending());
  }

  /**
   * The app tracked `name`: shows the first held message waiting for it, if nothing else is
   * showing. Resolves to it (or the one handed to the handler), or undefined.
   */
  async onEvent(name: string): Promise<InAppMessage | undefined> {
    const event = name.trim().toLowerCase();
    if (event === '') return undefined;
    if (!this.loaded || this.showing) {
      // No messages to match yet, or one is on screen: try again when that changes.
      this.pending = [...this.pending.filter((p) => p.event !== event), { event, at: Date.now() }].slice(-InAppMessageCoordinator.maxPendingEvents);
      return undefined;
    }
    return this.showForEvent(event);
  }

  private async showForEvent(event: string): Promise<InAppMessage | undefined> {
    const waiting = this.held.filter((m) => m.triggerEvent!.trim().toLowerCase() === event && !this.triggered.has(m.id));
    if (waiting.length === 0) return undefined;
    const { message } = await this.showFirst(waiting);
    if (message) this.triggered.add(message.id);
    return message;
  }

  /** Matches the events that waited, oldest first, and shows the first message one of them is for. */
  private async showPending(): Promise<InAppMessage | undefined> {
    if (!this.loaded || this.showing || this.pending.length === 0) return undefined;
    const now = Date.now();
    const events = this.pending.filter((p) => now - p.at <= InAppMessageCoordinator.pendingEventMs);
    this.pending = [];
    for (let i = 0; i < events.length; i++) {
      const message = await this.showForEvent(events[i]!.event);
      if (message) {
        // The rest wait for this one to close.
        this.pending = [...events.slice(i + 1), ...this.pending];
        return message;
      }
    }
    return undefined;
  }

  /** Shows the first of `messages` this device may show. `finished` is false when it should be tried again. */
  private async showFirst(messages: InAppMessage[]): Promise<{ message?: InAppMessage; finished: boolean }> {
    const retry = { finished: false };
    for (const message of await this.eligible(messages)) {
      if (this.handler?.(message)) return { message, finished: true };
      if (!this.present()) return retry; // shown at the next try
      let storeLink: string | undefined;
      if (message.kind === 'forceUpdate') {
        try {
          storeLink = await resolveStoreLink(this.client, message.storeUrl);
        } catch (e) {
          sdkError(
            'in_app_messages',
            e,
            `agent44: finding the store page for force update ${message.id} failed, retrying when the app resumes: ${String(e)}`,
          );
          return retry;
        }
        if (!storeLink) {
          sdkLog(
            `agent44: skipped force update ${message.id}: there is no store page to send users to. ` +
              "Give it a store link in agent44, or pass the app's bundleId in appInfo.",
          );
          continue;
        }
      }
      if (this.prepare) {
        try {
          await withTimeout(this.prepare(), InAppMessageCoordinator.prepareTimeoutMs);
        } catch (e) {
          sdkLog(`agent44: loading the settings before in-app message ${message.id} failed, showing it anyway: ${String(e)}`);
        }
      }
      const present = this.present();
      if (!present) return retry;
      if (this.showing) return { finished: true }; // another one got there while this prepared
      const shown = present(message, (event) => this.record(message, event), storeLink);
      if (!shown) return retry;
      this.showing = true;
      if (message.triggerEvent === undefined) this.checked = true;
      void shown.finally(() => {
        this.showing = false;
        // A force update only ends when its host goes away: show it again next time.
        if (message.kind === 'forceUpdate') this.checked = false;
        else void this.showPending().catch(() => undefined);
      });
      return { message, finished: true };
    }
    return { finished: true };
  }

  /** The messages this device may show, most important first. */
  async eligible(messages: InAppMessage[]): Promise<InAppMessage[]> {
    const seen = await this.client.identity.readSet(InAppMessageCoordinator.seenKey);
    const clicked = await this.client.identity.readSet(InAppMessageCoordinator.clickedKey);
    return messages.filter((m) => {
      if (m.kind === 'forceUpdate') return true;
      switch (m.frequency) {
        case 'once':
          return !seen.has(m.id);
        case 'untilClicked':
          return !clicked.has(m.id);
        case 'everyLaunch':
          return true;
      }
    });
  }

  private record(message: InAppMessage, event: InAppMessageEvent): void {
    // agent44 counts a survey's answer as its click itself.
    if (!(message.kind === 'survey' && event === 'clicked')) void this.client.engagement.track(message.id, event);
    void this.client.identity.addToSet(InAppMessageCoordinator.seenKey, message.id);
    if (event === 'clicked') void this.client.identity.addToSet(InAppMessageCoordinator.clickedKey, message.id);
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

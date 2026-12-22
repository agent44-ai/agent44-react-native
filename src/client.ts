import { ConversationsApi } from './api/conversations';
import { DevicesApi } from './api/devices';
import { EngagementApi } from './api/engagement';
import { HelpApi } from './api/help';
import { UsersApi } from './api/users';
import { deviceAttributes, loadDeviceContext, type Agent44AppInfo, type DeviceContext } from './core/device';
import { Agent44ArgumentError, Agent44Error } from './core/errors';
import { Agent44Http, assertJsonEncodable, type FetchLike, type XhrLike } from './core/http';
import { IdentityStore } from './core/identity';
import { sdkError, sdkLog } from './core/log';
import { Emitter } from './core/observable';
import { AsyncStorageStorage, type Agent44Storage } from './core/storage';
import { MessageOutbox } from './messenger/outbox';
import type { MessageContent } from './models/content';
import { parseThread, type ConversationThread } from './models/conversation';
import type { Agent44Event } from './models/events';
import { userProfileJson, validateUser, type Agent44User } from './models/user';

/** A message the app showed in the chat with `showMessage`. */
export interface LocalMessage {
  id: string;
  content: MessageContent;
  createdAt: Date;
}

export interface Agent44ClientOptions {
  /** The app's public SDK key from Settings › Apps (`a44_pub_…`). */
  publicKey: string;
  apiBaseUrl?: string;
  storage?: Agent44Storage;
  /** What React Native can't read by itself (app version, build, bundle id, device model). */
  appInfo?: Agent44AppInfo;
  /** Overrides what the SDK read about the device and app. */
  device?: DeviceContext;
  fetch?: FetchLike;
  createXhr?: () => XhrLike;
}

// Loose on purpose: the server decides which keys are valid. This only catches mistakes.
const keyFormat = /^a44_pub_[A-Za-z0-9_-]{16,256}$/;

/** Why `publicKey` can't be a public SDK key, or undefined when it looks like one. Never includes the key. */
export function publicKeyProblem(publicKey: string): string | undefined {
  if (publicKey === '') return 'publicKey is empty: pass the public SDK key (a44_pub_…) from Settings › Apps';
  if (publicKey.startsWith('a44_sec_')) {
    return (
      'publicKey is a secret key (a44_sec_…), which must never ship in an app: ' +
      'pass the public SDK key (a44_pub_…) from Settings › Apps'
    );
  }
  if (!keyFormat.test(publicKey)) return 'publicKey is not a public SDK key (a44_pub_…); find it in Settings › Apps';
  return undefined;
}

/**
 * The headless agent44 client: every API, no UI. `Agent44.configure` makes one for you
 * (`Agent44.client`). Create your own only to build every screen yourself, or in tests.
 */
export class Agent44Client {
  static readonly defaultApiBaseUrl = 'https://api.agent44.ai';

  readonly http: Agent44Http;
  readonly identity: IdentityStore;
  readonly conversations: ConversationsApi;
  /** The user's messages that agent44 doesn't have yet (see `MessageOutbox`). */
  readonly outbox: MessageOutbox;
  readonly help: HelpApi;
  readonly engagement: EngagementApi;
  readonly devices: DevicesApi;
  readonly users: UsersApi;

  /** What happens in the SDK: chats opening and closing, messages, pushes, answers. */
  readonly events = new Emitter<Agent44Event>();
  /** Fires after `identify` or `logout`, so screens can reload. */
  readonly identityChanges = new Emitter<void>();
  /** Conversation ids with news (a push arrived): open screens reload right away. */
  readonly conversationActivity = new Emitter<string>();
  /** Fires when `localMessages` or `welcomeMessages` change. */
  readonly localMessagesChanged = new Emitter<void>();

  private _device: DeviceContext;
  private readonly plainIdentityStorage: boolean;
  private warnedPlainSignature = false;
  private readonly _localMessages: LocalMessage[] = [];
  private _welcomeMessages: LocalMessage[] = [];
  private localSeq = 0;

  private constructor(http: Agent44Http, identity: IdentityStore, device: DeviceContext, plainIdentityStorage: boolean) {
    this.http = http;
    this.identity = identity;
    this._device = device;
    this.plainIdentityStorage = plainIdentityStorage;
    // What agent44 says about itself decides whether unsent messages may be retried unasked.
    this.conversations = new ConversationsApi(http, (settings) => {
      this.outbox.serverDedupes = settings.idempotentSends;
    });
    this.outbox = new MessageOutbox({
      api: this.conversations,
      read: (key) => identity.read(key),
      write: (key, value) => identity.write(key, value),
      onSent: (sent) => {
        if (sent.message) this.emit({ type: 'messageSent', conversationId: sent.thread, message: sent.message });
      },
    });
    this.help = new HelpApi(http, () => this._device, identity);
    this.engagement = new EngagementApi(http, () => this._device, identity);
    this.devices = new DevicesApi(http, () => this._device);
    this.users = new UsersApi(http);
    http.onTokenExpired = () => this.refreshToken();
  }

  /**
   * Asked for a fresh sign-in token when agent44 answers 401 `identity_token_expired`
   * (`configure`'s `onTokenExpired`). Resolve to null when there's none: the request then
   * stays refused.
   */
  onTokenExpired?: () => Promise<string | null | undefined>;
  private refreshing?: Promise<boolean>;

  /**
   * Replaces the signed-in user's sign-in token when the app's provider refreshes it
   * (Firebase `onIdTokenChanged`, Supabase `onAuthStateChange`), so requests rarely meet an
   * expired one. Ignored while nobody is signed in.
   */
  updateUserToken(token: string | null | undefined): Promise<void> {
    return this.identity.setUserToken(token);
  }

  /** One refresh for every request refused at the same time. */
  private refreshToken(): Promise<boolean> {
    this.refreshing ??= this.askForToken().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  private async askForToken(): Promise<boolean> {
    const ask = this.onTokenExpired;
    if (!ask || !this.identity.isIdentified) return false;
    const userId = this.identity.userId;
    let token: string | undefined;
    try {
      token = IdentityStore.normalizeToken(await ask());
    } catch (e) {
      sdkError('user_token', e, 'agent44: onTokenExpired failed');
      return false;
    }
    // A sign-out or another user while the app was asked: that token isn't theirs.
    if (token === undefined || this.identity.userId !== userId) return false;
    await this.identity.setUserToken(token);
    return true;
  }

  /**
   * Loads the identity and device, then resolves to a ready client. Rejects with
   * `Agent44ArgumentError` for a key that can't be one. Never uses the network.
   */
  static async create(options: Agent44ClientOptions): Promise<Agent44Client> {
    const problem = publicKeyProblem(options.publicKey);
    if (problem) throw new Agent44ArgumentError(problem);
    const store = options.storage ?? new AsyncStorageStorage();
    const identity = new IdentityStore(store);
    await identity.load();
    const device = options.device ?? loadDeviceContext(options.appInfo);
    await identity.recordLaunch(device.appVersion);
    const http = new Agent44Http({
      baseUrl: options.apiBaseUrl ?? Agent44Client.defaultApiBaseUrl,
      publicKey: options.publicKey,
      identityHeaders: () => identity.headers(),
      platform: device.platform,
      fetch: options.fetch,
      createXhr: options.createXhr,
    });
    const client = new Agent44Client(http, identity, device, store instanceof AsyncStorageStorage);
    // Messages a previous run left unsent; nothing is sent here.
    await client.outbox.restore();
    return client;
  }

  get device(): DeviceContext {
    return this._device;
  }

  /** Overrides what the SDK read about the device (for example a custom app version). */
  overrideDevice(device: DeviceContext): void {
    this._device = device;
  }

  /** Reports `event` on `events`. The SDK's screens call this; apps rarely need to. */
  emit(event: Agent44Event): void {
    this.events.emit(event);
  }

  /** Messages shown in the chat by the app (`showMessage`), oldest first. On this device only. */
  get localMessages(): readonly LocalMessage[] {
    return this._localMessages;
  }

  /** Shows `content` in the chat as a message from the team, on this device only. */
  showMessage(content: MessageContent): LocalMessage {
    const message: LocalMessage = { id: `local_${++this.localSeq}`, content, createdAt: new Date() };
    this._localMessages.push(message);
    this.localMessagesChanged.emit();
    return message;
  }

  /** Messages that open every new conversation (a greeting, a first question). Local. */
  get welcomeMessages(): readonly LocalMessage[] {
    return this._welcomeMessages;
  }

  /** Sets `welcomeMessages` from content, dated now. */
  setWelcomeMessages(contents: MessageContent[]): void {
    const now = Date.now();
    this._welcomeMessages = contents.map((content, i) => ({ id: `welcome_${i}`, content, createdAt: new Date(now + i) }));
    this.localMessagesChanged.emit();
  }

  /** Replaces a local or welcome message's content (to record a picker's choice or a field's answer). */
  updateLocalMessage(id: string, content: MessageContent): void {
    const i = this._localMessages.findIndex((m) => m.id === id);
    if (i >= 0) {
      this._localMessages[i] = { ...this._localMessages[i]!, content };
    } else {
      if (!this._welcomeMessages.some((m) => m.id === id)) return;
      this._welcomeMessages = this._welcomeMessages.map((m) => (m.id === id ? { ...m, content } : m));
    }
    this.localMessagesChanged.emit();
  }

  clearLocalMessages(): void {
    this._localMessages.length = 0;
    this.localMessagesChanged.emit();
  }

  /**
   * Starts a workflow built in agent44 (AI agent › Workflows) whose trigger is "started by
   * your app", by its id (`slug`): in `conversationId`, else the user's newest open
   * conversation, else a new one. Rejects with `Agent44ArgumentError` for a blank slug, and
   * `Agent44Error` with status 404 (unknown, off, or not on the plan), 409 (the
   * conversation is already in a workflow) or 429.
   */
  async runWorkflow(slug: string, conversationId?: string): Promise<ConversationThread> {
    const id = String(slug).trim();
    if (id === '') throw new Agent44ArgumentError('slug must not be empty');
    const json = await this.http.postJson(`/v1/workflows/${encodeURIComponent(id)}/run`, {
      body: conversationId !== undefined ? { conversation_id: conversationId } : {},
    });
    const thread = json ? parseThread(json) : undefined;
    if (!thread) throw new Agent44Error('Unexpected response');
    this.notifyConversationActivity(thread.conversation.id);
    return thread;
  }

  notifyConversationActivity(conversationId: string): void {
    this.conversationActivity.emit(conversationId);
  }

  /** Tells agent44 the app launched, with the device attributes. */
  async ping(attributes: Record<string, unknown> = {}): Promise<void> {
    await this.postIdentify({ attributes });
    this.emit({ type: 'sessionLoaded', sessionId: this.identity.anonymousId, userId: this.identity.userId });
  }

  /**
   * Signs the user in. Sent as the new user, but kept only once agent44 has it: a failed
   * call leaves the device as it was. A `logout` while the call was in flight wins.
   */
  async identify(user: Agent44User): Promise<void> {
    validateUser(user);
    if (user.attributes) assertJsonEncodable(user.attributes, 'attributes');
    this.warnIfSignatureInPlainStorage(user);
    const next = IdentityStore.normalizeUser(user.userId, user.signature, user.token);
    const anonymousId = this.identity.anonymousId;
    await this.postIdentify({ user: next, profile: userProfileJson(user), attributes: user.attributes ?? {} });
    if (this.identity.anonymousId !== anonymousId) return;
    await this.identity.setUserId(next.userId, next.userHash, next.userToken);
    this.identityChanges.emit();
    this.emit({ type: 'sessionLoaded', sessionId: this.identity.anonymousId, userId: this.identity.userId });
  }

  private warnIfSignatureInPlainStorage(user: Agent44User): void {
    if (this.warnedPlainSignature || !this.plainIdentityStorage || !user.signature) return;
    this.warnedPlainSignature = true;
    sdkLog(
      'agent44: identify() got an identity signature, but the SDK keeps it in plain AsyncStorage, which device backups copy. ' +
        'Pass storage: new SecureIdentityStorage({ secure: … }) to Agent44.configure (see the README, "Keep the signature out of backups").',
    );
  }

  /** Sets custom attributes on the current user (merged; null removes a key). */
  async setAttributes(attributes: Record<string, unknown>): Promise<void> {
    assertJsonEncodable(attributes, 'attributes');
    await this.postIdentify({ attributes, includeDevice: false });
  }

  /** Signs out: the device gets a new anonymous id. Never rejects for network errors. */
  async logout(): Promise<void> {
    await this.identity.reset();
    this.clearLocalMessages();
    await this.outbox.clear();
    this.identityChanges.emit();
    try {
      await this.ping();
    } catch (e) {
      sdkError('ping', e, `agent44: ping after sign-out failed: ${String(e)}`);
    }
  }

  private async postIdentify(options: {
    user?: { userId: string; userHash?: string; userToken?: string };
    profile?: Record<string, unknown>;
    attributes?: Record<string, unknown>;
    includeDevice?: boolean;
  }): Promise<void> {
    const userId = options.user ? options.user.userId : this.identity.userId;
    const userHash = options.user ? options.user.userHash : this.identity.userHash;
    const userToken = options.user ? options.user.userToken : this.identity.userToken;
    const payload: Record<string, unknown> = { anonymous_id: this.identity.anonymousId };
    if (userId !== undefined) payload.external_user_id = userId;
    if (userHash !== undefined) payload.user_hash = userHash;
    // Only for a sign-in not kept yet: the stored token goes in the X-A44-User-Token header,
    // which a retry after an expired token rebuilds with the fresh one. In the body (encoded
    // once, and read first by the server) it would stay the expired one.
    if (options.user && userId !== undefined && userToken !== undefined) payload.user_token = userToken;
    Object.assign(payload, options.profile ?? {});
    payload.attributes = { ...(options.includeDevice === false ? {} : deviceAttributes(this._device)), ...(options.attributes ?? {}) };
    await this.http.postJson('/v1/identify', {
      body: payload,
      identity: options.user ? this.identity.headersFor(userId, userHash, userToken) : undefined,
    });
  }

  close(): void {
    this.outbox.close();
    this.identityChanges.close();
    this.conversationActivity.close();
    this.events.close();
    this.localMessagesChanged.close();
  }
}

import { AppState, Platform, type AppStateStatus } from 'react-native';

import { Agent44Client, publicKeyProblem, type LocalMessage } from './client';
import type { Agent44AppInfo, DeviceContext } from './core/device';
import { Agent44ArgumentError, Agent44Error, Agent44NotConfiguredError } from './core/errors';
import type { FetchLike, XhrLike } from './core/http';
import { isAllowedCampaignLink, isAllowedStoreLink, openExternal, parseDeepLinkSchemes, parseLink } from './core/links';
import { isRelease, sdkError, sdkLog, setSdkErrorHandler, type Agent44ErrorHandler } from './core/log';
import { Emitter, Observable } from './core/observable';
import type { Agent44Storage } from './core/storage';
import { InAppMessageCoordinator, type InAppMessageHandler, type InAppMessagePresenter } from './engagement/coordinator';
import type { MessageContent } from './models/content';
import type { ConversationThread } from './models/conversation';
import type { InAppMessage } from './models/engagement';
import type { Agent44Event } from './models/events';
import type { MessengerSettings } from './models/messenger';
import type { Agent44EventColor, Agent44User } from './models/user';
import type { Agent44Theme } from './theme/theme';
import { openConversations, routeRequest, type Agent44Route } from './ui/routes';
import { defaultStrings, type Agent44Strings } from './ui/strings';

declare const __DEV__: boolean | undefined;

/** What `<Agent44Provider>` gives the SDK: somewhere to show its screens and in-app messages. */
export interface Agent44Host {
  /** Opens `route` over the app; resolves when it's closed. */
  push(route: Agent44Route): Promise<void>;
  /** The request of the screen on top of the SDK's stack, if any. */
  topRequest(): string | undefined;
  presentInAppMessage: InAppMessagePresenter;
}

export interface Agent44ConfigureOptions {
  /** The public SDK key for this platform's app (`a44_pub_…`), or use `publicKeyIos` / `publicKeyAndroid`. */
  publicKey?: string;
  publicKeyIos?: string;
  publicKeyAndroid?: string;
  /** What React Native can't read without a native module: app version, build, bundle id, device model. */
  appInfo?: Agent44AppInfo;
  theme?: Agent44Theme;
  strings?: Partial<Agent44Strings>;
  /** Fetch and show this launch's in-app message (force update, What's New…) right away. Default true. */
  showInAppMessages?: boolean;
  /** Return true to draw a message yourself instead. */
  onInAppMessage?: InAppMessageHandler;
  /** Messages from the team that open every new conversation, on this device only. */
  welcomeMessages?: MessageContent[];
  /** Your app's own URL schemes (`myapp` for `myapp://…`), which links in messages and campaigns may use. */
  deepLinkSchemes?: string[];
  /**
   * Asks the system for notification permission and resolves to whether it was granted (then
   * pass the token to `setPushToken`). With it, an in-app message from the dashboard can
   * carry a "Turn on notifications" button; without it agent44 never sends this app one.
   */
  requestPushPermission?: () => Promise<boolean>;
  /** Called for each failure the SDK recovers from and otherwise only logs. */
  onError?: Agent44ErrorHandler;
  /**
   * For a workspace that proves users with a sign-in provider (`Agent44User.token`): resolves
   * to a fresh token when agent44 says the stored one expired (Firebase:
   * `auth().currentUser?.getIdToken(true)`), or null when there's none. The refused request
   * is then sent again, once. Concurrent refusals share one call.
   */
  onTokenExpired?: () => Promise<string | null | undefined>;
  /**
   * Picks a photo or a file for the chat's paperclip (see the README for expo-image-picker,
   * expo-document-picker and react-native-image-picker). Without it the chat has no attach button.
   */
  pickAttachment?: AttachmentPicker;
  /** Where the SDK keeps its values; default AsyncStorage. Use `SecureIdentityStorage` with identity verification. */
  storage?: Agent44Storage;
  apiBaseUrl?: string;
  /** Overrides what the SDK reads about the device and app (tests, or a custom app version). */
  device?: DeviceContext;
  fetch?: FetchLike;
  createXhr?: () => XhrLike;
}

/** A file the user picked to attach: a React Native file object. */
export interface PickedFile {
  uri: string;
  name: string;
  /** The content type, e.g. `image/jpeg`. Worked out from the name when missing. */
  type?: string;
  /** In bytes, when the picker knows it (files over 10 MB are refused before uploading). */
  size?: number;
}

/** Resolves to the picked file, or null when the user cancelled. */
export type AttachmentPicker = (kind: 'photo' | 'file') => Promise<PickedFile | null | undefined>;

const PUSH_TOKEN_KEY = 'push.token';
const PUSH_ENABLED_KEY = 'push.enabled';
const PUSH_ENVIRONMENT_KEY = 'push.environment';
const PUSH_REGISTERED_KEY = 'push.registered';
const PUSH_TAP_PATIENCE_MS = 30_000;
const hexToken = /^[0-9a-fA-F]+$/;

/** In dev builds a misuse throws, so you notice; in release builds it's logged and skipped. */
const failLoudly = () => !isRelease() && (typeof __DEV__ === 'undefined' || __DEV__ !== false);

/**
 * agent44 for React Native. Mirrors agent44-flutter's `Agent44`:
 *
 * ```tsx
 * await Agent44.configure({ publicKeyIos: 'a44_pub_…', publicKeyAndroid: 'a44_pub_…' });
 * // and <Agent44Provider> around your app
 * await Agent44.identify({ userId: user.id, email: user.email, signature: user.agent44Hash });
 * Agent44.openChat();
 * ```
 *
 * `configure` never stops an app from starting over its key: a missing, malformed or
 * refused key is logged and the SDK's screens say so, with how to get a key in dev builds.
 * Other mistakes throw in dev builds; in release builds they're logged and the SDK stays off.
 * Only `identify`, `setAttributes`, `setSegments` and `runWorkflow` reject with
 * `Agent44Error`; the rest never reject for network errors.
 */
class Agent44Sdk {
  private _client?: Agent44Client;
  private host?: Agent44Host;
  private _theme: Agent44Theme = {};
  private _strings: Agent44Strings = defaultStrings;
  private _pickAttachment?: AttachmentPicker;
  private coordinator?: InAppMessageCoordinator;
  private appStateSubscription?: { remove(): void };
  private unsubscribers: Array<() => void> = [];
  private pushToken?: string;
  private pushEnabled = true;
  private pushEnvironment?: string;
  private _deepLinkSchemes = new Set<string>();
  private _requestPushPermission?: () => Promise<boolean>;
  private pendingPushTap?: { conversationId: string; tappedAt: number };
  private pendingTimer?: ReturnType<typeof setTimeout>;
  private loadingSettings?: Promise<void>;
  private showInAppMessagesOnHost = false;

  /** Whether `configure` failed in a release build, leaving the SDK off. The launcher hides while it is. */
  readonly disabled = new Observable<boolean>(false);

  /** What's wrong with the public SDK key given to `configure`, or undefined. The SDK's screens show it. */
  readonly keyProblem = new Observable<string | undefined>(undefined);
  /** The number of conversations with replies the user hasn't read. */
  readonly unreadCount = new Observable<number>(0);
  /** The messenger's settings from the dashboard (name, team, brand colour, launcher position), once loaded. */
  readonly settings = new Observable<MessengerSettings | undefined>(undefined);
  /** Bumps when the SDK is configured or torn down, so hooks can follow. */
  readonly configured = new Observable<number>(0);
  /** What happens in the SDK. Subscribe any time, even before `configure`. */
  readonly events = new Emitter<Agent44Event>();

  /** Whether `configure` finished and the SDK is on. */
  get isConfigured(): boolean {
    return this._client !== undefined;
  }

  /** The headless client, for building your own screens. Throws when the SDK isn't on: check `isConfigured` first. */
  get client(): Agent44Client {
    if (!this._client) throw new Agent44NotConfiguredError();
    return this._client;
  }

  /** This device's session id (its anonymous id). Changes on `logout`. Empty when the SDK is off. */
  get sessionId(): string {
    return this.ready('sessionId') ? this._client!.identity.anonymousId : '';
  }

  get theme(): Agent44Theme {
    return this._theme;
  }

  get strings(): Agent44Strings {
    return this._strings;
  }

  get deepLinkSchemes(): Set<string> {
    return this._deepLinkSchemes;
  }

  /** The app's way to ask for notification permission, from `configure`. */
  get requestPushPermission(): (() => Promise<boolean>) | undefined {
    return this._requestPushPermission;
  }

  get pickAttachment(): AttachmentPicker | undefined {
    return this._pickAttachment;
  }

  /**
   * Sets the SDK up. Call once, early. Never waits on the network. A missing, empty, secret
   * or malformed key never throws: it's reported and the SDK's screens show it (with how to
   * get a key in dev builds). A malformed scheme in `deepLinkSchemes` throws in dev builds;
   * in release builds it's logged and the SDK stays off for this launch.
   */
  async configure(options: Agent44ConfigureOptions): Promise<void> {
    setSdkErrorHandler(options.onError);
    let keyProblem = false;
    try {
      this._deepLinkSchemes = parseDeepLinkSchemes(options.deepLinkSchemes ?? []);
      const key =
        pick(Platform.OS === 'ios' ? options.publicKeyIos : Platform.OS === 'android' ? options.publicKeyAndroid : undefined) ??
        pick(options.publicKey);
      const problem =
        key === undefined ? `No public SDK key: pass publicKey, or publicKeyIos / publicKeyAndroid for this platform (${Platform.OS}).` : publicKeyProblem(key);
      if (problem) {
        // Not thrown even in dev builds: the app starts, and the SDK's screens show the
        // problem and how to get a key (KeySetupView).
        this.keyProblem.value = problem;
        keyProblem = true;
        throw new Agent44ArgumentError(problem);
      }
      this.keyProblem.value = undefined;
      await this.setUp(key!, options);
    } catch (e) {
      if (failLoudly() && !keyProblem) throw e;
      sdkError('configure', e, `agent44: configure failed, so the SDK is off for this launch: ${String(e)}`);
      try {
        this.teardown();
      } catch {
        // nothing more to undo
      }
      this.pushToken = undefined;
      this.pendingPushTap = undefined;
      this.disabled.value = true;
    }
  }

  private async setUp(key: string, options: Agent44ConfigureOptions): Promise<void> {
    this.teardown();
    this.disabled.value = false;
    this._theme = options.theme ?? {};
    this._strings = { ...defaultStrings, ...(options.strings ?? {}) };
    this._pickAttachment = options.pickAttachment;
    this._requestPushPermission = options.requestPushPermission;
    const client = await Agent44Client.create({
      publicKey: key,
      apiBaseUrl: options.apiBaseUrl,
      storage: options.storage,
      appInfo: options.appInfo,
      device: options.device,
      fetch: options.fetch,
      createXhr: options.createXhr,
    });
    client.onTokenExpired = options.onTokenExpired;
    // The chat draws the AI agent's confirm cards.
    client.conversations.capabilities = new Set(['confirm_card']);
    this._client = client;
    // What the SDK's own screens can show: agent44 sends nothing that needs more.
    client.engagement.capabilities = new Set([
      'survey',
      'triggers',
      'open_chat',
      ...(this._deepLinkSchemes.size > 0 ? ['deep_link'] : []),
      ...(options.requestPushPermission ? ['push_prompt'] : []),
    ]);
    client.engagement.pushGranted = () => this.pushToken !== undefined && this.pushEnabled;
    this.unsubscribers.push(client.events.subscribe((event) => this.events.emit(event)));
    if (options.welcomeMessages?.length) client.setWelcomeMessages(options.welcomeMessages);
    this.coordinator = new InAppMessageCoordinator(
      client,
      () => this.host?.presentInAppMessage,
      options.onInAppMessage,
      // The message takes the dashboard's brand colour and the workspace's name.
      () => (this.settings.value ? Promise.resolve() : this.loadSettings()),
    );
    this.unsubscribers.push(client.identityChanges.subscribe(() => void this.refreshUnreadCount()));
    let previous: AppStateStatus = AppState.currentState;
    this.appStateSubscription = AppState.addEventListener('change', (state) => {
      const resumed = state === 'active' && previous !== 'active';
      previous = state;
      if (!resumed) return;
      void this.refreshUnreadCount();
      // A launch check that didn't finish (offline) runs again; a finished one doesn't.
      void this.coordinator?.retryIfIncomplete();
      // Messages that couldn't be sent for want of a connection go out again.
      client.outbox.retryFailed();
    });
    this.pushToken = (await client.identity.read(PUSH_TOKEN_KEY)) ?? undefined;
    this.pushEnabled = (await client.identity.read(PUSH_ENABLED_KEY)) !== 'false';
    this.pushEnvironment = (await client.identity.read(PUSH_ENVIRONMENT_KEY)) ?? undefined;
    this.configured.value = this.configured.value + 1;

    // Launch work runs in the background: configure never waits on the network.
    void client
      .ping()
      .catch((e: unknown) => {
        this.checkKeyRefused(e);
        sdkError('ping', e, `agent44: launch ping failed: ${String(e)}`);
      })
      .then(() => this.syncPushToken(true));
    // Unsent messages from the last run go out if agent44 says a repeat is safe.
    if (!client.outbox.isEmpty) void client.conversations.settings().catch(() => undefined);
    void this.loadSettings();
    void this.refreshUnreadCount();
    this.showInAppMessagesOnHost = options.showInAppMessages !== false;
    if (this.showInAppMessagesOnHost && this.host) void this.checkInAppMessages();
    if (this.pendingPushTap) this.openPendingPushTap();
  }

  // ---- Users ----------------------------------------------------------------------------

  /**
   * Signs the user in with your app's own user id and profile. Anything they did anonymously
   * on this device moves to them. Rejects with `Agent44ArgumentError` for a malformed profile,
   * and `Agent44Error` when agent44 can't be reached or refuses the sign-in (a 401 when the
   * workspace enforces identity verification and the signature is missing or wrong). The
   * previous identity then stays in place. Does nothing when the SDK is off.
   */
  async identify(user: Agent44User): Promise<void> {
    if (!this.ready('identify')) return;
    const previousUser = this.client.identity.userId;
    await this.client.identify(user);
    const currentUser = this.client.identity.userId;
    if (previousUser !== undefined && currentUser !== previousUser) this.pendingPushTap = undefined;
    await this.syncPushToken(true);
  }

  /**
   * Replaces the signed-in user's sign-in token (`Agent44User.token`). Call it whenever your
   * provider refreshes the token (Firebase `onIdTokenChanged`, Supabase `onAuthStateChange`),
   * so requests rarely meet an expired one. Does nothing while nobody is signed in.
   */
  async updateUserToken(token: string | null | undefined): Promise<void> {
    if (this.ready('updateUserToken')) await this.client.updateUserToken(token);
  }

  /** Sets custom attributes on the current user. A null value removes one. */
  async setAttributes(attributes: Record<string, unknown>): Promise<void> {
    if (this.ready('setAttributes')) await this.client.setAttributes(attributes);
  }

  /** Tags the user with segments (`vip`, `beta`…), added or with `overwrite` replacing them. At most 50. */
  async setSegments(segments: string[], options: { overwrite?: boolean } = {}): Promise<void> {
    if (this.ready('setSegments')) await this.client.users.setSegments(segments, options.overwrite ?? false);
  }

  /**
   * Adds an event to the user's timeline. Best effort: never rejects for network errors.
   * An invalid name rejects with `Agent44ArgumentError`.
   */
  async trackEvent(name: string, options: { data?: Record<string, unknown>; color?: Agent44EventColor } = {}): Promise<void> {
    if (!this.ready('trackEvent')) return;
    const sending = this.client.users.trackEvent(name, options);
    // An in-app message waiting for this event shows now, without waiting on the network.
    void this.coordinator?.onEvent(name).catch(() => undefined);
    await sending;
  }

  /** Shows `content` in the chat as a message from the team, on this device only. */
  showMessage(content: MessageContent): LocalMessage | undefined {
    return this.ready('showMessage') ? this.client.showMessage(content) : undefined;
  }

  /**
   * Starts a workflow built in agent44 (AI agent › Workflows) whose trigger is "started by
   * your app", by its id, in the user's open conversation or a new one, and opens the chat
   * on it. Rejects with `Agent44Error` (404 for an unknown or turned-off workflow, or one
   * the plan doesn't run; 409 when the conversation is already in a workflow).
   */
  async runWorkflow(slug: string, options: { open?: boolean } = {}): Promise<ConversationThread> {
    if (!this.ready('runWorkflow')) throw new Agent44Error("agent44 isn't configured");
    const thread = await this.client.runWorkflow(slug);
    if (options.open !== false && !openConversations.isOpen(thread.conversation.id)) {
      void this.showConversation(thread.conversation.id);
    }
    return thread;
  }

  /** Signs the user out of agent44. Never rejects for network errors. */
  async logout(): Promise<void> {
    this.pendingPushTap = undefined;
    if (!this.ready('logout')) {
      this.unreadCount.value = 0;
      return;
    }
    const client = this.client;
    const token = this.pushToken;
    if (token !== undefined) {
      try {
        await client.devices.unregister(token);
      } catch (e) {
        sdkError('push_token', withoutCause(e), `agent44: unregistering the push token failed: ${String(e)}`);
      }
    }
    await client.identity.write(PUSH_REGISTERED_KEY, null);
    await client.logout();
    this.unreadCount.value = 0;
    await this.syncPushToken(true);
  }

  // ---- Screens -------------------------------------------------------------------------

  /** The chat: straight into the user's latest open conversation, or a new one. `message` prefills the box. */
  openChat(options: { message?: string } = {}): Promise<void> {
    return this.push({ name: 'chat', message: options.message });
  }

  /** The messenger: home, conversations, help and news. */
  showMessenger(): Promise<void> {
    return this.push({ name: 'messenger' });
  }

  /** A new conversation, optionally with a prefilled message. */
  showNewConversation(options: { message?: string } = {}): Promise<void> {
    return this.push({ name: 'newConversation', message: options.message });
  }

  showConversation(conversationId: string): Promise<void> {
    return this.push({ name: 'conversation', conversationId });
  }

  showConversations(): Promise<void> {
    return this.push({ name: 'conversations' });
  }

  /** The help center. `tabId` opens one of its tabs. */
  showHelpCenter(options: { tabId?: string } = {}): Promise<void> {
    return this.push({ name: 'helpCenter', tabId: options.tabId });
  }

  /** One help article by its public id (the 10 characters after `/articles/` in its web address). */
  showArticle(articleId: string): Promise<void> {
    return this.push({ name: 'article', articleId });
  }

  showHelpSearch(options: { query?: string } = {}): Promise<void> {
    return this.push({ name: 'helpSearch', query: options.query });
  }

  showAskAi(options: { question?: string } = {}): Promise<void> {
    return this.push({ name: 'askAi', question: options.question });
  }

  /** The changelog: every update for this app version and platform. */
  showChangelog(): Promise<void> {
    return this.push({ name: 'changelog' });
  }

  showPost(postId: string): Promise<void> {
    return this.push({ name: 'post', postId });
  }

  /** Opens `route` over the app (the SDK's screens' own navigation uses the same stack). */
  async push(route: Agent44Route): Promise<void> {
    // With a bad key, the screen opens to say so (KeySetupView).
    const keyProblem = this.keyProblem.value !== undefined;
    if (!keyProblem && !this.ready('Opening a screen')) return;
    const host = this.host;
    if (!host) {
      sdkLog('agent44: a screen was asked for, but no <Agent44Provider> is mounted: wrap your app in it.');
      return;
    }
    if (host.topRequest() === routeRequest(route)) return;
    if (keyProblem) {
      sdkLog(`agent44: showing the key problem in place of a screen: ${this.keyProblem.value}`);
      return host.push(route);
    }
    if (!this.settings.value) void this.loadSettings();
    await host.push(route);
    void this.refreshUnreadCount();
  }

  // ---- In-app messages ----------------------------------------------------------------

  /**
   * Fetches this launch's in-app message and shows it. Once per launch unless `force`.
   * Never rejects for network errors. Resolves to the message shown, or undefined.
   */
  checkInAppMessages(options: { force?: boolean } = {}): Promise<InAppMessage | undefined> {
    return this.coordinator?.check(options.force ?? false) ?? Promise.resolve(undefined);
  }

  // ---- Unread -------------------------------------------------------------------------

  /** Reloads `unreadCount`. Never rejects: offline, the last count stays. */
  async refreshUnreadCount(): Promise<void> {
    const client = this._client;
    if (!client) return;
    try {
      const conversations = await client.conversations.list();
      this.unreadCount.value = conversations.filter((c) => c.unread).length;
    } catch (e) {
      sdkError('unread_count', e, `agent44: refreshing the unread count failed: ${String(e)}`);
    }
  }

  // ---- Push notifications -------------------------------------------------------------

  /**
   * Hands the SDK this device's push token. iOS: the raw APNs device token as hex
   * (`getDevicePushTokenAsync()` with expo-notifications, `messaging().getAPNSToken()` with
   * RNFirebase), not an FCM or Expo push token. Android: the FCM registration token.
   * `sandbox` is iOS only (development builds); it defaults to `__DEV__`. Best effort.
   */
  async setPushToken(token: string, options: { sandbox?: boolean; enabled?: boolean } = {}): Promise<void> {
    if (!this.ready('setPushToken')) return;
    const client = this.client;
    const ios = client.device.platform === 'ios';
    const trimmed = String(token).trim();
    const cleaned = ios && hexToken.test(trimmed) ? trimmed.toLowerCase() : trimmed;
    const sandbox = options.sandbox ?? (typeof __DEV__ !== 'undefined' ? __DEV__ === true : false);
    const environment = ios ? (sandbox ? 'sandbox' : 'production') : undefined;
    const enabled = options.enabled ?? true;
    if (cleaned !== this.pushToken) {
      this.pushToken = cleaned;
      await client.identity.write(PUSH_TOKEN_KEY, cleaned);
    }
    this.pushEnabled = enabled;
    this.pushEnvironment = environment;
    await client.identity.write(PUSH_ENABLED_KEY, enabled ? 'true' : 'false');
    await client.identity.write(PUSH_ENVIRONMENT_KEY, environment ?? null);
    await this.syncPushToken(false);
  }

  /** Same as `setPushToken`. */
  registerPushToken(token: string, options: { sandbox?: boolean; enabled?: boolean } = {}): Promise<void> {
    return this.setPushToken(token, options);
  }

  /** Whether a notification came from agent44 (its data has `a44_type`). */
  isAgent44Push(data: Record<string, unknown> | null | undefined): boolean {
    return pushType(data) !== undefined;
  }

  /**
   * A campaign's image (`a44_image`), when it has one: an `https://` address with a host,
   * else undefined. For your own notifications or an iOS notification service extension;
   * Android shows the image by itself when Firebase shows the notification.
   */
  pushImageUrl(data: Record<string, unknown> | null | undefined): string | undefined {
    const link = data?.a44_image;
    if (typeof link !== 'string') return undefined;
    const trimmed = link.trim();
    return isAllowedStoreLink(trimmed) ? trimmed : undefined;
  }

  /**
   * Call when the user taps a notification, with its data. A reply opens its conversation
   * (safe at launch, before `configure` or the provider are ready: it opens within 30
   * seconds). A campaign counts as opened and opens its link when it's `https://` or one
   * of `deepLinkSchemes`; pass `onOpenUrl` to handle the link yourself. Returns whether the
   * SDK handled it. Never throws.
   */
  handlePushTap(data: Record<string, unknown> | null | undefined, options: { onOpenUrl?: (url: string) => void } = {}): boolean {
    switch (pushType(data)) {
      case 'reply': {
        const id = data!.a44_conversation_id;
        if (typeof id !== 'string' || id === '' || this.disabled.value) return false;
        this.pendingPushTap = { conversationId: id, tappedAt: Date.now() };
        this.openPendingPushTap();
        return true;
      }
      case 'campaign': {
        const messageId = data!.a44_message_id;
        if (typeof messageId === 'string' && messageId !== '' && this._client) {
          void this._client.engagement.track(messageId, 'clicked');
        }
        const link = typeof data!.a44_url === 'string' ? data!.a44_url.trim() : '';
        if (link !== '' && parseLink(link)) {
          if (!isAllowedCampaignLink(link, this._deepLinkSchemes)) {
            sdkLog(
              `agent44: ignored the campaign link ${link}: only https:// links and the deepLinkSchemes given to configure ` +
                `(${this._deepLinkSchemes.size === 0 ? 'none' : [...this._deepLinkSchemes].join(', ')}) are opened.`,
            );
          } else if (options.onOpenUrl) {
            options.onOpenUrl(link);
          } else {
            void openExternal(link);
          }
        }
        return true;
      }
      default:
        return false;
    }
  }

  /**
   * Call when a notification arrives while the app is open. Refreshes the unread count and,
   * for a reply, its conversation. Returns whether to show the notification: false for
   * anything not from agent44, and for a reply whose conversation is on screen. Never throws.
   */
  handleForegroundPush(data: Record<string, unknown> | null | undefined): boolean {
    const type = pushType(data);
    if (type === undefined) return false;
    this._client?.emit({ type: 'pushReceived', data: { ...data! } });
    if (type === 'campaign') return true;
    void this.refreshUnreadCount();
    const id = data!.a44_conversation_id;
    if (typeof id === 'string' && id !== '') {
      this._client?.notifyConversationActivity(id);
      return !openConversations.isOpen(id);
    }
    return true;
  }

  // ---- For <Agent44Provider> ----------------------------------------------------------

  /** Called by `<Agent44Provider>` as it mounts; returns the function that unregisters it. */
  attachHost(host: Agent44Host): () => void {
    this.host = host;
    if (this._client && this.showInAppMessagesOnHost) void this.checkInAppMessages();
    else void this.coordinator?.retryIfIncomplete();
    this.openPendingPushTap();
    return () => {
      if (this.host === host) this.host = undefined;
    };
  }

  /** Marks the key refused when agent44 says so: the screens then show KeySetupView. */
  private checkKeyRefused(e: unknown): void {
    if (e instanceof Agent44Error && e.isInvalidKey) {
      this.keyProblem.value = `agent44 refused the public SDK key: ${e.message}. Check it was copied whole, and is for this workspace.`;
    }
  }

  /** Loads `settings`. Calls while a load is under way share it. */
  loadSettings(): Promise<void> {
    const client = this._client;
    if (!client) return Promise.resolve();
    if (this.loadingSettings) return this.loadingSettings;
    const run = (async () => {
      try {
        const settings = await client.conversations.settings();
        if (this._client === client) this.settings.value = settings;
      } catch (e) {
        this.checkKeyRefused(e);
        sdkError('settings', e, `agent44: loading the messenger's settings failed: ${String(e)}`);
      } finally {
        this.loadingSettings = undefined;
      }
    })();
    this.loadingSettings = run;
    return run;
  }

  /** Tears the SDK down (tests, or switching keys). */
  reset(): void {
    this.teardown();
    this.disabled.value = false;
    this.keyProblem.value = undefined;
    this.pushToken = undefined;
    this.pendingPushTap = undefined;
    this.unreadCount.value = 0;
  }

  // ---- Internals ----------------------------------------------------------------------

  private ready(what: string): boolean {
    if (this._client) return true;
    if (failLoudly()) throw new Agent44NotConfiguredError();
    sdkLog(
      `agent44: ${what} skipped: the SDK is off (${this.disabled.value ? 'configure failed at launch' : 'configure has not been called'}).`,
    );
    return false;
  }

  private openPendingPushTap(): void {
    const pending = this.pendingPushTap;
    if (!pending) return;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = undefined;
    }
    if (this.disabled.value) {
      this.pendingPushTap = undefined;
      return;
    }
    if (Date.now() - pending.tappedAt > PUSH_TAP_PATIENCE_MS) {
      sdkLog("agent44: a tapped reply wasn't opened: configure or <Agent44Provider> wasn't ready within 30 seconds.");
      this.pendingPushTap = undefined;
      return;
    }
    if (!this._client || !this.host) {
      this.pendingTimer = setTimeout(() => this.openPendingPushTap(), 250);
      return;
    }
    this.pendingPushTap = undefined;
    void this.showConversation(pending.conversationId);
  }

  private async syncPushToken(force: boolean): Promise<void> {
    const client = this._client;
    const token = this.pushToken;
    if (!client || token === undefined) return;
    const registeredFor = `${client.identity.userId ?? client.identity.anonymousId}:${token}:${this.pushEnabled}:${this.pushEnvironment ?? 'null'}`;
    if (!force && (await client.identity.read(PUSH_REGISTERED_KEY)) === registeredFor) return;
    try {
      await client.devices.register(token, { environment: this.pushEnvironment, enabled: this.pushEnabled });
      await client.identity.write(PUSH_REGISTERED_KEY, registeredFor);
    } catch (e) {
      sdkError('push_token', withoutCause(e), `agent44: registering the push token failed: ${String(e)}`);
    }
  }

  private teardown(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.appStateSubscription?.remove();
    this.appStateSubscription = undefined;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = undefined;
    this._client?.close();
    this._client = undefined;
    this.settings.value = undefined;
    this.loadingSettings = undefined;
    this.coordinator = undefined;
    this.configured.value = this.configured.value + 1;
  }
}

/** A key, or undefined when it's missing or blank (an env var that wasn't set). */
function pick(key: string | undefined): string | undefined {
  const trimmed = key?.trim();
  return trimmed ? trimmed : undefined;
}

function pushType(data: Record<string, unknown> | null | undefined): 'reply' | 'campaign' | undefined {
  const type = data?.a44_type;
  return type === 'reply' || type === 'campaign' ? type : undefined;
}

/** Push token failures without their cause: a network error's cause can name the token. */
function withoutCause(error: unknown): unknown {
  return error instanceof Agent44Error && error.cause !== undefined
    ? new Agent44Error(error.message, { statusCode: error.statusCode })
    : error;
}

/** The SDK. */
export const Agent44 = new Agent44Sdk();
export type { Agent44Sdk };

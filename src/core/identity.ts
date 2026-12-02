import { Agent44ArgumentError } from './errors';
import { randomBytes, toHex } from './random';
import type { Agent44Storage } from './storage';

/**
 * Who the SDK is talking for. Mirrors agent44-flutter's `IdentityStore`.
 *
 * Every device gets a random anonymous id the first time the SDK runs, sent as
 * `X-A44-Anonymous-Id` with every request. After `identify`, the app's own user id is
 * sent as `X-A44-User-Id` too, and its identity-verification signature as `X-A44-User-Hash`
 * or its sign-in provider's token as `X-A44-User-Token` (either proves the user).
 */
export class IdentityStore {
  private static readonly anonymousKey = 'anonymous_id';
  private static readonly userKey = 'user_id';
  private static readonly hashKey = 'user_hash';
  private static readonly tokenKey = 'user_token';
  private static readonly versionKey = 'last_app_version';
  private static readonly anonymousFormat = /^[A-Za-z0-9_-]{8,64}$/;

  private _anonymousId?: string;
  private _userId?: string;
  private _userHash?: string;
  private _userToken?: string;
  private _previousVersion?: string;
  private loaded = false;

  constructor(private readonly storage: Agent44Storage) {}

  get anonymousId(): string {
    if (this._anonymousId === undefined) throw new Error('IdentityStore.load() has not run');
    return this._anonymousId;
  }

  get userId(): string | undefined {
    return this._userId;
  }

  /** The identity-verification signature for `userId`, if the app gave one. */
  get userHash(): string | undefined {
    return this._userHash;
  }

  /** The sign-in provider's token for `userId`, if the app gave one. */
  get userToken(): string | undefined {
    return this._userToken;
  }

  get isIdentified(): boolean {
    return this._userId !== undefined;
  }

  /** The app version of the previous launch, or undefined on a fresh install. */
  get previousVersion(): string | undefined {
    return this._previousVersion;
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    const stored = await this.storage.read(IdentityStore.anonymousKey);
    if (stored != null && IdentityStore.anonymousFormat.test(stored)) {
      this._anonymousId = stored;
    } else {
      this._anonymousId = IdentityStore.newAnonymousId();
      await this.storage.write(IdentityStore.anonymousKey, this._anonymousId);
    }
    this._userId = (await this.storage.read(IdentityStore.userKey)) ?? undefined;
    this._userHash = this._userId === undefined ? undefined : ((await this.storage.read(IdentityStore.hashKey)) ?? undefined);
    this._userToken = this._userId === undefined ? undefined : ((await this.storage.read(IdentityStore.tokenKey)) ?? undefined);
    this.loaded = true;
  }

  /** Reads the version stored by the last launch, then stores `appVersion` for the next. Once per process. */
  async recordLaunch(appVersion: string | undefined): Promise<void> {
    this._previousVersion = (await this.storage.read(IdentityStore.versionKey)) ?? undefined;
    if (appVersion !== undefined) await this.storage.write(IdentityStore.versionKey, appVersion);
  }

  /** Checks and tidies a user id, its signature and its sign-in token without storing anything. */
  static normalizeUser(
    userId: string,
    signature?: string | null,
    token?: string | null,
  ): { userId: string; userHash?: string; userToken?: string } {
    const trimmed = userId.trim();
    if (trimmed === '') throw new Agent44ArgumentError('userId must not be empty');
    const hash = signature?.trim().toLowerCase();
    return {
      userId: trimmed.length > 256 ? trimmed.slice(0, 256) : trimmed,
      userHash: hash ? hash : undefined,
      userToken: IdentityStore.normalizeToken(token),
    };
  }

  /** A sign-in token trimmed, or undefined when blank. */
  static normalizeToken(token?: string | null): string | undefined {
    const trimmed = typeof token === 'string' ? token.trim() : '';
    return trimmed ? trimmed : undefined;
  }

  async setUserId(userId: string, signature?: string | null, token?: string | null): Promise<void> {
    const user = IdentityStore.normalizeUser(userId, signature, token);
    this._userId = user.userId;
    this._userHash = user.userHash;
    this._userToken = user.userToken;
    await this.storage.write(IdentityStore.userKey, this._userId);
    await this.storage.write(IdentityStore.hashKey, this._userHash ?? null);
    await this.storage.write(IdentityStore.tokenKey, this._userToken ?? null);
  }

  /** Replaces the signed-in user's sign-in token (the provider refreshed it). Ignored while nobody is signed in. */
  async setUserToken(token?: string | null): Promise<void> {
    if (this._userId === undefined) return;
    this._userToken = IdentityStore.normalizeToken(token);
    await this.storage.write(IdentityStore.tokenKey, this._userToken ?? null);
  }

  /** Signs out: forgets the user and starts a new anonymous id. */
  async reset(): Promise<void> {
    this._userId = undefined;
    this._userHash = undefined;
    this._userToken = undefined;
    this._anonymousId = IdentityStore.newAnonymousId();
    await this.storage.write(IdentityStore.userKey, null);
    await this.storage.write(IdentityStore.hashKey, null);
    await this.storage.write(IdentityStore.tokenKey, null);
    await this.storage.write(IdentityStore.anonymousKey, this._anonymousId);
  }

  headers(): Record<string, string> {
    return this.headersFor(this._userId, this._userHash, this._userToken);
  }

  /** The headers for this device signed in as `userId` (anonymous when undefined). */
  headersFor(userId: string | undefined, userHash: string | undefined, userToken?: string): Record<string, string> {
    const h: Record<string, string> = { 'X-A44-Anonymous-Id': this.anonymousId };
    if (userId !== undefined) {
      h['X-A44-User-Id'] = userId;
      if (userHash !== undefined) h['X-A44-User-Hash'] = userHash;
      if (userToken !== undefined) h['X-A44-User-Token'] = userToken;
    }
    return h;
  }

  /** 32 random hex characters. */
  static newAnonymousId(): string {
    return toHex(randomBytes(16));
  }

  // ---- Small per-device sets (seen in-app messages, opened posts) -----------------

  async readSet(key: string): Promise<Set<string>> {
    const raw = await this.storage.read(key);
    if (raw == null) return new Set();
    try {
      const decoded: unknown = JSON.parse(raw);
      return Array.isArray(decoded) ? new Set(decoded.filter((v): v is string => typeof v === 'string')) : new Set();
    } catch {
      return new Set();
    }
  }

  /** Adds `value` to the set stored under `key`, keeping the newest `limit` entries. */
  async addToSet(key: string, value: string, limit = 200): Promise<void> {
    const values = [...(await this.readSet(key))].filter((v) => v !== value);
    values.push(value);
    const kept = values.length > limit ? values.slice(values.length - limit) : values;
    await this.storage.write(key, JSON.stringify(kept));
  }

  read(key: string): Promise<string | null | undefined> {
    return this.storage.read(key);
  }

  write(key: string, value: string | null): Promise<void> {
    return this.storage.write(key, value);
  }
}

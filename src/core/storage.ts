import AsyncStorage from '@react-native-async-storage/async-storage';

import { sdkError } from './log';

/**
 * Where the SDK keeps its few on-device values (the anonymous id, the signed-in user id,
 * the last app version, seen in-app messages, the push token, unsent messages).
 * `write(key, null)` deletes.
 */
export interface Agent44Storage {
  read(key: string): Promise<string | null | undefined>;
  write(key: string, value: string | null): Promise<void>;
}

/** The default: AsyncStorage, under keys prefixed `agent44.`. */
export class AsyncStorageStorage implements Agent44Storage {
  async read(key: string): Promise<string | null> {
    return AsyncStorage.getItem(`agent44.${key}`);
  }

  async write(key: string, value: string | null): Promise<void> {
    if (value === null) await AsyncStorage.removeItem(`agent44.${key}`);
    else await AsyncStorage.setItem(`agent44.${key}`, value);
  }
}

/** Keeps values in memory only. For tests, or apps that don't want anything stored. */
export class MemoryStorage implements Agent44Storage {
  readonly values: Map<string, string>;

  constructor(initial?: Record<string, string>) {
    this.values = new Map(Object.entries(initial ?? {}));
  }

  async read(key: string): Promise<string | undefined> {
    return this.values.get(key);
  }

  async write(key: string, value: string | null): Promise<void> {
    if (value === null) this.values.delete(key);
    else this.values.set(key, value);
  }
}

/**
 * Keeps the signed-in user (their id and identity-verification hash) in `secure`, and
 * everything else in `storage` (AsyncStorage unless you pass one).
 *
 * The hash is enough, with the app's public key, to act as that user, and it doesn't
 * expire. AsyncStorage is plain files that device backups copy, so pass a `secure` store
 * backed by the Keychain and the Android Keystore (expo-secure-store or
 * react-native-keychain; the README has both).
 *
 * - A user id and hash kept in `storage` by an earlier version move to `secure` the first
 *   time they're read, so a signed-in user stays signed in.
 * - Values in `secure` count only once this install has written them (it notes that in
 *   `storage`). Keychain items outlive the app, so a reinstalled app starts signed out.
 * - If `secure` can't be read, the SDK runs signed out for that launch rather than failing.
 *   If it can't delete, the stored identity is ignored from then on, so a sign-out holds.
 */
export class SecureIdentityStorage implements Agent44Storage {
  static readonly secureKeys = new Set(['user_id', 'user_hash', 'user_token']);
  private static readonly markerKey = 'identity_in_secure_storage';

  readonly secure: Agent44Storage;
  readonly storage: Agent44Storage;

  constructor(options: { secure: Agent44Storage; storage?: Agent44Storage }) {
    this.secure = options.secure;
    this.storage = options.storage ?? new AsyncStorageStorage();
  }

  async read(key: string): Promise<string | null | undefined> {
    if (!SecureIdentityStorage.secureKeys.has(key)) return this.storage.read(key);
    const legacy = await this.storage.read(key);
    if (legacy != null) {
      await this.moveToSecure();
      return legacy;
    }
    if ((await this.storage.read(SecureIdentityStorage.markerKey)) == null) return null;
    try {
      return await this.secure.read(key);
    } catch (e) {
      sdkError('storage', e, `agent44: reading "${key}" from secure storage failed: ${String(e)}`);
      return null;
    }
  }

  private async moveToSecure(): Promise<void> {
    try {
      const first = (await this.storage.read(SecureIdentityStorage.markerKey)) == null;
      for (const key of SecureIdentityStorage.secureKeys) {
        const value = await this.storage.read(key);
        if (value != null || first) await this.write(key, value ?? null);
      }
    } catch (e) {
      sdkError('storage', e, `agent44: moving the user to secure storage failed: ${String(e)}`);
    }
  }

  async write(key: string, value: string | null): Promise<void> {
    if (!SecureIdentityStorage.secureKeys.has(key)) return this.storage.write(key, value);
    if (value === null) {
      try {
        await this.secure.write(key, null);
      } catch (e) {
        sdkError('storage', e, `agent44: deleting "${key}" from secure storage failed: ${String(e)}`);
        await this.storage.write(SecureIdentityStorage.markerKey, null);
      }
    } else {
      // Secure value first, then the marker: a failure in between leaves the value unread.
      await this.secure.write(key, value);
      await this.storage.write(SecureIdentityStorage.markerKey, '1');
    }
    // Drops the copy an earlier version kept in plain storage.
    await this.storage.write(key, null);
  }
}

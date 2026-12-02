import { IdentityStore } from '../src/core/identity';
import { MemoryStorage, SecureIdentityStorage, type Agent44Storage } from '../src/core/storage';

describe('IdentityStore', () => {
  it('makes and keeps a 32-hex anonymous id, and replaces a malformed one', async () => {
    const storage = new MemoryStorage({ anonymous_id: 'bad id!' });
    const identity = new IdentityStore(storage);
    await identity.load();
    expect(identity.anonymousId).toMatch(/^[0-9a-f]{32}$/);
    expect(storage.values.get('anonymous_id')).toBe(identity.anonymousId);
    const again = new IdentityStore(storage);
    await again.load();
    expect(again.anonymousId).toBe(identity.anonymousId);
  });

  it('sends the user id and lowercase hash only while identified, and forgets them on reset', async () => {
    const identity = new IdentityStore(new MemoryStorage());
    await identity.load();
    expect(identity.headers()).toEqual({ 'X-A44-Anonymous-Id': identity.anonymousId });
    await identity.setUserId('  user-1  ', ' ABCDEF ');
    expect(identity.headers()).toEqual({ 'X-A44-Anonymous-Id': identity.anonymousId, 'X-A44-User-Id': 'user-1', 'X-A44-User-Hash': 'abcdef' });
    const before = identity.anonymousId;
    await identity.reset();
    expect(identity.userId).toBeUndefined();
    expect(identity.anonymousId).not.toBe(before);
    expect(identity.headers()).toEqual({ 'X-A44-Anonymous-Id': identity.anonymousId });
  });

  it('caps user ids at 256 characters and refuses empty ones', () => {
    expect(IdentityStore.normalizeUser('x'.repeat(300)).userId).toHaveLength(256);
    expect(() => IdentityStore.normalizeUser('   ')).toThrow('userId must not be empty');
  });

  it('records the previous launch version', async () => {
    const storage = new MemoryStorage({ last_app_version: '1.0.0' });
    const identity = new IdentityStore(storage);
    await identity.load();
    await identity.recordLaunch('1.1.0');
    expect(identity.previousVersion).toBe('1.0.0');
    expect(storage.values.get('last_app_version')).toBe('1.1.0');
  });

  it('keeps small sets with the newest entries', async () => {
    const identity = new IdentityStore(new MemoryStorage());
    await identity.load();
    for (const v of ['a', 'b', 'c', 'a']) await identity.addToSet('seen', v, 2);
    expect([...(await identity.readSet('seen'))]).toEqual(['c', 'a']);
  });
});

describe('SecureIdentityStorage', () => {
  it('keeps only the user id and hash in the secure store', async () => {
    const plain = new MemoryStorage();
    const secure = new MemoryStorage();
    const storage = new SecureIdentityStorage({ secure, storage: plain });
    await storage.write('user_id', 'u1');
    await storage.write('user_hash', 'h');
    await storage.write('anonymous_id', 'anon1234');
    expect(secure.values).toEqual(new Map([['user_id', 'u1'], ['user_hash', 'h']]));
    expect(plain.values.get('anonymous_id')).toBe('anon1234');
    expect(plain.values.has('user_id')).toBe(false);
    expect(await storage.read('user_id')).toBe('u1');
  });

  it('moves a user an earlier version kept in plain storage', async () => {
    const plain = new MemoryStorage({ user_id: 'u1', user_hash: 'h' });
    const secure = new MemoryStorage({ user_hash: 'left by an old install' });
    const storage = new SecureIdentityStorage({ secure, storage: plain });
    expect(await storage.read('user_id')).toBe('u1');
    expect(plain.values.has('user_id')).toBe(false);
    expect(secure.values.get('user_hash')).toBe('h');
  });

  it('ignores what a previous install left in the Keychain', async () => {
    const storage = new SecureIdentityStorage({ secure: new MemoryStorage({ user_id: 'old' }), storage: new MemoryStorage() });
    expect(await storage.read('user_id')).toBeNull();
  });

  it('runs signed out when the secure store fails, and a failed delete still signs out', async () => {
    const plain = new MemoryStorage();
    const broken: Agent44Storage = {
      read: async () => {
        throw new Error('locked');
      },
      write: async (_k, v) => {
        if (v === null) throw new Error('locked');
      },
    };
    const storage = new SecureIdentityStorage({ secure: broken, storage: plain });
    await storage.write('user_id', 'u1');
    expect(await storage.read('user_id')).toBeNull();
    await storage.write('user_id', null);
    expect(plain.values.has('identity_in_secure_storage')).toBe(false);
  });
});

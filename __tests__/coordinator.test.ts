import { Agent44Client } from '../src/client';
import { MemoryStorage } from '../src/core/storage';
import { InAppMessageCoordinator, type InAppMessagePresenter } from '../src/engagement/coordinator';
import { region, resolveStoreLink } from '../src/engagement/storeLink';
import type { InAppMessageEvent } from '../src/models/engagement';
import { KEY, fakeFetch, type Recorded } from './support/fakeFetch';

const prompt = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, kind, title: id, primary: { label: 'OK' }, ...extra });

async function make(prompts: unknown[], device: Partial<Parameters<typeof Agent44Client.create>[0]['device']> = {}, apple: unknown = { results: [] }) {
  const fetch = fakeFetch((r: Recorded) => {
    if (r.url.startsWith('https://itunes.apple.com')) return { body: apple };
    if (r.url.includes('/v1/prompts/')) return { status: 204 };
    return { body: { prompts } };
  });
  const client = await Agent44Client.create({
    publicKey: KEY,
    apiBaseUrl: 'https://a.test',
    storage: new MemoryStorage(),
    device: { platform: 'ios', appVersion: '2.0.0', ...device },
    fetch,
  });
  const shown: Array<{ id: string; storeLink?: string; onEvent: (e: InAppMessageEvent) => void }> = [];
  const present: InAppMessagePresenter = (message, onEvent, storeLink) => {
    shown.push({ id: message.id, storeLink, onEvent });
    return new Promise(() => undefined);
  };
  return { client, fetch, shown, present };
}

describe('InAppMessageCoordinator', () => {
  it('shows the first eligible message once per launch, and records what was seen', async () => {
    const { client, fetch, shown, present } = await make([prompt('a', 'announcement'), prompt('b', 'chat')]);
    const coordinator = new InAppMessageCoordinator(client, () => present);
    expect((await coordinator.check())?.id).toBe('a');
    expect(shown.map((s) => s.id)).toEqual(['a']);
    shown[0]!.onEvent('shown');
    await new Promise<void>((r) => setImmediate(r));
    expect(fetch.requests.some((r) => r.url === 'https://a.test/v1/prompts/a/events' && (r.body as Record<string, unknown>).type === 'shown')).toBe(true);
    expect(await coordinator.check()).toBeUndefined();
    // Seen, so once-only "a" is skipped the next time.
    const next = new InAppMessageCoordinator(client, () => present);
    expect((await next.check())?.id).toBe('b');
  });

  it('respects frequencies, but always shows force updates', async () => {
    const { client } = await make([]);
    await client.identity.addToSet('in_app.seen', 'once');
    await client.identity.addToSet('in_app.seen', 'every');
    await client.identity.addToSet('in_app.seen', 'force');
    await client.identity.addToSet('in_app.clicked', 'clicked');
    const coordinator = new InAppMessageCoordinator(client, () => undefined);
    const messages = ['once', 'every', 'clicked', 'until', 'force'].map((id) => ({
      id,
      kind: (id === 'force' ? 'forceUpdate' : 'announcement') as 'forceUpdate' | 'announcement',
      style: 'modal' as const,
      title: '',
      body: '',
      primary: { label: 'OK', action: 'dismiss' as const },
      dismissible: true,
      frequency: (id === 'every' ? 'everyLaunch' : id === 'clicked' || id === 'until' ? 'untilClicked' : 'once') as 'once',
      media: {},
    }));
    expect((await coordinator.eligible(messages)).map((m) => m.id)).toEqual(['every', 'until', 'force']);
  });

  it('skips a force update with no store page, and shows the next message', async () => {
    const { client, shown, present } = await make([prompt('f', 'force_update', { primary: { action: 'open_store' } }), prompt('n', 'announcement')]);
    const coordinator = new InAppMessageCoordinator(client, () => present);
    expect((await coordinator.check())?.id).toBe('n');
    expect(shown.map((s) => s.id)).toEqual(['n']);
  });

  it('gives a force update its store page from Apple, in the user storefront first', async () => {
    const { client, fetch, shown, present } = await make([prompt('f', 'force_update')], { bundleId: 'com.acme', locale: 'en-GB' }, { results: [{ trackId: 123 }] });
    await new InAppMessageCoordinator(client, () => present).check();
    expect(shown[0]).toMatchObject({ id: 'f', storeLink: 'https://apps.apple.com/app/id123' });
    const apple = fetch.requests.find((r) => r.url.startsWith('https://itunes.apple.com'))!;
    expect(apple.url).toBe('https://itunes.apple.com/lookup?bundleId=com.acme&country=gb');
    expect(apple.headers.Authorization).toBeUndefined();
  });

  it("waits without a provider, and lets the app's handler take a message", async () => {
    const { client, shown } = await make([prompt('a', 'announcement')]);
    const waiting = new InAppMessageCoordinator(client, () => undefined);
    expect(await waiting.check()).toBeUndefined();
    const handled = new InAppMessageCoordinator(client, () => undefined, () => true);
    expect((await handled.check())?.id).toBe('a');
    expect(shown).toHaveLength(0);
  });
});

describe('resolveStoreLink', () => {
  it('uses an https store_url, else Google Play for Android', async () => {
    const { client } = await make([], { platform: 'android', bundleId: 'com.acme' });
    expect(await resolveStoreLink(client, 'https://example.com/download')).toBe('https://example.com/download');
    expect(await resolveStoreLink(client, 'market://details?id=x')).toBe('https://play.google.com/store/apps/details?id=com.acme');
  });

  it('reads the region of a locale', () => {
    expect(region('en-GB')).toBe('gb');
    expect(region('zh-Hant-TW')).toBe('tw');
    expect(region('en')).toBeUndefined();
  });
});

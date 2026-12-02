import { Agent44Client, publicKeyProblem } from '../src/client';
import { Agent44ArgumentError, Agent44Error } from '../src/core/errors';
import { MemoryStorage } from '../src/core/storage';
import { KEY, fakeFetch, type FakeResponse, type Recorded } from './support/fakeFetch';

const device = { platform: 'ios' as const, appVersion: '2.0.0', osVersion: '17.4', locale: 'en-GB', bundleId: 'com.acme.app' };

async function make(handler: (r: Recorded) => FakeResponse | Promise<FakeResponse>, storage = new MemoryStorage()) {
  const fetch = fakeFetch(handler);
  const client = await Agent44Client.create({ publicKey: KEY, apiBaseUrl: 'https://a.test', storage, device, fetch });
  return { client, fetch, storage };
}

describe('publicKeyProblem', () => {
  it('catches mistakes without naming the key', () => {
    expect(publicKeyProblem(KEY)).toBeUndefined();
    expect(publicKeyProblem('')).toMatch(/empty/);
    expect(publicKeyProblem('a44_sec_0123456789abcdef0123')).toMatch(/secret key/);
    expect(publicKeyProblem('a44_pub_short')).toMatch(/not a public SDK key/);
    expect(publicKeyProblem('a44_pub_0123456789abcdef!')).not.toContain('0123456789abcdef');
  });

  it('refuses a bad key before touching storage or the network', async () => {
    await expect(Agent44Client.create({ publicKey: 'a44_sec_0123456789abcdef0123' })).rejects.toBeInstanceOf(Agent44ArgumentError);
  });
});

describe('Agent44Client', () => {
  it('pings /v1/identify with the device attributes', async () => {
    const { client, fetch } = await make(() => ({ status: 204 }));
    const events: string[] = [];
    client.events.subscribe((e) => events.push(e.type));
    await client.ping();
    expect(fetch.requests[0]).toMatchObject({
      url: 'https://a.test/v1/identify',
      method: 'POST',
      body: { anonymous_id: client.identity.anonymousId, attributes: { platform: 'ios', app_version: '2.0.0', os_version: '17.4', locale: 'en-GB', sdk: 'react-native' } },
    });
    expect(events).toEqual(['sessionLoaded']);
  });

  it('sends identify as the new user but keeps it only once agent44 has it', async () => {
    let refuse = true;
    const { client, fetch } = await make(() => (refuse ? { status: 401, body: { error: "This user couldn't be verified" } } : { status: 204 }));
    const signature = 'A'.repeat(64);
    const error = await client.identify({ userId: 'u1', email: 'ada@example.com', signature, company: { name: 'Acme', employment: { title: 'CTO' } } }).catch((e) => e);
    expect(error).toBeInstanceOf(Agent44Error);
    expect(error.statusCode).toBe(401);
    expect(client.identity.userId).toBeUndefined();
    expect(fetch.requests[0]!.headers['X-A44-User-Id']).toBe('u1');
    expect(fetch.requests[0]!.headers['X-A44-User-Hash']).toBe('a'.repeat(64));
    expect(fetch.requests[0]!.body).toMatchObject({ external_user_id: 'u1', user_hash: 'a'.repeat(64), email: 'ada@example.com', company: { name: 'Acme', employment: { title: 'CTO' } } });
    refuse = false;
    await client.identify({ userId: 'u1', signature });
    expect(client.identity.userId).toBe('u1');
  });

  it('lets a logout during identify win', async () => {
    let release: () => void = () => undefined;
    const { client } = await make((r) =>
      r.body && (r.body as Record<string, unknown>).external_user_id ? new Promise((resolve) => (release = () => resolve({ status: 204 }))) : { status: 204 },
    );
    const signingIn = client.identify({ userId: 'u1' });
    await new Promise<void>((r) => setImmediate(r));
    await client.logout();
    release();
    await signingIn;
    expect(client.identity.userId).toBeUndefined();
  });

  it('refuses a malformed profile and sends nothing', async () => {
    const { client, fetch } = await make(() => ({ status: 204 }));
    await expect(client.identify({ userId: 'u', email: 'not-an-email' })).rejects.toBeInstanceOf(Agent44ArgumentError);
    await expect(client.identify({ userId: 'u', signature: 'xyz' })).rejects.toBeInstanceOf(Agent44ArgumentError);
    await expect(client.identify({ userId: 'u', avatarUrl: 'ftp://x' })).rejects.toBeInstanceOf(Agent44ArgumentError);
    await expect(client.setAttributes({ when: new Date() })).rejects.toBeInstanceOf(Agent44ArgumentError);
    expect(fetch.requests).toHaveLength(0);
  });

  it('sets attributes without the device ones', async () => {
    const { client, fetch } = await make(() => ({ status: 204 }));
    await client.setAttributes({ plan: 'pro', trial: null });
    expect((fetch.requests[0]!.body as Record<string, unknown>).attributes).toEqual({ plan: 'pro', trial: null });
  });

  it('validates segments and events', async () => {
    const { client, fetch } = await make(() => ({ status: 204 }));
    await client.users.setSegments([' VIP ', 'beta', 'vip']);
    expect(fetch.requests[0]!.body).toEqual({ segments: ['vip', 'beta'], overwrite: false });
    await expect(client.users.setSegments(['no spaces'])).rejects.toBeInstanceOf(Agent44ArgumentError);
    await client.users.setSegments([]);
    expect(fetch.requests).toHaveLength(1);
    expect(() => client.users.trackEvent('Bad!')).toThrow(Agent44ArgumentError);
    await client.users.trackEvent('Checkout failed', { data: { items: 3 }, color: 'red' });
    expect(fetch.requests[1]!.body).toMatchObject({ name: 'Checkout failed', color: 'red', data: { items: 3 } });
    await expect(client.users.trackEvent('Ok', { data: { d: new Date() } })).resolves.toBeUndefined();
    expect(fetch.requests).toHaveLength(2);
  });

  it('runs workflows and reports activity', async () => {
    const { client, fetch } = await make(() => ({ body: { conversation: { id: 'c1' }, messages: [] } }));
    const activity: string[] = [];
    client.conversationActivity.subscribe((id) => activity.push(id));
    const thread = await client.runWorkflow(' onboarding ');
    expect(fetch.requests[0]!.url).toBe('https://a.test/v1/workflows/onboarding/run');
    expect(fetch.requests[0]!.body).toEqual({});
    expect(thread.conversation.id).toBe('c1');
    expect(activity).toEqual(['c1']);
    await client.runWorkflow('onboarding', 'c1');
    expect(fetch.requests[1]!.body).toEqual({ conversation_id: 'c1' });
    await expect(client.runWorkflow('  ')).rejects.toBeInstanceOf(Agent44ArgumentError);
  });

  it('sends in-app prompt queries with the previous version and OS', async () => {
    const storage = new MemoryStorage({ last_app_version: '1.9.0' });
    const { client, fetch } = await make(() => ({ body: { prompts: [] } }), storage);
    await client.engagement.inAppMessages();
    expect(fetch.requests[0]!.url).toBe('https://a.test/v1/prompts?platform=ios&app_version=2.0.0&previous_version=1.9.0&os_version=17.4');
  });

  it('shows local and welcome messages, and records answers to them', async () => {
    const { client } = await make(() => ({ status: 204 }));
    let changes = 0;
    client.localMessagesChanged.subscribe(() => changes++);
    client.setWelcomeMessages([{ type: 'text', text: 'Hi' }]);
    const local = client.showMessage({ type: 'field', id: 'email', text: 'Your email?', explain: 'you@example.com' });
    client.updateLocalMessage(local.id, { type: 'field', id: 'email', text: 'Your email?', explain: '', value: 'a@b.co' });
    expect(client.localMessages[0]!.content).toMatchObject({ value: 'a@b.co' });
    expect(client.welcomeMessages[0]!.id).toBe('welcome_0');
    expect(changes).toBe(3);
  });

  it('reads the main image and reports updates and posts once per session', async () => {
    const image = 'https://acme.agent44.ai/changelog/media/0b0e7a52-6f0e-4c53-9d0b-2a4d5f1c7e11';
    const { client, fetch } = await make((r) => {
      if (r.method === 'POST' && r.url.includes('/v1/changelog/gone/events')) return { status: 404, body: { error: 'Not found' } };
      if (r.method === 'POST') return { status: 204 };
      if (r.url.includes('/v1/changelog')) return { body: { entries: [{ id: 'e1', title: 'Dark mode', published_at: '2026-11-01T09:00:00Z', image }, { id: 'e2', title: 'No image', image: null }] } };
      return { body: { posts: [{ id: 'p1', title: 'News', image }] } };
    });
    const page = await client.engagement.changelog();
    expect(page.entries.map((e) => e.image)).toEqual([image, undefined]);
    expect((await client.engagement.posts()).posts[0]?.image).toBe(image);

    await client.engagement.trackChangelog('e1', 'shown');
    await client.engagement.trackChangelog('e1', 'shown');
    await client.engagement.trackChangelog('e1', 'clicked');
    await client.engagement.trackPost('p1', 'clicked');
    await client.engagement.trackPost('p1', 'clicked');
    const posts = fetch.requests.filter((r) => r.method === 'POST');
    expect(posts.map((r) => [r.url, r.body])).toEqual([
      ['https://a.test/v1/changelog/e1/events', { type: 'shown', app_version: '2.0.0' }],
      ['https://a.test/v1/changelog/e1/events', { type: 'clicked', app_version: '2.0.0' }],
      ['https://a.test/v1/prompts/p1/events', { type: 'clicked', app_version: '2.0.0' }],
    ]);
    // A server that doesn't count changelog views yet answers 404: not an error.
    await expect(client.engagement.trackChangelog('gone', 'shown')).resolves.toBeUndefined();
  });
});

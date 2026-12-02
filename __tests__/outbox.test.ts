import { ConversationsApi } from '../src/api/conversations';
import { Agent44Error } from '../src/core/errors';
import { Agent44Http } from '../src/core/http';
import { MemoryStorage } from '../src/core/storage';
import { MessageOutbox, type OutboxSent } from '../src/messenger/outbox';
import { KEY, conversationJson, fakeFetch, flush, messageJson, type FakeResponse } from './support/fakeFetch';

function setup(handler: (url: string, body: Record<string, unknown>) => FakeResponse, storage = new MemoryStorage()) {
  const fetch = fakeFetch((r) => handler(r.url, (r.body ?? {}) as Record<string, unknown>));
  const http = new Agent44Http({ baseUrl: 'https://a.test', publicKey: KEY, identityHeaders: () => ({}), fetch });
  const api = new ConversationsApi(http);
  const sent: OutboxSent[] = [];
  const outbox = new MessageOutbox({
    api,
    read: (k) => storage.read(k),
    write: (k, v) => storage.write(k, v),
    retryDelays: [1, 1],
    onSent: (s) => sent.push(s),
  });
  return { outbox, fetch, sent, storage };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await flush();
};

describe('MessageOutbox', () => {
  it('opens a new conversation with the first message, then sends the rest into it, in order', async () => {
    const { outbox, fetch, sent } = setup((url, body) =>
      url.endsWith('/v1/conversations')
        ? { body: { conversation: conversationJson('c1'), messages: [messageJson('m1', 'user', String(body.body), undefined, { client_id: body.client_id })] } }
        : { body: { message: messageJson('m2', 'user', String(body.body), '2026-11-20T10:01:00Z', { client_id: body.client_id }) } },
    );
    const thread = outbox.newThread;
    const first = outbox.add(thread, 'Hello');
    outbox.add(thread, 'Are you there?');
    expect(outbox.items(thread).map((i) => i.status)).toEqual(['sending', 'sending']);
    await settle();
    expect(fetch.requests.map((r) => r.url)).toEqual(['https://a.test/v1/conversations', 'https://a.test/v1/conversations/c1/messages']);
    expect((fetch.requests[0]!.body as Record<string, unknown>).client_id).toBe(first.clientId);
    expect(first.clientId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent.map((s) => [s.thread, s.started])).toEqual([
      ['c1', true],
      ['c1', false],
    ]);
    expect(outbox.resolve(thread)).toBe('c1');
    expect(outbox.newThread).not.toBe(thread);
    expect(outbox.isEmpty).toBe(true);
  });

  it("keeps a failure, and only retries unasked once the server dedupes", async () => {
    let fail = true;
    const { outbox, fetch } = setup(() => (fail ? { fail: true } : { body: { message: messageJson('m1', 'user', 'x') } }));
    outbox.add('c1', 'x');
    await settle();
    expect(outbox.items('c1')[0]!.status).toBe('failed');
    expect(fetch.requests).toHaveLength(1);
    outbox.retryFailed();
    await settle();
    expect(fetch.requests).toHaveLength(1);
    fail = false;
    outbox.serverDedupes = true; // sends what was waiting
    await settle();
    expect(fetch.requests).toHaveLength(2);
    expect(fetch.requests[1]!.body).toEqual(fetch.requests[0]!.body);
    expect(outbox.isEmpty).toBe(true);
  });

  it('retries a lost answer by itself with the same client id once the server dedupes', async () => {
    let n = 0;
    const { outbox, fetch } = setup(() => (++n < 3 ? { fail: true } : { body: { message: messageJson('m1', 'user', 'x') } }));
    outbox.serverDedupes = true;
    outbox.add('c1', 'x');
    await settle();
    await new Promise<void>((r) => setTimeout(r, 20));
    await settle();
    expect(fetch.requests).toHaveLength(3);
    expect(new Set(fetch.requests.map((r) => (r.body as Record<string, unknown>).client_id)).size).toBe(1);
  });

  it("doesn't retry a refusal unasked", async () => {
    const { outbox } = setup(() => ({ status: 422, body: { error: 'Too long' } }));
    outbox.serverDedupes = true;
    outbox.add('c1', 'x');
    await settle();
    const item = outbox.items('c1')[0]!;
    expect(item.status).toBe('failed');
    expect((item.error as Agent44Error).message).toBe('Too long');
    expect(MessageOutbox.isRetryable(item.error)).toBe(false);
  });

  it('saves unsent messages and restores them as failed', async () => {
    const storage = new MemoryStorage();
    const { outbox } = setup(() => ({ fail: true }), storage);
    outbox.add('c1', 'kept', [{ id: 'att1', name: 'a.png', type: 'image/png', size: 3, localUri: 'file:///a.png' }]);
    await settle();
    await outbox.saved;
    const saved = JSON.parse(storage.values.get('outbox')!);
    expect(saved.v).toBe(1);
    expect(saved.threads.c1[0]).toMatchObject({ body: 'kept', attachments: [{ id: 'att1', name: 'a.png', type: 'image/png', size: 3 }] });
    const { outbox: next } = setup(() => ({ fail: true }), storage);
    await next.restore();
    expect(next.items('c1')).toMatchObject([{ body: 'kept', status: 'failed' }]);
    expect(next.items('c1')[0]!.attachments[0]!.localUri).toBeUndefined();
  });

  it('settles messages that came back in a poll, and holds a thread until released', async () => {
    const { outbox, fetch } = setup(() => ({ body: { message: messageJson('m1', 'user', 'x') } }));
    const thread = outbox.newThread;
    outbox.hold(thread);
    const item = outbox.add(thread, 'x');
    await settle();
    expect(fetch.requests).toHaveLength(0);
    outbox.settle(thread, [item.clientId]);
    expect(outbox.items(thread)).toHaveLength(0);
    outbox.add(thread, 'y');
    outbox.release(thread, 'c9');
    await settle();
    expect(fetch.requests[0]!.url).toBe('https://a.test/v1/conversations/c9/messages');
  });

  it('clears everything on sign-out', async () => {
    const storage = new MemoryStorage();
    const { outbox } = setup(() => ({ fail: true }), storage);
    outbox.add('c1', 'x');
    await settle();
    await outbox.clear();
    expect(outbox.isEmpty).toBe(true);
    expect(storage.values.has('outbox')).toBe(false);
  });
});

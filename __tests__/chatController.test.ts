import { Agent44Client } from '../src/client';
import { MemoryStorage } from '../src/core/storage';
import { ChatController } from '../src/messenger/chatController';
import { openConversations } from '../src/ui/routes';
import { KEY, conversationJson, fakeFetch, flush, messageJson, type FakeResponse, type Recorded } from './support/fakeFetch';

async function make(handler: (r: Recorded) => FakeResponse) {
  const fetch = fakeFetch(handler);
  const client = await Agent44Client.create({ publicKey: KEY, apiBaseUrl: 'https://a.test', storage: new MemoryStorage(), device: { platform: 'ios' }, fetch });
  return { client, fetch };
}

const settle = async () => {
  for (let i = 0; i < 12; i++) await flush();
};

describe('ChatController', () => {
  beforeEach(() => jest.useRealTimers());

  it('loads, polls with since, announces replies, marks them read and settles sent messages', async () => {
    let polls = 0;
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: { name: 'Acme', idempotent_sends: true } };
      if (r.url.includes('/read')) return { status: 204 };
      if (r.url.includes('/v1/conversations/c1?since=')) {
        polls++;
        return {
          body: { conversation: conversationJson('c1', { unread: true }), messages: [messageJson('m2', 'agent', 'Hi! [1]', '2026-11-20T10:02:00.000001Z', { sources: [{ n: 1, title: 'Refunds', url: 'https://x' }] })] },
          headers: { 'X-A44-Poll-After': '1' },
        };
      }
      return { body: { conversation: conversationJson('c1'), messages: [messageJson('m1', 'user', 'Hello', '2026-11-20T10:01:00.123456Z', { client_id: 'cid-1' })] } };
    });
    const events: string[] = [];
    client.events.subscribe((e) => events.push(e.type));
    const chat = new ChatController(client, { conversationId: 'c1', describe: String, pollIntervalMs: 50 });
    chat.start();
    await settle();
    expect(chat.messages.map((m) => m.id)).toEqual(['m1']);
    expect(openConversations.isOpen('c1')).toBe(true);
    await chat.refresh();
    await settle();
    expect(polls).toBe(1);
    expect(fetch.requests.find((r) => r.url.includes('since='))!.url).toBe('https://a.test/v1/conversations/c1?since=2026-11-20T10%3A01%3A00.123456Z');
    expect(chat.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(events).toEqual(['chatOpened', 'messageReceived']);
    expect(fetch.requests.some((r) => r.url.endsWith('/v1/conversations/c1/read'))).toBe(true);
    expect(chat.entries()[1]!.sources[0]!.title).toBe('Refunds');
    chat.dispose();
    expect(openConversations.isOpen('c1')).toBe(false);
    expect(events[events.length - 1]).toBe('chatClosed');
  });

  it('shows the question of a quick-reply picker the app showed, with its chips', async () => {
    const { client } = await make((r) => (r.url.endsWith('/v1/messenger') ? { body: { name: 'Acme' } } : { body: { conversation: conversationJson('c1'), messages: [] } }));
    const chat = new ChatController(client, { conversationId: 'c1', describe: String });
    client.showMessage({
      type: 'picker',
      id: 'topic',
      text: 'What is it about?',
      style: 'quick_replies',
      choices: [{ value: 'bug', label: 'A bug' }],
    });
    const entries = chat.entries();
    expect(entries[entries.length - 1]!.body).toBe('What is it about?');
    expect(chat.quickReplies(entries)?.picker.choices.map((c) => c.label)).toEqual(['A bug']);
  });

  it('backs off after failures and follows the server hint within 2–60 s', async () => {
    const { client } = await make(() => ({ status: 204 }));
    const chat = new ChatController(client, { conversationId: 'c1', describe: String });
    expect(chat.nextPoll(undefined)).toBe(4000);
    expect(chat.nextPoll(500)).toBe(2000);
    expect(chat.nextPoll(600_000)).toBe(60_000);
    expect(chat.nextPoll(9000)).toBe(9000);
  });

  it('resumes the latest open conversation and sends what was written meanwhile there', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: { name: 'Acme' } };
      if (r.url.endsWith('/v1/conversations') && r.method === 'GET')
        return { body: { conversations: [conversationJson('closed1', { status: 'closed' }), conversationJson('open1')] } };
      if (r.url.endsWith('/messages')) return { body: { message: messageJson('m9', 'user', 'typed early', '2026-11-20T11:00:00Z', { client_id: (r.body as Record<string, string>).client_id }) } };
      return { body: { conversation: conversationJson('open1'), messages: [] } };
    });
    const chat = new ChatController(client, { resumeLatest: true, describe: String });
    chat.start();
    chat.queue('typed early');
    expect(chat.entries().map((e) => e.outgoing?.status)).toEqual(['sending']);
    await settle();
    expect(chat.id).toBe('open1');
    expect(fetch.requests.some((r) => r.url === 'https://a.test/v1/conversations/open1/messages')).toBe(true);
    expect(chat.entries().map((e) => e.id)).toEqual(['m9']);
    chat.dispose();
  });

  it('starts a new conversation with a picker answer, and records the choice', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: { name: 'Acme' } };
      return { body: { conversation: conversationJson('n1'), messages: [messageJson('u1', 'user', 'Billing')] } };
    });
    client.setWelcomeMessages([{ type: 'picker', id: 'topic', text: 'About?', choices: [{ value: 'billing', label: 'Billing' }] }]);
    const events: unknown[] = [];
    client.events.subscribe((e) => events.push(e));
    const chat = new ChatController(client, { describe: String });
    chat.start();
    const entry = chat.entries()[0]!;
    expect(entry.isLocal).toBe(true);
    await chat.choose(entry, entry.content as never, { value: 'billing', label: 'Billing' });
    const create = fetch.requests.find((r) => r.method === 'POST')!;
    expect(create.body).toEqual({ body: 'Billing', choice: { id: 'topic', value: 'billing' } });
    expect(client.welcomeMessages[0]!.content).toMatchObject({ choices: [{ value: 'billing', selected: true }] });
    expect(events).toContainEqual({ type: 'pickerAnswered', pickerId: 'topic', value: 'billing', label: 'Billing' });
    expect(chat.id).toBe('n1');
    chat.dispose();
  });
});

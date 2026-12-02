import { Agent44Client } from '../src/client';
import { MemoryStorage } from '../src/core/storage';
import { ChatController } from '../src/messenger/chatController';
import { isQuickReplies, messageContentToJson, parseMessageContent } from '../src/models/content';
import { isFromAiAgent, parseMessage } from '../src/models/conversation';
import { parseMessengerSettings, starterAnswer, starterQuestion } from '../src/models/messenger';
import { KEY, conversationJson, fakeFetch, flush, messageJson, type FakeResponse, type Recorded } from './support/fakeFetch';

const question = {
  type: 'picker',
  id: 'topic',
  text: 'Pick what fits best, or type your question.',
  required: false,
  style: 'quick_replies',
  choices: [
    { value: 'question', label: 'I have a question', selected: false },
    { value: 'person', label: 'Talk to a person', selected: false },
  ],
};

const messenger = {
  name: 'Acme',
  idempotent_sends: true,
  starter: {
    workflow: 'welcome',
    version: 3,
    sender: { name: 'Acme', kind: 'workflow' },
    messages: [{ type: 'text', text: 'Hi! How can we help today?' }, question],
  },
};

async function make(handler: (r: Recorded) => FakeResponse) {
  const fetch = fakeFetch(handler);
  const client = await Agent44Client.create({ publicKey: KEY, apiBaseUrl: 'https://a.test', storage: new MemoryStorage(), device: { platform: 'ios' }, fetch });
  return { client, fetch };
}

const settle = async () => {
  for (let i = 0; i < 12; i++) await flush();
};

/** What agent44 answers when a starter opens the conversation. */
function opened(r: Recorded): FakeResponse {
  const body = r.body as { body: string; client_id: string };
  return {
    body: {
      conversation: conversationJson('c7'),
      messages: [
        messageJson('g1', 'agent', 'Hi! How can we help today?', '2026-11-20T10:00:01.000001Z', { sender_kind: 'workflow', author_name: 'Acme' }),
        messageJson('g2', 'agent', 'Pick what fits best, or type your question.\n• I have a question\n• Talk to a person', '2026-11-20T10:00:02.000002Z', {
          sender_kind: 'workflow',
          author_name: 'Acme',
          content: { ...question, choices: [question.choices[0], { ...question.choices[1], selected: true }] },
        }),
        messageJson('u1', 'user', body.body, '2026-11-20T10:00:03.000003Z', { client_id: body.client_id }),
        messageJson('g3', 'agent', 'Connecting you with the team.', '2026-11-20T10:00:04.000004Z', { sender_kind: 'workflow', author_name: 'Acme' }),
      ],
    },
  };
}

describe('workflow models', () => {
  it('parses the starter, quick replies and sender_kind', () => {
    const settings = parseMessengerSettings(messenger);
    const starter = settings.starter!;
    expect(starter).toMatchObject({ workflow: 'welcome', version: 3, senderName: 'Acme', senderKind: 'workflow' });
    expect(starterQuestion(starter)?.id).toBe('topic');
    expect(starterAnswer(starter, 'person')).toEqual({ workflow: 'welcome', version: 3, choice: 'person' });
    expect(starterAnswer(starter)).toEqual({ workflow: 'welcome', version: 3, choice: null });
    expect(parseMessengerSettings({ name: 'x' }).starter).toBeUndefined();
    expect(parseMessengerSettings({ name: 'x', starter: { workflow: 'w', version: 1, messages: [] } }).starter).toBeUndefined();

    const picker = parseMessageContent(question)!;
    expect(isQuickReplies(picker)).toBe(true);
    expect(messageContentToJson(picker)).toMatchObject({ style: 'quick_replies' });
    expect(isQuickReplies(parseMessageContent({ ...question, style: 'buttons' }))).toBe(false);

    expect(isFromAiAgent(parseMessage(messageJson('m', 'agent', 'Hi', undefined, { sender_kind: 'ai_agent' }))!)).toBe(true);
    expect(isFromAiAgent(parseMessage(messageJson('m', 'agent', 'Hi'))!)).toBe(true);
    const workflow = parseMessage(messageJson('m', 'agent', 'Hi', undefined, { sender_kind: 'workflow' }))!;
    expect(workflow.senderKind).toBe('workflow');
    expect(isFromAiAgent(workflow)).toBe(false);
    expect(parseMessage(messageJson('m', 'teammate', 'Hi', undefined, { sender_kind: 'workflow' }))!.senderKind).toBeUndefined();
  });
});

describe('ChatController and workflows', () => {
  it('shows the starter in a new chat, and a quick reply opens the conversation from it', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: messenger };
      if (r.url.endsWith('/v1/conversations') && r.method === 'POST') return opened(r);
      if (r.url.includes('/read')) return { status: 204 };
      return { body: { conversation: conversationJson('c7'), messages: [] } };
    });
    const chat = new ChatController(client, { describe: String, pollIntervalMs: 3_600_000 });
    chat.start();
    await settle();
    const entries = chat.entries();
    expect(entries.map((e) => e.id)).toEqual(['starter:0', 'starter:1']);
    expect(entries.every((e) => e.senderKind === 'workflow' && e.isStarter)).toBe(true);
    expect(entries[1]!.body).toBe('Pick what fits best, or type your question.');
    const chips = chat.quickReplies(entries)!;
    expect(chips.picker.choices.map((c) => c.label)).toEqual(['I have a question', 'Talk to a person']);

    await chat.choose(chips.entry, chips.picker, chips.picker.choices[1]!);
    expect(chat.quickReplies(chat.entries())).toBeUndefined();
    await settle();
    const post = fetch.requests.find((r) => r.method === 'POST' && r.url.endsWith('/v1/conversations'))!;
    expect(post.body).toMatchObject({ body: 'Talk to a person', starter: { workflow: 'welcome', version: 3, choice: 'person' } });
    expect(chat.id).toBe('c7');
    const after = chat.entries();
    expect(after.map((e) => e.id)).toEqual(['g1', 'g2', 'u1', 'g3']);
    expect(after[1]!.body).toBe('Pick what fits best, or type your question.');
    expect(chat.quickReplies(after)).toBeUndefined();
    chat.dispose();
  });

  it('typing in a new chat sends the starter with no choice', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: messenger };
      if (r.url.endsWith('/v1/conversations') && r.method === 'POST') return opened(r);
      if (r.url.includes('/read')) return { status: 204 };
      return { body: { conversation: conversationJson('c7'), messages: [] } };
    });
    const chat = new ChatController(client, { describe: String, pollIntervalMs: 3_600_000 });
    chat.start();
    await settle();
    chat.queue('Where is my order?');
    await settle();
    const post = fetch.requests.find((r) => r.method === 'POST' && r.url.endsWith('/v1/conversations'))!;
    expect(post.body).toMatchObject({ body: 'Where is my order?', starter: { workflow: 'welcome', version: 3, choice: null } });
    chat.dispose();
  });

  it('offers quick replies for the newest unanswered question only, and answers with reply_to', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: { name: 'Acme' } };
      if (r.url.includes('/read')) return { status: 204 };
      if (r.url.endsWith('/messages')) return { body: { message: messageJson('m3', 'user', 'I have a question', '2026-11-20T10:03:00Z') } };
      return {
        body: {
          conversation: conversationJson('c1'),
          messages: [
            messageJson('m1', 'user', 'Hello', '2026-11-20T10:01:00Z'),
            messageJson('m2', 'agent', 'Pick one\n• I have a question\n• Talk to a person', '2026-11-20T10:02:00Z', { sender_kind: 'ai_agent', content: question }),
          ],
        },
      };
    });
    const chat = new ChatController(client, { conversationId: 'c1', describe: String, pollIntervalMs: 3_600_000 });
    chat.start();
    await settle();
    const chips = chat.quickReplies(chat.entries())!;
    expect(chips.entry.id).toBe('m2');
    expect(chips.entry.body).toBe('Pick what fits best, or type your question.');
    await chat.choose(chips.entry, chips.picker, chips.picker.choices[0]!);
    await settle();
    const post = fetch.requests.find((r) => r.url.endsWith('/v1/conversations/c1/messages'))!;
    expect(post.body).toEqual({ body: 'I have a question', reply_to: 'm2', choice: { id: 'topic', value: 'question' } });
    expect(chat.quickReplies(chat.entries())).toBeUndefined();
    chat.dispose();
  });
});

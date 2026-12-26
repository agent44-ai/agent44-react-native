import { Agent44Client } from '../src/client';
import { MemoryStorage } from '../src/core/storage';
import { ChatController } from '../src/messenger/chatController';
import { parseMessageContent, messageContentToJson } from '../src/models/content';
import { parseConversation } from '../src/models/conversation';
import { looksLikeEmail } from '../src/ui/messenger/RichContent';
import { defaultStrings, format } from '../src/ui/strings';
import { KEY, conversationJson, fakeFetch, flush, messageJson, type FakeResponse, type Recorded } from './support/fakeFetch';

async function make(handler: (r: Recorded) => FakeResponse) {
  const fetch = fakeFetch(handler);
  const client = await Agent44Client.create({ publicKey: KEY, apiBaseUrl: 'https://a.test', storage: new MemoryStorage(), device: { platform: 'ios' }, fetch });
  return { client, fetch };
}

const settle = async () => {
  for (let i = 0; i < 12; i++) await flush();
};

describe('email capture', () => {
  it('reads ask_email, false from a server that does not say', () => {
    expect(parseConversation(conversationJson('c1'))!.askEmail).toBe(false);
    expect(parseConversation({ ...conversationJson('c1'), ask_email: true })!.askEmail).toBe(true);
    expect(parseConversation({ ...conversationJson('c1'), ask_email: 'yes' })!.askEmail).toBe(false);
  });

  it('keeps a field format of email only, both ways', () => {
    const email = parseMessageContent({ type: 'field', id: 'email', text: 'Your email?', format: 'email' });
    expect(email).toMatchObject({ type: 'field', format: 'email' });
    expect(messageContentToJson(email!)).toMatchObject({ format: 'email' });
    const other = parseMessageContent({ type: 'field', id: 'x', text: 'Order?', format: 'phone' });
    expect(other && 'format' in other).toBe(false);
  });

  it('checks an address roughly before sending', () => {
    expect(looksLikeEmail('sam@example.com')).toBe(true);
    for (const bad of ['sam', 'sam@', 'sam@example', 'a b@example.com', '@example.com']) expect(looksLikeEmail(bad)).toBe(false);
  });

  it('says where replies go', () => {
    expect(format.emailCaptureSaved(defaultStrings, 'sam@example.com', false)).toBe(
      "We'll email replies to sam@example.com. Check your inbox to confirm it's yours.",
    );
    expect(format.emailCaptureSaved(defaultStrings, 'sam@example.com', true)).toBe("We'll email replies to sam@example.com too.");
  });

  it('saves the address on the conversation and remembers it, and No thanks hides the card', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/v1/messenger')) return { body: { name: 'Acme' } };
      if (r.url.includes('/read')) return { status: 204 };
      if (r.url.endsWith('/v1/conversations/c1/email')) return { body: { email: 'kept@example.com', confirmed: true } };
      return { body: { conversation: { ...conversationJson('c1'), ask_email: true }, messages: [messageJson('m1', 'user', 'Hello', '2026-11-20T10:01:00.123456Z')] } };
    });
    const chat = new ChatController(client, { conversationId: 'c1', describe: String, pollIntervalMs: 60_000 });
    chat.start();
    await settle();
    expect(chat.conversation?.askEmail).toBe(true);
    expect(chat.emailCardDismissed).toBe(false);

    const saved = await chat.saveEmail(' sam@example.com ');
    const sent = fetch.requests.find((r) => r.url.endsWith('/email'))!;
    expect(sent.method).toBe('POST');
    expect(sent.body).toEqual({ email: 'sam@example.com' });
    expect(saved).toEqual({ email: 'kept@example.com', confirmed: true });
    expect(chat.savedEmail).toEqual(saved);

    chat.dismissEmailCard();
    expect(chat.emailCardDismissed).toBe(true);
    chat.dispose();
  });
});

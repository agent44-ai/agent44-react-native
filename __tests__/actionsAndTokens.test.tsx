import { fireEvent, render, screen } from '@testing-library/react-native';

import { ConversationsApi } from '../src/api/conversations';
import { Agent44Client } from '../src/client';
import { Agent44Error } from '../src/core/errors';
import { MemoryStorage } from '../src/core/storage';
import { ChatController } from '../src/messenger/chatController';
import { isConfirmOpen, messageContentToJson, parseMessageContent, type ConfirmContent } from '../src/models/content';
import { makePalette } from '../src/theme/theme';
import { Agent44UiContext, type Agent44Ui } from '../src/ui/context';
import { RichContent } from '../src/ui/messenger/RichContent';
import { defaultStrings } from '../src/ui/strings';
import { KEY, conversationJson, fakeFetch, flush, messageJson, type FakeResponse, type Recorded } from './support/fakeFetch';

async function make(handler: (r: Recorded) => FakeResponse | Promise<FakeResponse>) {
  const fetch = fakeFetch(handler);
  const client = await Agent44Client.create({ publicKey: KEY, apiBaseUrl: 'https://a.test', storage: new MemoryStorage(), device: { platform: 'ios' }, fetch });
  return { client, fetch };
}

const settle = async () => {
  for (let i = 0; i < 12; i++) await flush();
};

const expired: FakeResponse = { status: 401, body: { error: "This user couldn't be verified", code: 'identity_token_expired' } };

const card = (status = 'waiting', expiresInMs = 600_000) => ({
  type: 'confirm',
  title: 'Cancel my subscription',
  body: 'Plan: Pro',
  confirm_label: 'Confirm',
  cancel_label: 'Cancel',
  expires_at: new Date(Date.now() + expiresInMs).toISOString(),
  status,
});

describe('sign-in tokens', () => {
  it('identify sends the token, keeps it, and every request carries it', async () => {
    const { client, fetch } = await make((r) => (r.url.endsWith('/v1/conversations') ? { body: { conversations: [] } } : { status: 204 }));
    await client.identify({ userId: 'u1', token: ' eyJ.a.b ' });
    const identify = fetch.requests.find((r) => r.url.endsWith('/v1/identify'))!;
    expect(identify.body).toMatchObject({ user_token: 'eyJ.a.b' });
    expect(identify.headers['X-A44-User-Token']).toBe('eyJ.a.b');
    await client.conversations.list();
    expect(fetch.requests[fetch.requests.length - 1]!.headers['X-A44-User-Token']).toBe('eyJ.a.b');
    await client.updateUserToken('eyJ.c.d');
    await client.conversations.list();
    expect(fetch.requests[fetch.requests.length - 1]!.headers['X-A44-User-Token']).toBe('eyJ.c.d');
    await client.logout();
    expect(client.identity.userToken).toBeUndefined();
    await client.updateUserToken('eyJ.e.f');
    expect(client.identity.userToken).toBeUndefined();
  });

  it('an expired token asks the app once, then sends the request again with the new one', async () => {
    let asked = 0;
    const { client, fetch } = await make((r) => {
      if (!r.url.endsWith('/messages')) return { status: 204 };
      return r.headers['X-A44-User-Token'] === 'fresh' ? { body: { message: messageJson('m1', 'user', 'Hi') } } : expired;
    });
    await client.identify({ userId: 'u1', token: 'old' });
    client.onTokenExpired = async () => {
      asked++;
      return 'fresh';
    };
    const message = await client.conversations.send('c1', { body: 'Hi', clientId: 'id-1' });
    expect(message.id).toBe('m1');
    expect(asked).toBe(1);
    const sends = fetch.requests.filter((r) => r.url.endsWith('/messages'));
    expect(sends.map((s) => (s.body as { client_id: string }).client_id)).toEqual(['id-1', 'id-1']);
    expect(client.identity.userToken).toBe('fresh');
  });

  it('the launch ping recovers from an expired stored token', async () => {
    // The server reads identify's body before the header, so a stale token left in the body
    // would refuse the retry too.
    let asked = 0;
    let signedIn = false;
    const { client, fetch } = await make((r) => {
      if (!r.url.endsWith('/v1/identify')) return { status: 204 };
      if (!signedIn) {
        signedIn = true;
        return { status: 204 };
      }
      const token = (r.body as { user_token?: string }).user_token ?? r.headers['X-A44-User-Token'];
      return token === 'fresh' ? { status: 204 } : expired;
    });
    await client.identify({ userId: 'u1', token: 'old' });
    client.onTokenExpired = async () => {
      asked++;
      return 'fresh';
    };
    await client.ping();
    expect(asked).toBe(1);
    const pings = fetch.requests.filter((r) => r.url.endsWith('/v1/identify')).slice(1);
    expect(pings).toHaveLength(2);
    for (const p of pings) expect(p.body).not.toHaveProperty('user_token');
    expect(pings[1]!.headers['X-A44-User-Token']).toBe('fresh');
  });

  it('concurrent refusals share one refresh, and a second refusal is final', async () => {
    let asked = 0;
    const { client, fetch } = await make((r) => (r.url.endsWith('/v1/conversations') ? expired : { status: 204 }));
    await client.identify({ userId: 'u1', token: 'old' });
    client.onTokenExpired = async () => {
      asked++;
      await flush();
      return 'still-expired';
    };
    const results = await Promise.allSettled([client.conversations.list(), client.conversations.list()]);
    expect(asked).toBe(1);
    for (const r of results) {
      expect(r.status).toBe('rejected');
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(Agent44Error);
      expect(((r as PromiseRejectedResult).reason as Agent44Error).isTokenExpired).toBe(true);
    }
    expect(fetch.requests.filter((r) => r.url.endsWith('/v1/conversations'))).toHaveLength(4);
  });

  it('no callback, a null token or a throwing callback leaves the request refused', async () => {
    const { client, fetch } = await make((r) => (r.url.endsWith('/v1/conversations') ? expired : { status: 204 }));
    await client.identify({ userId: 'u1', token: 'old' });
    await expect(client.conversations.list()).rejects.toBeInstanceOf(Agent44Error);
    client.onTokenExpired = async () => null;
    await expect(client.conversations.list()).rejects.toBeInstanceOf(Agent44Error);
    client.onTokenExpired = async () => {
      throw new Error('signed out');
    };
    await expect(client.conversations.list()).rejects.toBeInstanceOf(Agent44Error);
    expect(fetch.requests.filter((r) => r.url.endsWith('/v1/conversations'))).toHaveLength(3);
    expect(client.identity.userToken).toBe('old');
  });
});

describe('confirm cards', () => {
  it('parse, read unknown statuses as expired, and round-trip', () => {
    const parsed = parseMessageContent(card()) as ConfirmContent;
    expect(parsed.title).toBe('Cancel my subscription');
    expect(isConfirmOpen(parsed)).toBe(true);
    expect((parseMessageContent(card('exploded')) as ConfirmContent).status).toBe('expired');
    expect(isConfirmOpen(parseMessageContent(card('waiting', -60_000)) as ConfirmContent)).toBe(false);
    expect(parseMessageContent({ type: 'confirm' })).toBeUndefined();
    expect((parseMessageContent(messageContentToJson(parsed)) as ConfirmContent).status).toBe('waiting');
  });

  it('messages declare the capability only when it is set', async () => {
    const { client, fetch } = await make(() => ({ body: { message: messageJson('m1', 'user', 'Hi') } }));
    await client.conversations.send('c1', { body: 'Hi' });
    expect(fetch.requests[0]!.body).not.toHaveProperty('capabilities');
    client.conversations.capabilities = new Set(['confirm_card']);
    await client.conversations.send('c1', { body: 'Hi' });
    expect(fetch.requests[1]!.body).toMatchObject({ capabilities: ['confirm_card'] });
  });

  it('confirm posts the decision; a 409 hands back the card as it stands', async () => {
    const { client } = await make((r) =>
      (r.body as { decision: string }).decision === 'confirm'
        ? { body: { message: messageJson('m2', 'agent', 'x', undefined, { content: card('confirmed') }) } }
        : { status: 409, body: { error: 'This request expired.', message: messageJson('m2', 'agent', 'x', undefined, { content: card('expired') }) } },
    );
    const done = await client.conversations.confirm('c1', 'm2', true);
    expect((done.content as ConfirmContent).status).toBe('confirmed');
    const refused = await client.conversations.confirm('c1', 'm2', false).catch((e: unknown) => e);
    expect((refused as Agent44Error).statusCode).toBe(409);
    expect((ConversationsApi.confirmRefusal(refused)!.content as ConfirmContent).status).toBe('expired');
    expect(ConversationsApi.confirmRefusal(new Agent44Error('x', { statusCode: 404 }))).toBeUndefined();
  });

  it('the chat hides the card body, answers a tap once and shows the new status', async () => {
    const { client, fetch } = await make((r) => {
      if (r.url.endsWith('/confirm')) return { body: { message: messageJson('m2', 'agent', 'x', undefined, { content: card('confirmed') }) } };
      if (r.url.includes('/read')) return { status: 204 };
      return {
        body: {
          conversation: conversationJson('c1'),
          messages: [messageJson('m2', 'agent', 'Cancel my subscription\nPlan: Pro', undefined, { content: card() })],
        },
      };
    });
    const chat = new ChatController(client, { conversationId: 'c1', describe: String, pollIntervalMs: 3_600_000 });
    chat.start();
    await settle();
    const entry = chat.entries().find((e) => e.id === 'm2')!;
    expect(entry.body).toBe('');
    await chat.confirm(entry, entry.content as ConfirmContent, true);
    expect(fetch.requests.filter((r) => r.url.endsWith('/confirm')).map((r) => r.body)).toEqual([{ decision: 'confirm' }]);
    expect((chat.entries().find((e) => e.id === 'm2')!.content as ConfirmContent).status).toBe('confirmed');
    chat.dispose();
  });

  it('draws Confirm and Cancel while waiting, and the outcome after', () => {
    const ui = { palette: makePalette('#2F6BFF', false), strings: defaultStrings, deepLinkSchemes: new Set<string>() } as unknown as Agent44Ui;
    const decide = jest.fn();
    const waiting = parseMessageContent(card()) as ConfirmContent;
    const { rerender } = render(
      <Agent44UiContext.Provider value={ui}>
        <RichContent content={waiting} busy={false} onConfirm={decide} />
      </Agent44UiContext.Provider>,
    );
    fireEvent.press(screen.getByText('Confirm'));
    expect(decide).toHaveBeenCalledWith(waiting, true);
    rerender(
      <Agent44UiContext.Provider value={ui}>
        <RichContent content={parseMessageContent(card('failed')) as ConfirmContent} busy={false} onConfirm={decide} />
      </Agent44UiContext.Provider>,
    );
    expect(screen.getByText("That didn't work. The team will follow up.")).toBeTruthy();
    expect(screen.queryByText('Confirm')).toBeNull();
  });
});

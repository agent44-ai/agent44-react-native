import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking, Text } from 'react-native';

import { Agent44 } from '../src/agent44';
import { Agent44Client } from '../src/client';
import { MemoryStorage } from '../src/core/storage';
import { InAppMessageCoordinator, type InAppMessagePresenter } from '../src/engagement/coordinator';
import { parseMediaResolver } from '../src/models/doc';
import { parseInAppMessage } from '../src/models/engagement';
import { storeReviewLink } from '../src/ui/engagement/InAppMessages';
import { Agent44Provider } from '../src/ui/Provider';
import { KEY, fakeFetch, type Recorded } from './support/fakeFetch';

const prompt = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind,
  style: 'modal',
  title: `Title ${id}`,
  body: '',
  primary: { label: 'Send', action: 'dismiss' },
  secondary: { label: 'Later' },
  dismissible: true,
  frequency: 'once',
  store_url: 'https://apps.apple.com/app/id1',
  ...extra,
});
const media = parseMediaResolver({});
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise<void>((r) => setImmediate(r));
};

async function client(handler: Parameters<typeof fakeFetch>[0] = () => ({ status: 204 })) {
  const fetch = fakeFetch(handler);
  const made = await Agent44Client.create({
    publicKey: KEY,
    apiBaseUrl: 'https://a.test',
    storage: new MemoryStorage(),
    device: { platform: 'ios', appVersion: '2.0.0' },
    fetch,
  });
  return { client: made, fetch };
}

describe('what the server is told', () => {
  it('sends capabilities sorted, and push=granted only once it is', async () => {
    const { client: c, fetch } = await client(() => ({ body: { prompts: [] } }));
    await c.engagement.inAppMessages();
    expect(fetch.requests[0]!.url).not.toMatch(/caps=|push=/);
    c.engagement.capabilities = new Set(['triggers', 'survey', 'deep_link']);
    c.engagement.pushGranted = () => true;
    await c.engagement.inAppMessages();
    expect(fetch.requests[1]!.url).toContain('caps=deep_link%2Csurvey%2Ctriggers');
    expect(fetch.requests[1]!.url).toContain('push=granted');
  });

  it('sends a survey answer with what was given and the app version', async () => {
    const { client: c, fetch } = await client();
    await c.engagement.respondToSurvey('p1', { score: 9, comment: '  Love it ' });
    expect(fetch.requests[0]).toMatchObject({ method: 'POST', url: 'https://a.test/v1/prompts/p1/response' });
    expect(fetch.requests[0]!.body).toEqual({ score: 9, comment: 'Love it', app_version: '2.0.0' });
    await c.engagement.respondToSurvey('p1', { choice: 0 });
    expect(fetch.requests[1]!.body).toEqual({ choice: 0, app_version: '2.0.0' });
    await expect(c.engagement.respondToSurvey('p1', { comment: ' ' })).rejects.toThrow('Give a score');
    expect(fetch.requests).toHaveLength(2);
  });

  it('registers a device with its time zone and offset from UTC', async () => {
    const { client: c, fetch } = await client();
    await c.devices.register('fcm-token_0123456789abcdef');
    const body = fetch.requests[0]!.body as Record<string, unknown>;
    expect(body.utc_offset_minutes).toBe(0 - new Date().getTimezoneOffset());
    if (body.timezone !== undefined) expect(body.timezone).toMatch(/\//);
  });
});

describe('parsing', () => {
  it('reads a survey, its trigger and the new button actions', () => {
    const message = parseInAppMessage(
      prompt('p1', 'survey', { trigger: { event: 'Order_Placed' }, survey: { kind: 'rating', options: [], comment: true, store_threshold: 4 } }),
      media,
    )!;
    expect(message.kind).toBe('survey');
    expect(message.triggerEvent).toBe('Order_Placed');
    expect(message.survey).toEqual({ kind: 'rating', options: [], comment: true, storeThreshold: 4 });
    expect(parseInAppMessage(prompt('p', 'announcement', { primary: { label: 'Go', action: 'deep_link', url: 'myapp://x' } }), media)!.primary.action).toBe('deepLink');
    expect(parseInAppMessage(prompt('p', 'announcement', { primary: { label: 'Go', action: 'request_push' } }), media)!.primary.action).toBe('requestPush');
    expect(parseInAppMessage(prompt('p', 'announcement', { primary: { label: 'Chat', action: 'open_chat' } }), media)!.primary.action).toBe('openChat');
  });

  it("skips a survey this version can't ask", () => {
    expect(parseInAppMessage(prompt('p', 'survey'), media)).toBeUndefined();
    expect(parseInAppMessage(prompt('p', 'survey', { survey: { kind: 'matrix' } }), media)).toBeUndefined();
    expect(parseInAppMessage(prompt('p', 'survey', { survey: { kind: 'choice', options: [] } }), media)).toBeUndefined();
    expect(parseInAppMessage(prompt('p', 'survey', { survey: { kind: 'nps', store_threshold: 5 } }), media)!.survey!.storeThreshold).toBeUndefined();
  });

  it('opens the App Store on its review form, other stores as they are', () => {
    expect(storeReviewLink('https://apps.apple.com/app/id1')).toBe('https://apps.apple.com/app/id1?action=write-review');
    expect(storeReviewLink('https://apps.apple.com/app/id1?mt=8')).toBe('https://apps.apple.com/app/id1?mt=8&action=write-review');
    expect(storeReviewLink('https://play.google.com/store/apps/details?id=a.b')).toBe('https://play.google.com/store/apps/details?id=a.b');
  });
});

describe('event triggers', () => {
  it('holds a triggered message until its event, whatever the case, and shows it once', async () => {
    const { client: c, fetch } = await client((r) => (r.url.includes('/v1/prompts?') ? { body: { prompts: [prompt('t', 'announcement', { trigger: { event: 'Order_Placed' } }), prompt('n', 'announcement')] } } : { status: 204 }));
    const shown: string[] = [];
    let finish: (() => void) | undefined;
    const present: InAppMessagePresenter = (message) => {
      shown.push(message.id);
      return new Promise<void>((resolve) => (finish = resolve));
    };
    const coordinator = new InAppMessageCoordinator(c, () => present);
    expect((await coordinator.check())?.id).toBe('n');
    expect(await coordinator.onEvent('other')).toBeUndefined();
    finish!();
    await settle();
    expect(shown).toEqual(['n']);
    expect((await coordinator.onEvent(' order_placed '))?.id).toBe('t');
    finish!();
    await settle();
    expect(await coordinator.onEvent('order_placed')).toBeUndefined();
    expect(shown).toEqual(['n', 't']);
    expect(fetch.requests.filter((r) => r.url.includes('/v1/prompts?'))).toHaveLength(1);
  });

  it("shows an event's message after the launch message on screen closes, not over it", async () => {
    const { client: c } = await client((r) => (r.url.includes('/v1/prompts?') ? { body: { prompts: [prompt('t', 'survey', { trigger: { event: 'checkout_done' }, survey: { kind: 'rating', options: [] } }), prompt('n', 'announcement')] } } : { status: 204 }));
    const shown: string[] = [];
    let finish: (() => void) | undefined;
    const coordinator = new InAppMessageCoordinator(c, () => (message) => {
      shown.push(message.id);
      return new Promise<void>((resolve) => (finish = resolve));
    });
    expect((await coordinator.check())?.id).toBe('n');
    expect(await coordinator.onEvent('checkout_done')).toBeUndefined();
    expect(shown).toEqual(['n']);
    finish!();
    await settle();
    expect(shown).toEqual(['n', 't']);
  });

  it('keeps an event tracked while the launch check is still loading, and shows its message when it lands', async () => {
    let land!: () => void;
    const landed = new Promise<void>((r) => (land = r));
    const { client: c } = await client(async (r) => {
      if (!r.url.includes('/v1/prompts?')) return { status: 204 };
      await landed;
      return { body: { prompts: [prompt('t', 'survey', { trigger: { event: 'checkout_done' }, survey: { kind: 'rating', options: [] } })] } };
    });
    const shown: string[] = [];
    const coordinator = new InAppMessageCoordinator(c, () => (message) => {
      shown.push(message.id);
      return new Promise(() => undefined);
    });
    const checking = coordinator.check();
    await settle();
    expect(await coordinator.onEvent('Checkout_Done')).toBeUndefined();
    land();
    expect((await checking)?.id).toBe('t');
    expect(shown).toEqual(['t']);
  });

  it('forgets an event that waited longer than a minute', async () => {
    let land!: () => void;
    const landed = new Promise<void>((r) => (land = r));
    const { client: c } = await client(async (r) => {
      if (!r.url.includes('/v1/prompts?')) return { status: 204 };
      await landed;
      return { body: { prompts: [prompt('t', 'announcement', { trigger: { event: 'checkout_done' } })] } };
    });
    const shown: string[] = [];
    const coordinator = new InAppMessageCoordinator(c, () => (message) => {
      shown.push(message.id);
      return new Promise(() => undefined);
    });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const checking = coordinator.check();
    await settle();
    await coordinator.onEvent('checkout_done');
    now.mockReturnValue(1_000_000 + InAppMessageCoordinator.pendingEventMs + 1);
    land();
    expect(await checking).toBeUndefined();
    expect(shown).toEqual([]);
    now.mockRestore();
  });

  it("doesn't track a survey's click: the server counts the answer", async () => {
    const { client: c, fetch } = await client((r) => (r.url.includes('/v1/prompts?') ? { body: { prompts: [prompt('s', 'survey', { survey: { kind: 'nps', options: [] } })] } } : { status: 204 }));
    const coordinator = new InAppMessageCoordinator(c, () => (_m, onEvent) => {
      onEvent('shown');
      onEvent('clicked');
      return new Promise(() => undefined);
    });
    await coordinator.check();
    await settle();
    expect(fetch.requests.filter((r) => r.url.endsWith('/events')).map((r) => (r.body as Record<string, unknown>).type)).toEqual(['shown']);
  });
});

describe('on screen', () => {
  afterEach(() => {
    Agent44.reset();
    jest.restoreAllMocks();
  });

  async function show(prompts: unknown[], options: { deepLinkSchemes?: string[]; requestPushPermission?: () => Promise<boolean> } = {}) {
    const fetch = fakeFetch((r) => {
      if (r.url.includes('/v1/prompts?')) return { body: { prompts } };
      if (r.url.endsWith('/v1/messenger')) return { body: { name: 'Acme', brand_color: '#2f6bff' } };
      if (r.url.endsWith('/v1/conversations')) return { body: { conversations: [] } };
      return { status: 204 };
    });
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      await Agent44.configure({ publicKey: KEY, storage: new MemoryStorage(), device: { platform: 'ios', appVersion: '1.0.0' }, fetch, apiBaseUrl: 'https://a.test', ...options });
      await settle();
    });
    return fetch;
  }
  const events = (fetch: { requests: Recorded[] }) => fetch.requests.filter((r) => r.url.includes('/v1/prompts/') && r.url.endsWith('/events')).map((r) => (r.body as Record<string, unknown>).type);

  it('declares what its screens can show', async () => {
    const fetch = await show([], { deepLinkSchemes: ['myapp'], requestPushPermission: async () => true });
    expect(fetch.requests.find((r) => r.url.includes('/v1/prompts?'))!.url).toContain('caps=deep_link%2Copen_chat%2Cpush_prompt%2Csurvey%2Ctriggers');
    Agent44.reset();
    const plain = await show([]);
    expect(plain.requests.find((r) => r.url.includes('/v1/prompts?'))!.url).toContain('caps=open_chat%2Csurvey%2Ctriggers');
  });

  it('sends an NPS answer with its comment', async () => {
    const fetch = await show([prompt('p1', 'survey', { style: 'sheet', survey: { kind: 'nps', options: [], comment: true } })]);
    await screen.findByText('Title p1');
    fireEvent.press(screen.getByText('9'));
    fireEvent.changeText(screen.getByPlaceholderText('Tell us more (optional)'), 'Fast replies');
    await act(async () => {
      fireEvent.press(screen.getByText('Send'));
      await settle();
    });
    expect(fetch.requests.find((r) => r.url.endsWith('/v1/prompts/p1/response'))!.body).toEqual({ score: 9, comment: 'Fast replies', app_version: '1.0.0' });
    expect(events(fetch)).toEqual(['shown']);
    await waitFor(() => expect(screen.queryByText('Title p1')).toBeNull());
  });

  it('offers the review page after a high rating', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await show([prompt('p1', 'survey', { survey: { kind: 'rating', options: [], comment: false, store_threshold: 4 } })]);
    await screen.findByText('Title p1');
    fireEvent.press(screen.getByLabelText('5 of 5'));
    await act(async () => {
      fireEvent.press(screen.getByText('Send'));
      await settle();
    });
    await screen.findByText('Thanks! Would you rate us on the store too?');
    await act(async () => {
      fireEvent.press(screen.getByText('Rate the app'));
      await settle();
    });
    expect(open).toHaveBeenCalledWith('https://apps.apple.com/app/id1?action=write-review');
  });

  it('shows a triggered message when the app tracks its event', async () => {
    const fetch = await show([prompt('p1', 'announcement', { trigger: { event: 'order_placed' }, primary: { label: 'OK', action: 'dismiss' } })]);
    expect(screen.queryByText('Title p1')).toBeNull();
    await act(async () => {
      await Agent44.trackEvent('Order_Placed');
      await settle();
    });
    expect(screen.getByText('Title p1')).toBeTruthy();
    expect(events(fetch)).toEqual(['shown']);
  });

  it('opens a deep link only with one of the app\'s schemes, and asks for push through the callback', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await show([prompt('p1', 'announcement', { primary: { label: 'See the sale', action: 'deep_link', url: 'myapp://sale/42' } })], { deepLinkSchemes: ['myapp'] });
    await act(async () => {
      fireEvent.press(await screen.findByText('See the sale'));
      await settle();
    });
    expect(open).toHaveBeenCalledWith('myapp://sale/42');

    Agent44.reset();
    open.mockClear();
    await show([prompt('p2', 'announcement', { primary: { label: 'Open', action: 'deep_link', url: 'other://x' } })], { deepLinkSchemes: ['myapp'] });
    await act(async () => {
      fireEvent.press(await screen.findByText('Open'));
      await settle();
    });
    expect(open).not.toHaveBeenCalled();

    Agent44.reset();
    const ask = jest.fn(async () => true);
    await show([prompt('p3', 'announcement', { primary: { label: 'Turn on notifications', action: 'request_push' } })], { requestPushPermission: ask });
    await act(async () => {
      fireEvent.press(await screen.findByText('Turn on notifications'));
      await settle();
    });
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

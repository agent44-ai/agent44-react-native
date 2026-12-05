import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Dimensions, Keyboard, Text } from 'react-native';

import { Agent44 } from '../src/agent44';
import { MemoryStorage } from '../src/core/storage';
import { Agent44Embed } from '../src/ui/Embed';
import { Agent44Launcher } from '../src/ui/messenger/Launcher';
import { Agent44Provider } from '../src/ui/Provider';
import { KEY, conversationJson, fakeFetch, messageJson, type Recorded } from './support/fakeFetch';

const settings = { name: 'Acme', brand_color: '#2f6bff', team: { online: true, expected_reply: 'Usually replies in a few minutes', avatars: [] }, messenger: { greeting: 'Hi there 👋', intro: 'Ask us anything.' } };

function handler(r: Recorded) {
  if (r.url.endsWith('/v1/messenger')) return { body: settings };
  if (r.url.endsWith('/v1/identify')) return { status: 204 };
  if (r.url.endsWith('/v1/conversations') && r.method === 'GET') return { body: { conversations: [conversationJson('c1', { unread: true, last_message_preview: 'We refunded it' })] } };
  if (r.url.includes('/v1/prompts')) return { body: { prompts: [] } };
  if (r.url.includes('/v1/changelog')) return { body: { entries: [] } };
  if (r.url.includes('/v1/posts')) return { body: { posts: [] } };
  if (r.url.endsWith('/v1/conversations') && r.method === 'POST')
    return { body: { conversation: conversationJson('c2'), messages: [messageJson('m1', 'user', 'Help!', '2026-11-25T10:00:00Z', { client_id: (r.body as Record<string, string>).client_id })] } };
  if (r.url.includes('/v1/conversations/c2')) return { body: { conversation: conversationJson('c2'), messages: [] } };
  return { status: 204 };
}

async function configure(fetch = fakeFetch(handler)) {
  await act(async () => {
    await Agent44.configure({ publicKey: KEY, storage: new MemoryStorage(), device: { platform: 'ios', appVersion: '1.0.0' }, fetch, apiBaseUrl: 'https://a.test' });
    // Launch work (ping, settings, unread count) settles inside act.
    for (let i = 0; i < 10; i++) await new Promise<void>((r) => setImmediate(r));
  });
  return fetch;
}

afterEach(() => {
  Agent44.reset();
});

describe('<Agent44Provider>', () => {
  it('renders the app, and nothing else until a screen opens', async () => {
    await configure();
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    expect(screen.getByText('My app')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Compose your message…')).toBeNull();
  });

  it('opens a new conversation and sends the message', async () => {
    const fetch = await configure();
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showNewConversation({ message: 'Help!' });
    });
    const box = await screen.findByPlaceholderText('Compose your message…');
    expect(box.props.value).toBe('Help!');
    await waitFor(() => expect(screen.getByText('Acme')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });
    await waitFor(() => expect(fetch.requests.some((r) => r.method === 'POST' && r.url === 'https://a.test/v1/conversations')).toBe(true));
    expect(screen.getByText('Help!')).toBeTruthy();
  });

  it('a new chat shows the workflow starter with quick replies, and a tap opens the conversation', async () => {
    const starter = {
      workflow: 'welcome',
      version: 3,
      sender: { name: 'Acme', kind: 'workflow' },
      messages: [
        { type: 'text', text: 'Hi! How can we help today?' },
        {
          type: 'picker',
          id: 'topic',
          text: 'Pick what fits best.',
          style: 'quick_replies',
          choices: [
            { value: 'question', label: 'I have a question' },
            { value: 'person', label: 'Talk to a person' },
          ],
        },
      ],
    };
    const fetch = await configure(fakeFetch((r) => (r.url.endsWith('/v1/messenger') ? { body: { ...settings, starter } } : handler(r))));
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showNewConversation();
    });
    expect(await screen.findByText('Hi! How can we help today?')).toBeTruthy();
    expect(screen.getByText('Pick what fits best.')).toBeTruthy();
    expect(screen.queryByText('AI')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Talk to a person'));
    });
    await waitFor(() => expect(fetch.requests.some((r) => r.method === 'POST' && r.url === 'https://a.test/v1/conversations')).toBe(true));
    const post = fetch.requests.find((r) => r.method === 'POST' && r.url === 'https://a.test/v1/conversations')!;
    expect(post.body).toMatchObject({ body: 'Talk to a person', starter: { workflow: 'welcome', version: 3, choice: 'person' } });
  });

  it('with no key, the app starts and the chat says what is wrong and how to get a key', async () => {
    await act(async () => {
      await Agent44.configure({ publicKey: ' ', storage: new MemoryStorage() });
    });
    expect(Agent44.isConfigured).toBe(false);
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.openChat();
    });
    expect(await screen.findByText("agent44 isn't set up")).toBeTruthy();
    expect(screen.getByText(/No public SDK key/)).toBeTruthy();
    expect(screen.getByText(/Settings › Apps/)).toBeTruthy();
  });

  it('opens the messenger home with the greeting and the latest conversation', async () => {
    await configure();
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showMessenger();
    });
    expect(await screen.findByText(/Hi there!/)).toBeTruthy();
    expect(screen.getByText('We refunded it')).toBeTruthy();
    expect(screen.getByText('Send us a message')).toBeTruthy();
  });

  it('the Updates tab shows only a spinner, without its title bar, until the first page arrives', async () => {
    const entry = { id: 'e1', title: 'Dark mode', published_at: '2026-11-20T10:00:00Z', labels: [] };
    let release: () => void = () => {};
    let changelogCalls = 0;
    await configure(
      fakeFetch((r) => {
        if (r.method !== 'GET' || !/\/v1\/changelog(\?|$)/.test(r.url)) return handler(r);
        changelogCalls += 1;
        const answer = { body: { entries: [entry], next_before: null } };
        // The home's newest update answers at once; the tab's own list waits.
        return changelogCalls === 1 ? answer : new Promise((resolve) => (release = () => resolve(answer)));
      }),
    );
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showMessenger();
    });
    await screen.findByText(/Hi there!/);
    fireEvent.press(screen.getByLabelText('Updates'));
    await waitFor(() => expect(changelogCalls).toBe(2));
    expect(screen.queryByText('Latest updates')).toBeNull();
    await act(async () => release());
    expect(await screen.findByText('Latest updates')).toBeTruthy();
    expect(screen.queryByText('Load more')).toBeNull();
  });
});

describe('<Agent44Launcher>', () => {
  it('shows the unread count and hides while the SDK is off', async () => {
    const { rerender } = render(<Agent44Launcher />);
    expect(screen.queryByRole('button')).toBeNull();
    await configure();
    await act(async () => {
      await Agent44.refreshUnreadCount();
    });
    rerender(<Agent44Launcher />);
    expect(screen.getByLabelText('Chat with us, 1 unread')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
  });
});

describe('<Agent44Embed>', () => {
  it('draws nothing while the SDK is off', () => {
    render(<Agent44Embed route={{ name: 'conversations' }} />);
    expect(screen.toJSON()).toBeNull();
  });

  it("shows a screen in the app's layout, with no close button", async () => {
    await configure();
    render(
      <Agent44Provider>
        <Agent44Embed route={{ name: 'conversations' }} />
      </Agent44Provider>,
    );
    expect(await screen.findByText('We refunded it')).toBeTruthy();
    expect(screen.queryByLabelText('Close')).toBeNull();
    expect(screen.queryByLabelText('Back')).toBeNull();
  });
});

describe('messenger layout', () => {
  afterEach(() => jest.restoreAllMocks());

  async function openMessenger() {
    await configure();
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showMessenger();
    });
    await screen.findByText(/Hi there!/);
  }

  it('on a tablet, has the workspace name over two columns and the tabs on a rail', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1024, height: 768, scale: 2, fontScale: 1 });
    await openMessenger();
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Messages/ })).toBeTruthy();
  });

  it('on a phone, has the logo and the name on top and the tabs in a bar', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    await openMessenger();
    // The name beside the logo, as in Flutter and on the web.
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Messages/ })).toBeTruthy();
    expect(screen.getByText('We refunded it')).toBeTruthy();
  });
});

describe('help search', () => {
  it('searches the same words again on "Try again"', async () => {
    let online = false;
    const fetch = fakeFetch((r) => {
      if (r.url.includes('/v1/help/search')) return online ? { body: { results: [{ id: 'a1', title: 'Refunds', url: 'https://a.test/refunds' }] } } : { status: 403, body: { error: 'no' } };
      return handler(r);
    });
    await configure(fetch);
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showHelpSearch({ query: 'refund' });
    });
    const retry = await screen.findByText('Try again');
    const searches = () => fetch.requests.filter((c) => c.url.includes('/v1/help/search')).length;
    const before = searches();
    online = true;
    fireEvent.press(retry);
    await waitFor(() => expect(searches()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByText('Try again')).toBeNull());
  });
});

describe('the keyboard', () => {
  it('closes when an SDK screen opens over a text field', async () => {
    await configure();
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    render(
      <Agent44Provider>
        <Text>My app</Text>
      </Agent44Provider>,
    );
    await act(async () => {
      void Agent44.showConversations();
    });
    expect(dismiss).toHaveBeenCalled();
    dismiss.mockRestore();
  });
});

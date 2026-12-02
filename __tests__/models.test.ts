import fixture from './fixtures/every_node.json';
import { ConversationsApi } from '../src/api/conversations';
import { compareVersions, deviceAttributes } from '../src/core/device';
import { contentSummary, messageContentToJson, parseMessageContent } from '../src/models/content';
import { parseConversation, parseMessage, parseThread } from '../src/models/conversation';
import { docPlainText, parseDoc, resolveMedia } from '../src/models/doc';
import { parseInAppMessage } from '../src/models/engagement';
import { parseArticle, parseAskEvent, publicArticleId } from '../src/models/help';
import { introMentionsReplyTime, parseMessengerSettings } from '../src/models/messenger';
import { sdkVersion } from '../src/version';

describe('models', () => {
  it('reads a conversation and its typing indicator, forgiving bad fields', () => {
    const c = parseConversation({ id: 'c1', status: 'closed', unread: 'yes', rating: 4.0, typing: { author: 'agent', name: ' Ana ' } })!;
    expect(c).toMatchObject({ id: 'c1', status: 'closed', channel: 'sdk', unread: false, rating: 4, typing: { author: 'agent', name: 'Ana' } });
    expect(parseConversation({ status: 'open' })).toBeUndefined();
    expect(parseConversation({ id: 'c', typing: { author: 'robot', name: 'Bob' } })!.typing).toEqual({ author: 'teammate', name: 'Bob' });
  });

  it('keeps created_at exactly as sent and lowercases client ids', () => {
    const m = parseMessage({ id: 'm', author: 'user', created_at: '2026-11-20T10:00:00.123456Z', client_id: 'ABC', body: 'hi' })!;
    expect(m.createdAtRaw).toBe('2026-11-20T10:00:00.123456Z');
    expect(m.clientId).toBe('abc');
    expect(parseMessage({ id: 'm', author: 'bot', created_at: 'x' })).toBeUndefined();
  });

  it('reads threads with has_more and poll hints', () => {
    const t = parseThread({ conversation: { id: 'c' }, messages: [{ id: 'm', author: 'agent', created_at: 'x' }, 'junk'], has_more: true }, 5000)!;
    expect(t.messages).toHaveLength(1);
    expect(t.hasMore).toBe(true);
    expect(t.pollAfterMs).toBe(5000);
    expect(ConversationsApi.pollAfterHeader(' 12 ')).toBe(12_000);
    expect(ConversationsApi.pollAfterHeader('0')).toBeUndefined();
    expect(ConversationsApi.pollAfterHeader('3601')).toBeUndefined();
    expect(ConversationsApi.pollAfterHeader('1.5')).toBeUndefined();
  });

  it('reads rich content, skips unknown types, and writes it back', () => {
    const picker = parseMessageContent({ type: 'picker', id: 'topic', text: 'About?', choices: [{ value: 'b', label: 'Billing', icon: '💳' }, { label: 'no value' }] })!;
    expect(picker).toEqual({ type: 'picker', id: 'topic', text: 'About?', required: false, choices: [{ value: 'b', label: 'Billing', selected: false, icon: '💳' }] });
    expect(messageContentToJson(picker)).toEqual({ type: 'picker', id: 'topic', text: 'About?', required: false, choices: [{ value: 'b', label: 'Billing', selected: false, icon: '💳' }] });
    expect(parseMessageContent({ type: 'hologram' })).toBeUndefined();
    expect(parseMessageContent({ type: 'carousel', targets: [] })).toBeUndefined();
    const file = parseMessageContent({ type: 'file', url: 'https://x/y.pdf', mime_type: 'application/pdf' })!;
    expect(contentSummary(file)).toBe('file');
  });

  it('reads messenger settings with defaults', () => {
    const s = parseMessengerSettings({
      name: 'Acme',
      team: { online: true, reply_time: 'weeks', expected_reply: 'Usually replies in a few hours', avatars: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] },
      messenger: { position: 'left', intro: 'We usually reply within a few hours.' },
      ai_agent: { name: 'Ana' },
      idempotent_sends: true,
      help_center: { name: 'Help' },
    });
    expect(s).toMatchObject({ name: 'Acme', replyTime: 'hours', position: 'left', aiAgentName: 'Ana', idempotentSends: true, showHelp: true, showUpdates: true });
    expect(parseMessengerSettings({ name: 'x', messenger: { show_updates: false } }).showUpdates).toBe(false);
    expect(s.team).toHaveLength(3);
    expect(s.helpCenter?.searchPlaceholder).toBe('Search for help');
    expect(introMentionsReplyTime(s)).toBe(true);
    expect(introMentionsReplyTime({ ...s, intro: 'Ask us anything.' })).toBe(false);
  });

  it('reads in-app messages and skips kinds it does not know', () => {
    const media = {};
    const m = parseInAppMessage({ id: 'p', kind: 'force_update', primary: { action: 'open_store' }, frequency: 'every_launch', store_url: 'https://apps.apple.com/app/id1' }, media)!;
    expect(m).toMatchObject({ kind: 'forceUpdate', style: 'modal', dismissible: false, frequency: 'everyLaunch', primary: { label: 'OK', action: 'openStore' } });
    expect(parseInAppMessage({ id: 'p', kind: 'survey' }, media)).toBeUndefined();
    const w = parseInAppMessage({ id: 'w', kind: 'whats_new', style: 'sheet', secondary: {}, entry: { id: 'e', title: 'T', doc: { content: [] } } }, media)!;
    expect(w).toMatchObject({ style: 'sheet', dismissible: true, secondary: { label: 'Not now' }, entry: { id: 'e', title: 'T', labels: [] } });
  });

  it('reads every node of the content contract', () => {
    const doc = parseDoc(fixture);
    expect(doc.content.length).toBeGreaterThan(5);
    const types = new Set<string>();
    const walk = (nodes: typeof doc.content) =>
      nodes.forEach((n) => {
        types.add(n.type);
        walk(n.content);
      });
    walk(doc.content);
    for (const t of ['heading', 'paragraph', 'orderedList', 'bulletList', 'blockquote', 'codeBlock']) expect(types.has(t)).toBe(true);
    expect(docPlainText(doc)).toContain('Getting started');
  });

  it('resolves media paths and sizes them', () => {
    const media = { base: 'https://acme.agent44.ai/help-center/media/', prefix: '/media/help/c1/' };
    expect(resolveMedia(media, '/media/help/c1/abc', 300, 2)).toBe('https://acme.agent44.ai/help-center/media/abc?w=1024');
    expect(resolveMedia(media, '/elsewhere/abc')).toBeUndefined();
    expect(resolveMedia(media, 'https://cdn.test/x.png', 100)).toBe('https://cdn.test/x.png');
  });

  it('reads help articles and Ask AI lines', () => {
    expect(publicArticleId('https://a.agent44.ai/help-center/articles/abc123def4-refunds?x=1')).toBe('abc123def4');
    expect(publicArticleId('https://a.agent44.ai/help-center/articles/short')).toBeUndefined();
    expect(parseArticle({ id: 'abc123def4', author: { name: 'Ana' } })).toMatchObject({ author: 'Ana', headings: [], doc: { content: [] } });
    expect(parseAskEvent({ status: 'thinking' })).toBeUndefined();
    expect(parseAskEvent({ error: 'limit' })).toEqual({ type: 'failed', limited: true, message: 'AI answers are unavailable right now', reason: 'rejected' });
  });

  it('compares versions like the server', () => {
    expect(compareVersions('4.2', '4.2.0')).toBe(0);
    expect(compareVersions('4.10.0', '4.9.9')).toBe(1);
    expect(compareVersions('1.0.0-beta', '1.0.1')).toBe(-1);
  });

  it('sends the device attributes the dashboard labels', () => {
    expect(deviceAttributes({ platform: 'android', appVersion: '1.2.3', build: '45', osVersion: '14', osApiLevel: 34, deviceModel: 'Google Pixel 8', locale: 'en-GB', bundleId: 'com.acme' })).toEqual({
      platform: 'android',
      app_version: '1.2.3',
      build: '45',
      os_version: '14',
      device_model: 'Google Pixel 8',
      locale: 'en-GB',
      sdk: 'react-native',
      sdk_version: sdkVersion,
    });
  });

  it('knows which files can be attached', () => {
    expect(ConversationsApi.contentTypeFor('IMG.JPEG')).toBe('image/jpeg');
    expect(ConversationsApi.contentTypeFor('crash.log')).toBe('text/plain');
    expect(ConversationsApi.contentTypeFor('movie.mov')).toBeUndefined();
  });
});

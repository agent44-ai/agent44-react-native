import { Agent44Error } from '../src/core/errors';
import { Agent44Http, type XhrLike } from '../src/core/http';
import { NdjsonParser } from '../src/core/ndjson';
import { HelpApi } from '../src/api/help';
import { IdentityStore } from '../src/core/identity';
import { MemoryStorage } from '../src/core/storage';
import { KEY } from './support/fakeFetch';

describe('NdjsonParser', () => {
  it('yields each complete line once, from chunks or the growing text', () => {
    const p = new NdjsonParser();
    expect(p.pushText('{"a":1}\n{"b"')).toEqual([{ a: 1 }]);
    expect(p.pushText('{"a":1}\n{"b":2}\r\n')).toEqual([{ b: 2 }]);
    expect(p.pushText('{"a":1}\n{"b":2}\r\nnot json\n[1,2]\n\n{"c":3}')).toEqual([]);
    expect(p.end()).toEqual([{ c: 3 }]);
  });
});

/** An XMLHttpRequest that the test drives by hand. */
class FakeXhr implements XhrLike {
  status = 0;
  responseText = '';
  readyState = 0;
  headers: Record<string, string> = {};
  sent?: string;
  url?: string;
  aborted = false;
  onprogress: ((e: unknown) => void) | null = null;
  onreadystatechange: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  ontimeout: ((e: unknown) => void) | null = null;
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body?: string | null) {
    this.sent = body ?? undefined;
  }
  abort() {
    this.aborted = true;
  }
  chunk(text: string, status = 200) {
    this.status = status;
    this.responseText += text;
    this.readyState = 3;
    this.onprogress?.({});
  }
  finish(status = 200) {
    this.status = status;
    this.readyState = 4;
    this.onreadystatechange?.();
  }
}

const tick = () => new Promise<void>((r) => setImmediate(r));

async function setup(idleMs = 30_000) {
  const xhr = new FakeXhr();
  const identity = new IdentityStore(new MemoryStorage());
  await identity.load();
  const http = new Agent44Http({
    baseUrl: 'https://api.example.test',
    publicKey: KEY,
    identityHeaders: () => identity.headers(),
    createXhr: () => xhr,
    streamIdleTimeoutMs: idleMs,
  });
  const help = new HelpApi(http, () => ({ platform: 'ios', appVersion: '4.2.0' }), identity);
  return { xhr, help, identity };
}

async function collect<T>(iterator: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const e of iterator) out.push(e);
  return out;
}

describe('Ask AI over NDJSON', () => {
  it('streams sources, deltas and done as they arrive, skipping the heartbeat', async () => {
    const { xhr, help, identity } = await setup();
    const events = collect(help.ask('  How do I get a refund?  '));
    await tick();
    expect(xhr.url).toBe('https://api.example.test/v1/help/ask?platform=ios&app_version=4.2.0');
    expect(xhr.headers.Accept).toBe('application/x-ndjson');
    expect(JSON.parse(xhr.sent!)).toEqual({ question: 'How do I get a refund?', device_id: identity.anonymousId });
    xhr.chunk('{"status":"thinking"}\n{"sources":[{"n":1,"title":"Refunds","href":"https://acme.agent44.ai/help-center/articles/abc123def4-refunds"}]}\n');
    xhr.chunk('{"delta":"Open "}\n{"delta":"Settings [1]."}\n{"done":true,"answered":true,"answerId":"x"}\n');
    xhr.finish();
    expect(await events).toEqual([
      { type: 'sources', sources: [{ n: 1, title: 'Refunds', href: 'https://acme.agent44.ai/help-center/articles/abc123def4-refunds', articleId: 'abc123def4' }] },
      { type: 'delta', text: 'Open ' },
      { type: 'delta', text: 'Settings [1].' },
      { type: 'done', answered: true, answerId: 'x' },
    ]);
  });

  it('ends with an interrupted failure when the stream closes without done', async () => {
    const { xhr, help } = await setup();
    const events = collect(help.ask('Where is my order?'));
    await tick();
    xhr.chunk('{"delta":"Your"}\n');
    xhr.finish();
    const all = await events;
    expect(all[all.length - 1]).toEqual({ type: 'failed', limited: false, message: 'The answer was cut off', reason: 'interrupted' });
  });

  it("reports the server's refusal and rate limits", async () => {
    const { xhr, help } = await setup();
    const events = collect(help.ask('Where is my order?'));
    await tick();
    xhr.responseText = '{"error":"Too many questions"}';
    xhr.finish(429);
    expect(await events).toEqual([{ type: 'failed', limited: true, message: 'Too many questions', reason: 'rejected' }]);
  });

  it('fails as a network error when nothing arrives for the idle timeout', async () => {
    const { xhr, help } = await setup(20);
    const events = collect(help.ask('Where is my order?'));
    await tick();
    xhr.chunk('{"delta":"Your"}\n');
    const all = await events;
    expect(xhr.aborted).toBe(true);
    expect(all[all.length - 1]).toMatchObject({ type: 'failed', reason: 'network' });
  });

  it('refuses a question under 3 characters without asking', async () => {
    const { xhr, help } = await setup();
    expect(await collect(help.ask(' hi '))).toEqual([{ type: 'failed', limited: false, message: 'Ask a question of at least 3 characters', reason: 'rejected' }]);
    expect(xhr.sent).toBeUndefined();
  });

  it('throws Agent44Error from postNdjson for a dropped connection', async () => {
    const { xhr } = await setup();
    const http = new Agent44Http({ baseUrl: 'https://a.test', publicKey: KEY, identityHeaders: () => ({}), createXhr: () => xhr });
    const run = collect(http.postNdjson('/x', { body: {} }));
    await tick();
    xhr.onerror?.({});
    await expect(run).rejects.toBeInstanceOf(Agent44Error);
  });
});

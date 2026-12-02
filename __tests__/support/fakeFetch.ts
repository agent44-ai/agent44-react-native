import type { FetchLike } from '../../src/core/http';

export interface FakeResponse {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Throw instead of answering (a network error). */
  fail?: boolean;
}

export interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
}

type Handler = (request: Recorded) => FakeResponse | Promise<FakeResponse>;

/** A fetch that answers from `handler` and records every request. */
export function fakeFetch(handler: Handler): FetchLike & { requests: Recorded[] } {
  const requests: Recorded[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    const headers = { ...((init?.headers as Record<string, string>) ?? {}) };
    const raw = init?.body;
    let body: unknown = raw;
    if (typeof raw === 'string') {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    const request: Recorded = { url, method: init?.method ?? 'GET', headers, body };
    requests.push(request);
    const answer = await handler(request);
    if (answer.fail) throw new TypeError('Network request failed');
    const text = answer.body === undefined ? '' : typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    const lower: Record<string, string> = {};
    for (const [k, v] of Object.entries(answer.headers ?? {})) lower[k.toLowerCase()] = v;
    return {
      status: answer.status ?? 200,
      headers: {
        get: (name: string) => lower[name.toLowerCase()] ?? null,
        forEach: (cb: (value: string, key: string) => void) => Object.entries(lower).forEach(([k, v]) => cb(v, k)),
      },
      text: async () => text,
    } as unknown as Response;
  }) as FetchLike & { requests: Recorded[] };
  fn.requests = requests;
  return fn;
}

export const KEY = 'a44_pub_test_0123456789abcdef';

export const conversationJson = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  status: 'open',
  channel: 'sdk',
  created_at: '2026-11-20T10:00:00.000000Z',
  last_message_at: '2026-11-20T10:05:00.000000Z',
  unread: false,
  rating_requested: false,
  ...extra,
});

export const messageJson = (id: string, author: string, body: string, created = '2026-11-20T10:00:00.123456Z', extra: Record<string, unknown> = {}) => ({
  id,
  author,
  body,
  created_at: created,
  ...extra,
});

export const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

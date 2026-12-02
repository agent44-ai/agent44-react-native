import { sdkVersion } from '../version';
import { Agent44ArgumentError, Agent44Error } from './errors';
import type { Json } from './json';
import { NdjsonParser } from './ndjson';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The parts of XMLHttpRequest the streamed Ask AI answer needs (injectable for tests). */
export interface XhrLike {
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  send(body?: string | null): void;
  abort(): void;
  readonly status: number;
  readonly responseText: string;
  readonly readyState: number;
  getResponseHeader?(name: string): string | null;
  onprogress: ((event: unknown) => void) | null;
  onreadystatechange: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
  ontimeout?: ((event: unknown) => void) | null;
}

/** A file to upload: a React Native file object (`uri`), as image and document pickers return. */
export interface UploadFile {
  uri: string;
  name: string;
  type: string;
}

export interface HttpOptions {
  baseUrl: string;
  publicKey: string;
  identityHeaders: () => Record<string, string>;
  /** The device's OS, sent as `X-A44-Platform` (an RN app's key covers both); left out when unset. */
  platform?: 'ios' | 'android';
  fetch?: FetchLike;
  createXhr?: () => XhrLike;
  maxRetries?: number;
  /** Bounds each request until its response; default 30 s. */
  timeoutMs?: number;
  /** A streamed body fails when no bytes arrive for this long; default 30 s. */
  streamIdleTimeoutMs?: number;
  backoff?: (attempt: number) => number;
  sleep?: (ms: number) => Promise<void>;
}

interface Cached {
  etag: string;
  body: Json;
}

export type Query = Record<string, string | null | undefined>;

const defaultBackoff = (attempt: number) => 400 * (1 << attempt);
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The one place the SDK talks HTTP to `api.agent44.ai`. Mirrors agent44-flutter's `Agent44Http`:
 *
 * - `Authorization: Bearer <public key>` and the identity headers on every request.
 * - GETs remember each URL's `ETag` and send `If-None-Match`; a 304 returns the
 *   remembered body, so polling an unchanged conversation costs almost nothing.
 * - Errors become `Agent44Error` with the server's `{"error"}` message. A response that
 *   isn't the JSON expected is `Agent44Error('Unexpected response')` with its status.
 * - A body that can't be encoded as JSON is an `Agent44ArgumentError`, and nothing is sent.
 * - GETs retry network errors, 429 and 5xx with backoff; writes never retry.
 * - A 401 `identity_token_expired` for a request sent as the stored identity asks
 *   `onTokenExpired` for a fresh token and sends the request again, once, with the new
 *   identity headers (and the same body, so a message keeps its `client_id`).
 */
export class Agent44Http {
  readonly publicKey: string;
  private readonly base: string;
  private readonly identityHeaders: () => Record<string, string>;
  private readonly platform?: 'ios' | 'android';
  private readonly fetchImpl: FetchLike;
  private readonly createXhr?: () => XhrLike;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly streamIdleTimeoutMs: number;
  private readonly backoff: (attempt: number) => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly etags = new Map<string, Cached>();
  private static readonly maxCached = 100;

  /**
   * Asked when agent44 answers 401 `identity_token_expired`: true once the identity holds
   * a fresh sign-in token, so the request can go again. The client shares one refresh
   * between requests refused at the same time.
   */
  onTokenExpired?: () => Promise<boolean>;

  constructor(options: HttpOptions) {
    this.base = options.baseUrl.replace(/\/+$/, '');
    this.publicKey = options.publicKey;
    this.identityHeaders = options.identityHeaders;
    this.platform = options.platform;
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.createXhr = options.createXhr;
    this.maxRetries = options.maxRetries ?? 2;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.streamIdleTimeoutMs = options.streamIdleTimeoutMs ?? 30_000;
    this.backoff = options.backoff ?? defaultBackoff;
    this.sleep = options.sleep ?? defaultSleep;
  }

  url(path: string, query?: Query): string {
    const params: string[] = [];
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== '') {
          params.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
        }
      }
    }
    return `${this.base}${path}${params.length ? `?${params.join('&')}` : ''}`;
  }

  /**
   * The headers for a request: `identity` replaces the current identity headers.
   *
   * Every request names the SDK, its version and the device's OS (`X-A44-SDK`,
   * `X-A44-SDK-Version`, `X-A44-Platform`, the same three in every agent44 SDK), which the
   * server keeps for the app's "SDK versions in use" and the contact's `sdk` attributes.
   */
  headers(options: { json?: boolean; identity?: Record<string, string> } = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.publicKey}`,
      Accept: 'application/json',
      'User-Agent': `agent44-react-native/${sdkVersion}`,
      'X-A44-SDK': 'react-native',
      'X-A44-SDK-Version': sdkVersion,
      ...(this.platform ? { 'X-A44-Platform': this.platform } : {}),
      ...(options.json ? { 'Content-Type': 'application/json' } : {}),
      ...(options.identity ?? this.identityHeaders()),
    };
  }

  /** GET a JSON object. With `cache`, a 304 returns the last body for this URL. */
  async getJson(path: string, options: { query?: Query; cache?: boolean } = {}): Promise<Json> {
    return (await this.getJsonWithHeaders(path, options)).body;
  }

  /** `getJson`, with the response's headers (lowercase names). */
  async getJsonWithHeaders(
    path: string,
    options: { query?: Query; cache?: boolean } = {},
  ): Promise<{ body: Json; headers: Record<string, string> }> {
    const cache = options.cache ?? true;
    const url = this.url(path, options.query);
    const remembered = cache ? this.etags.get(url) : undefined;
    const response = await this.refreshingToken(() =>
      this.withRetries(() => {
        const h = this.headers();
        if (remembered) h['If-None-Match'] = remembered.etag;
        return this.request(url, { method: 'GET', headers: h });
      }),
    );
    const headers = headerMap(response.headers);
    if (response.status === 304 && remembered) return { body: remembered.body, headers };
    const body = Agent44Http.decode(response.status, await readText(response));
    const etag = headers['etag'];
    if (cache && etag) {
      if (this.etags.size >= Agent44Http.maxCached) {
        const first = this.etags.keys().next().value;
        if (first !== undefined) this.etags.delete(first);
      }
      this.etags.set(url, { etag, body });
    }
    return { body, headers };
  }

  /** POST JSON. Resolves to the decoded body, or undefined for 204. Never retried. */
  async postJson(
    path: string,
    options: { body?: unknown; query?: Query; identity?: Record<string, string> } = {},
  ): Promise<Json | undefined> {
    const encoded = options.body === undefined ? undefined : Agent44Http.encode(options.body);
    const response = await this.refreshingToken(
      () =>
        this.send(() =>
          this.request(this.url(path, options.query), {
            method: 'POST',
            headers: this.headers({ json: true, identity: options.identity }),
            body: encoded,
          }),
        ),
      // A sign-in not kept yet carries its own token: nothing stored to refresh.
      options.identity === undefined,
    );
    const text = await readText(response);
    if (response.status === 204 || text.length === 0) {
      Agent44Http.check(response.status, text);
      return undefined;
    }
    return Agent44Http.decode(response.status, text);
  }

  /** DELETE, with `body` as JSON when given (a push token goes in the body, not the path). Never retried. */
  async delete(path: string, options: { body?: unknown } = {}): Promise<void> {
    const encoded = options.body === undefined ? undefined : Agent44Http.encode(options.body);
    const response = await this.refreshingToken(() =>
      this.send(() =>
        this.request(this.url(path), {
          method: 'DELETE',
          headers: this.headers({ json: encoded !== undefined }),
          body: encoded,
        }),
      ),
    );
    Agent44Http.check(response.status, await readText(response));
  }

  /** multipart/form-data upload with one file field (a React Native file object). */
  async upload(path: string, options: { field: string; file: UploadFile }): Promise<Json> {
    const form = new FormData();
    // React Native's FormData takes { uri, name, type } for a file on the device.
    form.append(options.field, { uri: options.file.uri, name: options.file.name, type: options.file.type } as unknown as Blob);
    const response = await this.refreshingToken(() =>
      this.send(() =>
        // No Content-Type: the platform sets it, with the boundary.
        this.request(this.url(path), { method: 'POST', headers: this.headers(), body: form as unknown as RequestInit['body'] }),
      ),
    );
    return Agent44Http.decode(response.status, await readText(response));
  }

  /**
   * POST JSON and read the answer as newline-delimited JSON, one object per line, as it
   * arrives. React Native's `fetch` has no streaming body, so this reads
   * XMLHttpRequest's growing `responseText` on each progress event.
   *
   * Every error is an `Agent44Error`: a network error when the request fails, the
   * connection drops mid-body, or the server stops sending for `streamIdleTimeoutMs`.
   */
  async *postNdjson(path: string, options: { body?: unknown; query?: Query } = {}): AsyncGenerator<Json> {
    const encoded = Agent44Http.encode(options.body ?? {});
    let started = false;
    try {
      for await (const line of this.streamOnce(path, encoded, options.query)) {
        started = true;
        yield line;
      }
      return;
    } catch (e) {
      // Refused before a line came: a fresh sign-in token may let it through, once.
      if (started || !(e instanceof Agent44Error && e.isTokenExpired) || !(await this.freshToken())) throw e;
    }
    yield* this.streamOnce(path, encoded, options.query);
  }

  private async *streamOnce(path: string, encoded: string, query?: Query): AsyncGenerator<Json> {
    const xhr = this.createXhr ? this.createXhr() : (new XMLHttpRequest() as unknown as XhrLike);
    const parser = new NdjsonParser();
    const queue: Json[] = [];
    let done = false;
    let failure: unknown;
    let wake: (() => void) | undefined;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const notify = () => {
      const w = wake;
      wake = undefined;
      w?.();
    };
    const finish = (error?: unknown) => {
      if (done) return;
      done = true;
      failure = error;
      if (idle) clearTimeout(idle);
      notify();
    };
    const armIdle = () => {
      if (idle) clearTimeout(idle);
      idle = setTimeout(() => {
        xhr.abort();
        finish(new Agent44Error("Couldn't reach agent44", { cause: new Error('No data from agent44') }));
      }, this.streamIdleTimeoutMs);
    };
    const read = () => {
      if (xhr.status >= 400) return; // read whole at the end, as an error
      const lines = parser.pushText(xhr.responseText ?? '');
      if (lines.length) {
        queue.push(...lines);
        notify();
      }
    };
    xhr.onprogress = () => {
      armIdle();
      read();
    };
    xhr.onreadystatechange = () => {
      if (xhr.readyState === 3) {
        armIdle();
        read();
      } else if (xhr.readyState === 4) {
        if (xhr.status === 0) {
          finish(new Agent44Error("Couldn't reach agent44"));
          return;
        }
        if (xhr.status >= 400) {
          try {
            Agent44Http.check(xhr.status, xhr.responseText ?? '');
          } catch (e) {
            finish(e);
            return;
          }
        }
        read();
        queue.push(...parser.end());
        finish();
      }
    };
    xhr.onerror = (event) => finish(new Agent44Error("Couldn't reach agent44", { cause: event }));
    xhr.ontimeout = (event) => finish(new Agent44Error("Couldn't reach agent44", { cause: event }));
    try {
      xhr.open('POST', this.url(path, query));
      const headers = { ...this.headers({ json: true }), Accept: 'application/x-ndjson' };
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
      armIdle();
      xhr.send(encoded);
    } catch (e) {
      finish(new Agent44Error("Couldn't reach agent44", { cause: e }));
    }
    try {
      for (;;) {
        while (queue.length) yield queue.shift()!;
        if (done) {
          while (queue.length) yield queue.shift()!;
          if (failure) throw failure;
          return;
        }
        await new Promise<void>((resolve) => (wake = resolve));
      }
    } finally {
      if (idle) clearTimeout(idle);
      if (!done) {
        done = true;
        xhr.abort();
      }
    }
  }

  /** GET JSON from a public URL outside agent44 (Apple's app lookup): none of the SDK's headers, no cache, no retries. */
  async getPublicJson(url: string, timeoutMs = 10_000): Promise<unknown> {
    let response: Response;
    try {
      response = await this.request(url, { method: 'GET', headers: { Accept: 'application/json' } }, timeoutMs);
    } catch (e) {
      const host = /^[a-z]+:\/\/([^/?#]+)/i.exec(url)?.[1] ?? url;
      throw new Agent44Error(`Couldn't reach ${host}`, { cause: e });
    }
    const text = await readText(response);
    if (response.status >= 400) throw new Agent44Error(`Request failed (${response.status})`, { statusCode: response.status });
    try {
      return JSON.parse(text);
    } catch {
      throw new Agent44Error('Unexpected response', { statusCode: response.status });
    }
  }

  // ---------------------------------------------------------------------------------

  private async request(url: string, init: RequestInit, timeoutMs = this.timeoutMs): Promise<Response> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller?.abort();
        reject(new Error(`Timed out after ${timeoutMs} ms`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([this.fetchImpl(url, { ...init, signal: controller?.signal }), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Runs `run`, and once more after `onTokenExpired` found a fresh token when the answer is
   * 401 `identity_token_expired`. `run` must build its headers on each call.
   */
  private async refreshingToken(run: () => Promise<Response>, refresh = true): Promise<Response> {
    const response = await run();
    if (!refresh || response.status !== 401 || !this.onTokenExpired) return response;
    // Read once here, then handed on as it was: a body can only be read once.
    const text = await readText(response);
    const read = { status: response.status, headers: response.headers, text: async () => text } as unknown as Response;
    if (Agent44Http.errorCode(text) !== 'identity_token_expired') return read;
    return (await this.freshToken()) ? run() : read;
  }

  private async freshToken(): Promise<boolean> {
    const ask = this.onTokenExpired;
    if (!ask) return false;
    try {
      return await ask();
    } catch {
      return false;
    }
  }

  private static errorCode(text: string): string | undefined {
    try {
      const decoded: unknown = JSON.parse(text);
      const code = decoded && typeof decoded === 'object' ? (decoded as Json).code : undefined;
      return typeof code === 'string' ? code : undefined;
    } catch {
      return undefined;
    }
  }

  private async withRetries(run: () => Promise<Response>): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await run();
      } catch (e) {
        if (e instanceof Agent44Error) throw e;
        if (attempt >= this.maxRetries) throw new Agent44Error("Couldn't reach agent44", { cause: e });
        await this.sleep(this.backoff(attempt));
        continue;
      }
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= this.maxRetries) return response;
      await this.sleep(Agent44Http.retryAfter(response) ?? this.backoff(attempt));
    }
  }

  private async send(run: () => Promise<Response>): Promise<Response> {
    try {
      return await run();
    } catch (e) {
      throw new Agent44Error("Couldn't reach agent44", { cause: e });
    }
  }

  private static retryAfter(response: Response): number | undefined {
    const raw = response.headers?.get?.('retry-after');
    if (!raw || !/^\s*\d+\s*$/.test(raw)) return undefined;
    const seconds = Math.min(30, Math.max(1, parseInt(raw, 10)));
    return seconds * 1000;
  }

  /** Throws for a status of 400 or more, with the server's `{"error"}` sentence when there is one. */
  static check(status: number, text: string): void {
    if (status < 400) return;
    let message = `Request failed (${status})`;
    let code: string | undefined;
    let body: Json | undefined;
    try {
      const decoded: unknown = JSON.parse(text);
      if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        body = decoded as Json;
        if (typeof body.error === 'string') message = body.error;
        if (typeof body.code === 'string') code = body.code;
      }
    } catch {
      const trimmed = text.trim();
      if (trimmed.length > 0 && text.length < 300) message = trimmed;
    }
    throw new Agent44Error(message, { statusCode: status, code, body });
  }

  /** A successful response's JSON object; anything else is `Agent44Error('Unexpected response')`. */
  static decode(status: number, text: string): Json {
    Agent44Http.check(status, text);
    if (text.length === 0) return {};
    let decoded: unknown;
    try {
      decoded = JSON.parse(text);
    } catch {
      throw new Agent44Error('Unexpected response', { statusCode: status });
    }
    if (decoded !== null && typeof decoded === 'object' && !Array.isArray(decoded)) return decoded as Json;
    throw new Agent44Error('Unexpected response', { statusCode: status });
  }

  /** `body` as JSON, or an `Agent44ArgumentError` naming why it can't be. */
  static encode(body: unknown): string {
    assertJsonEncodable(body, 'body');
    return JSON.stringify(body);
  }
}

/**
 * Throws `Agent44ArgumentError` for a value JSON can't carry as it is: a Date, a function,
 * a class instance, NaN or Infinity, a bigint, undefined in a list. Send a Date as `toISOString()`.
 */
export function assertJsonEncodable(value: unknown, path: string, seen: Set<unknown> = new Set()): void {
  const fail = () => {
    throw new Agent44ArgumentError(
      `${path} can't be encoded as JSON (use strings, numbers, booleans, null, lists and plain objects; send a Date as toISOString())`,
    );
  };
  if (value === null) return;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return;
    case 'number':
      if (!Number.isFinite(value)) fail();
      return;
    case 'object': {
      if (seen.has(value)) fail();
      seen.add(value);
      if (Array.isArray(value)) {
        value.forEach((v, i) => {
          if (v === undefined) fail();
          assertJsonEncodable(v, `${path}[${i}]`, seen);
        });
      } else {
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) fail();
        for (const [k, v] of Object.entries(value as Json)) {
          if (v === undefined) continue; // dropped by JSON.stringify, like a missing key
          assertJsonEncodable(v, `${path}.${k}`, seen);
        }
      }
      seen.delete(value);
      return;
    }
    default:
      fail();
  }
}

async function readText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function headerMap(headers: Headers | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

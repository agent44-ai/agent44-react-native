import { Agent44ArgumentError, Agent44Error } from '../src/core/errors';
import { Agent44Http } from '../src/core/http';
import { sdkVersion } from '../src/version';
import { KEY, fakeFetch } from './support/fakeFetch';

const make = (fetch: ReturnType<typeof fakeFetch>, sleeps: number[] = []) =>
  new Agent44Http({
    baseUrl: 'https://api.example.test/',
    publicKey: KEY,
    identityHeaders: () => ({ 'X-A44-Anonymous-Id': 'anon1234', 'X-A44-User-Id': 'u1', 'X-A44-User-Hash': 'abc' }),
    platform: 'android',
    fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });

describe('Agent44Http', () => {
  it('sends the key, the identity and the SDK in every request', async () => {
    const fetch = fakeFetch(() => ({ body: { ok: true } }));
    await make(fetch).getJson('/v1/messenger', { query: { platform: 'ios', app_version: undefined, q: '' } });
    const r = fetch.requests[0]!;
    expect(r.url).toBe('https://api.example.test/v1/messenger?platform=ios');
    expect(r.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(r.headers['X-A44-Anonymous-Id']).toBe('anon1234');
    expect(r.headers['X-A44-User-Id']).toBe('u1');
    expect(r.headers['X-A44-User-Hash']).toBe('abc');
    expect(r.headers['User-Agent']).toMatch(/^agent44-react-native\/\d+\.\d+\.\d+$/);
    expect(r.headers.Accept).toBe('application/json');
    expect(r.headers['X-A44-SDK']).toBe('react-native');
    expect(r.headers['X-A44-SDK-Version']).toBe(sdkVersion);
    expect(r.headers['X-A44-Platform']).toBe('android');
  });

  it('remembers ETags and answers a 304 with the remembered body', async () => {
    let n = 0;
    const fetch = fakeFetch((r) => (++n === 1 ? { body: { v: 1 }, headers: { ETag: '"a"' } } : r.headers['If-None-Match'] === '"a"' ? { status: 304 } : { body: { v: 2 } }));
    const http = make(fetch);
    expect(await http.getJson('/x')).toEqual({ v: 1 });
    expect(await http.getJson('/x')).toEqual({ v: 1 });
    expect(fetch.requests[1]!.headers['If-None-Match']).toBe('"a"');
    expect(await http.getJson('/x', { cache: false })).toEqual({ v: 2 });
  });

  it('retries GETs on 5xx and 429, waiting for Retry-After', async () => {
    const answers = [{ status: 503 }, { status: 429, headers: { 'Retry-After': '120' } }, { body: { ok: 1 } }];
    const fetch = fakeFetch(() => answers.shift()!);
    const sleeps: number[] = [];
    expect(await make(fetch, sleeps).getJson('/x')).toEqual({ ok: 1 });
    expect(fetch.requests).toHaveLength(3);
    expect(sleeps).toEqual([400, 30_000]);
  });

  it('retries GETs on network errors, then gives up with a network error', async () => {
    const fetch = fakeFetch(() => ({ fail: true }));
    const error = await make(fetch).getJson('/x').catch((e) => e);
    expect(error).toBeInstanceOf(Agent44Error);
    expect(error.isNetworkError).toBe(true);
    expect(fetch.requests).toHaveLength(3);
  });

  it('never retries a write', async () => {
    const fetch = fakeFetch(() => ({ status: 503, body: { error: 'Down for a moment' } }));
    const error = await make(fetch).postJson('/v1/conversations', { body: { body: 'hi' } }).catch((e) => e);
    expect(fetch.requests).toHaveLength(1);
    expect(error.message).toBe('Down for a moment');
    expect(error.statusCode).toBe(503);
  });

  it("turns a page that isn't agent44's JSON into Unexpected response, not a network error", async () => {
    const fetch = fakeFetch(() => ({ status: 200, body: '<html>Sign in to Wi-Fi</html>' }));
    const error = await make(fetch).getJson('/x').catch((e) => e);
    expect(error.message).toBe('Unexpected response');
    expect(error.statusCode).toBe(200);
    expect(error.isNetworkError).toBe(false);
  });

  it('refuses a body JSON cannot carry, and sends nothing', async () => {
    const fetch = fakeFetch(() => ({ body: {} }));
    await expect(make(fetch).postJson('/x', { body: { when: new Date() } })).rejects.toBeInstanceOf(Agent44ArgumentError);
    await expect(make(fetch).postJson('/x', { body: { n: NaN } })).rejects.toBeInstanceOf(Agent44ArgumentError);
    expect(fetch.requests).toHaveLength(0);
  });

  it('resolves undefined for a 204 and puts DELETE bodies in JSON', async () => {
    const fetch = fakeFetch(() => ({ status: 204 }));
    const http = make(fetch);
    expect(await http.postJson('/v1/conversations/c/read')).toBeUndefined();
    await http.delete('/v1/push/devices', { body: { token: 't' } });
    expect(fetch.requests[1]).toMatchObject({ method: 'DELETE', body: { token: 't' } });
    expect(fetch.requests[1]!.headers['Content-Type']).toBe('application/json');
  });

  it('replaces the identity headers for one request', async () => {
    const fetch = fakeFetch(() => ({ status: 204 }));
    await make(fetch).postJson('/v1/identify', { body: {}, identity: { 'X-A44-Anonymous-Id': 'anon1234', 'X-A44-User-Id': 'next' } });
    expect(fetch.requests[0]!.headers['X-A44-User-Id']).toBe('next');
    expect(fetch.requests[0]!.headers['X-A44-User-Hash']).toBeUndefined();
  });
});

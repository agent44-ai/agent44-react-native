import { Agent44Error } from '../src/core/errors';
import { describeError } from '../src/ui/describe';
import { defaultStrings, fill, format, shortTime } from '../src/ui/strings';

describe('plural templates', () => {
  const minutes = '{n, plural, one {# minute ago} other {# minutes ago}}';

  it('picks one or other by the number', () => {
    expect(fill(minutes, { n: 1 })).toBe('1 minute ago');
    expect(fill(minutes, { n: 5 })).toBe('5 minutes ago');
  });

  it('prefers an exact =n form, and keeps the text around it', () => {
    expect(fill('Seen {n, plural, =0 {by nobody} one {once} other {# times}} today', { n: 0 })).toBe('Seen by nobody today');
    expect(fill('{name}: {n, plural, one {# reply} other {# replies}}', { name: 'Ana', n: 2 })).toBe('Ana: 2 replies');
  });

  it('leaves a template without plurals, or a malformed one, as it was', () => {
    expect(fill('{n}m', { n: 1 })).toBe('1m');
    expect(fill('{n, plural, one {#}', { n: 1 })).toBe('{n, plural, one {#}');
  });

  it('relative times use the plural forms the app gives', () => {
    const s = { ...defaultStrings, minutesAgo: minutes, hoursAgo: '{n, plural, one {an hour ago} other {# hours ago}}' };
    const now = new Date(2026, 11, 1, 12, 0);
    expect(shortTime(new Date(2026, 11, 1, 11, 59), s, now)).toBe('1 minute ago');
    expect(shortTime(new Date(2026, 11, 1, 11, 30), s, now)).toBe('30 minutes ago');
    expect(shortTime(new Date(2026, 11, 1, 11, 0), s, now)).toBe('an hour ago');
  });

  it('an article count with plural forms is used for one too', () => {
    expect(format.articleCount(defaultStrings, 1)).toBe('1 article');
    expect(format.articleCount({ ...defaultStrings, articleCount: '{n, plural, one {# Artikel} other {# Artikel}}' }, 1)).toBe('1 Artikel');
  });
});

describe('describeError', () => {
  const s = defaultStrings;
  it("never shows the server's own message", () => {
    expect(describeError(new Agent44Error('Unexpected response', { statusCode: 502 }), s)).toBe(s.errorServer);
    expect(describeError(new Agent44Error('rate_limited', { statusCode: 429 }), s)).toBe(s.errorRateLimited);
    expect(describeError(new Agent44Error('Not found', { statusCode: 404 }), s)).toBe(s.errorNotFound);
    expect(describeError(new Agent44Error("This user couldn't be verified", { statusCode: 401 }), s)).toBe(s.errorUnauthorized);
    expect(describeError(new Agent44Error('body.text too long', { statusCode: 422 }), s)).toBe(s.errorRejected);
    expect(describeError(new Agent44Error('fetch failed'), s)).toBe(s.offline);
    expect(describeError(new Error('boom'), s)).toBe(s.somethingWentWrong);
  });
});

describe('chat times', () => {
  const { clockTime, dayLabel } = jest.requireActual('../src/ui/strings') as typeof import('../src/ui/strings');
  it('labels days as Today, Yesterday or the date', () => {
    const now = new Date(2026, 11, 1, 9, 0);
    expect(dayLabel(new Date(2026, 11, 1, 0, 5), defaultStrings, now)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 30, 23, 59), defaultStrings, now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 2), defaultStrings, now)).toBe('2 Nov');
    expect(dayLabel(new Date(2025, 10, 2), defaultStrings, now)).toBe('2 Nov 2025');
  });
  it('writes the time of day with its minutes', () => {
    expect(clockTime(new Date(2026, 11, 1, 14, 5))).toMatch(/0?2:05|14:05/);
  });
});

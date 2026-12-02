import { horizonPlanet } from '../src/ui/horizon';
import { contrastRatio, luminance, onColorFor, parseHex, readableOn, toHex } from '../src/theme/color';
import { makePalette, resolveBrand } from '../src/theme/theme';
import { isAllowedCampaignLink, isAllowedContentLink, isAllowedStoreLink, parseDeepLinkSchemes, POWERED_BY_URL } from '../src/core/links';
import { defaultStrings, format, greetingWaves, plainGreeting, shortTime } from '../src/ui/strings';

describe('colours', () => {
  it("keeps white text on agent44's cobalt and picks black on yellow", () => {
    expect(toHex(onColorFor(parseHex('#2F6BFF')!))).toBe('#FFFFFF');
    expect(toHex(onColorFor(parseHex('#FFC24B')!))).toBe('#000000');
    // Pure red: black scores higher by WCAG's ratio, but white is what reads.
    expect(toHex(onColorFor(parseHex('#FF0000')!))).toBe('#FFFFFF');
    expect(toHex(onColorFor(parseHex('#FF8800')!))).toBe('#000000');
  });

  it('darkens a light brand colour just enough to read on white', () => {
    const white = parseHex('#FFFFFF')!;
    const yellow = parseHex('#FFD400')!;
    const readable = readableOn(yellow, white);
    expect(contrastRatio(readable, white)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(readable, white)).toBeLessThan(5);
  });

  it('takes the theme colour over the workspace one', () => {
    expect(resolveBrand({ brandColor: '#112233' }, '#445566')).toBe('#112233');
    expect(resolveBrand({}, '#445566')).toBe('#445566');
    expect(resolveBrand({ useWorkspaceBrandColor: false }, '#445566')).toBe('#2F6BFF');
    expect(makePalette('#2F6BFF', true).page).toBe('#0F1114');
  });
});

describe('links', () => {
  const schemes = parseDeepLinkSchemes(['MyApp://', ' other: ', '']);
  it('cleans deep link schemes', () => {
    expect([...schemes]).toEqual(['myapp', 'other']);
    expect(() => parseDeepLinkSchemes(['1bad'])).toThrow();
  });
  it('opens only safe links', () => {
    expect(isAllowedContentLink('https://acme.com/x', schemes)).toBe(true);
    expect(isAllowedContentLink('mailto:help@acme.com', schemes)).toBe(true);
    expect(isAllowedContentLink('myapp://orders', schemes)).toBe(true);
    expect(isAllowedContentLink('javascript:alert(1)', schemes)).toBe(false);
    expect(isAllowedContentLink('intent://x', schemes)).toBe(false);
    expect(isAllowedContentLink('https://', schemes)).toBe(false);
    expect(isAllowedCampaignLink('http://acme.com', schemes)).toBe(false);
    expect(isAllowedCampaignLink('myapp://offers', schemes)).toBe(true);
    expect(isAllowedStoreLink('itms-apps://x')).toBe(false);
    expect(isAllowedStoreLink('https://apps.apple.com/app/id1')).toBe(true);
  });

  it('sends "Powered by agent44" to agent44.ai, tagged as the React Native SDK', () => {
    expect(POWERED_BY_URL).toBe('https://agent44.ai/?utm_source=react_native_sdk&utm_medium=referral&utm_campaign=powered_by');
    expect(isAllowedContentLink(POWERED_BY_URL, new Set())).toBe(true);
  });
});

describe('strings', () => {
  it('fills templates and short times', () => {
    expect(format.typing(defaultStrings, 'Ana')).toBe('Ana is typing…');
    expect(format.articleCount(defaultStrings, 1)).toBe('1 article');
    const now = new Date(2026, 10, 25, 12, 0);
    expect(shortTime(new Date(2026, 10, 25, 11, 58), defaultStrings, now)).toBe('2m');
    expect(shortTime(new Date(2026, 10, 25, 9, 0), defaultStrings, now)).toBe('3h');
    expect(shortTime(new Date(2026, 2, 12), defaultStrings, now)).toBe('12 Mar');
    expect(shortTime(new Date(2025, 2, 12), defaultStrings, now)).toBe('12 Mar 2025');
  });
  it('takes emoji out of the greeting', () => {
    expect(plainGreeting('Hi there 👋', defaultStrings)).toBe('Hi there!');
    expect(plainGreeting('👋', defaultStrings)).toBe('Hi there!');
    expect(greetingWaves('Hi there 👋')).toBe(true);
    expect(greetingWaves('')).toBe(true);
    expect(greetingWaves('Welcome')).toBe(false);
    expect(plainGreeting('Hello!', defaultStrings)).toBe('Hello!');
  });
});


describe('horizonPlanet', () => {
  it('mixes a dark planet with a lighter rim from any brand colour', () => {
    for (const brand of ['#2F6BFF', '#12A26B', '#F26B1D', '#FFE600']) {
      const p = horizonPlanet(brand);
      expect(luminance(parseHex(p.body)!)).toBeLessThan(0.05);
      expect(luminance(parseHex(p.rim)!)).toBeGreaterThan(luminance(parseHex(p.lit)!));
    }
  });
});

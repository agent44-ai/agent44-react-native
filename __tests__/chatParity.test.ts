import { bannerSwipeDismisses } from '../src/ui/engagement/InAppMessages';

describe('banner swipe', () => {
  it('dismisses on a long or quick drag up, and springs back otherwise', () => {
    expect(bannerSwipeDismisses(-60, 0)).toBe(true);
    expect(bannerSwipeDismisses(-20, -1.2)).toBe(true);
    expect(bannerSwipeDismisses(-20, -0.1)).toBe(false);
    expect(bannerSwipeDismisses(40, 2)).toBe(false);
  });
});

describe('tablet home columns', () => {
  const { homeColumns } = jest.requireActual('../src/ui/messenger/MessengerScreen') as typeof import('../src/ui/messenger/MessengerScreen');
  it('keeps conversations and news at the start, help and updates at the end', () => {
    expect(homeColumns(['recent', 'news'], ['articles', 'update'])).toEqual([
      ['recent', 'news'],
      ['articles', 'update'],
    ]);
    expect(homeColumns(['recent', null], [null, 'update'])).toEqual([['recent'], ['update']]);
  });
  it('deals the sections out when one side would be empty', () => {
    expect(homeColumns(['recent', 'news'], [null, null])).toEqual([['recent'], ['news']]);
    expect(homeColumns([null, null], ['articles', 'update'])).toEqual([['articles'], ['update']]);
  });
});

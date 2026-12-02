import { Agent44 } from '../src/agent44';

test('pushImageUrl returns only an https image with a host', () => {
  expect(Agent44.pushImageUrl({ a44_image: ' https://cdn.example.com/a.png ' })).toBe('https://cdn.example.com/a.png');
  expect(Agent44.pushImageUrl({ a44_image: 'http://cdn.example.com/a.png' })).toBeUndefined();
  expect(Agent44.pushImageUrl({ a44_image: 'https:///a.png' })).toBeUndefined();
  expect(Agent44.pushImageUrl({ a44_image: 42 })).toBeUndefined();
  expect(Agent44.pushImageUrl({})).toBeUndefined();
  expect(Agent44.pushImageUrl(undefined)).toBeUndefined();
});

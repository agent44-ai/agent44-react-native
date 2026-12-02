import { arc, glyphShapes, MIRRORED, type GlyphName } from '../src/ui/glyphShapes';

const names: GlyphName[] = ['close', 'back', 'chevron', 'search', 'plus', 'send', 'chat', 'chats', 'home', 'help', 'updates', 'check', 'clock', 'alert', 'star', 'starFilled', 'document', 'sparkle', 'photo', 'file', 'paperclip'];

describe('glyph shapes', () => {
  it.each(names)('%s has shapes inside the 24-unit grid', (name) => {
    const shapes = glyphShapes(name);
    expect(shapes.length).toBeGreaterThan(0);
    for (const s of shapes) {
      const points = s.kind === 'line' ? [s.from, s.to] : s.kind === 'triangle' ? [s.apex, s.baseMid] : [s.center];
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(24);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(24);
      }
    }
  });

  it('mirrors the directional glyphs, the send plane included, in right-to-left layouts', () => {
    expect([...MIRRORED].sort()).toEqual(['back', 'chevron', 'send']);
  });

  it('samples arcs from start to end, clockwise as in SVG', () => {
    const points = arc(12, 12, 5, 0, 90);
    expect(points[0]![0]).toBeCloseTo(17);
    expect(points[0]![1]).toBeCloseTo(12);
    expect(points[points.length - 1]![0]).toBeCloseTo(12);
    expect(points[points.length - 1]![1]).toBeCloseTo(17);
  });

  it('fills the star with a triangle per point and a disc in the middle', () => {
    const filled = glyphShapes('starFilled');
    expect(filled.filter((s) => s.kind === 'triangle')).toHaveLength(5);
    expect(filled.filter((s) => s.kind === 'dot')).toHaveLength(1);
  });
});

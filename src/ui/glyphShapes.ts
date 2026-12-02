/**
 * The SDK's icons as geometry on a 24-unit grid, ported from the Flutter SDK's `glyphs.dart`
 * (its SVG paths, with curves sampled into short straight runs). `glyph.tsx` draws them with
 * plain views: React Native has no vector drawing without a native dependency, and the
 * package keeps its peer dependencies to four.
 *
 * Kept pure (no React Native) so the shapes can be tested.
 */

export type GlyphName =
  | 'close'
  | 'back'
  | 'chevron'
  | 'search'
  | 'plus'
  | 'send'
  | 'chat'
  | 'chats'
  | 'home'
  | 'help'
  | 'updates'
  | 'check'
  | 'clock'
  | 'alert'
  | 'star'
  | 'starFilled'
  | 'document'
  | 'sparkle'
  | 'photo'
  | 'file'
  | 'paperclip';

export type Point = readonly [number, number];

export type GlyphShape =
  /** A stroked straight run with round ends (round joins where runs meet). */
  | { kind: 'line'; from: Point; to: Point }
  /** A stroked circle. */
  | { kind: 'ring'; center: Point; r: number }
  /** A filled circle. */
  | { kind: 'dot'; center: Point; r: number }
  /** A filled isosceles triangle: its apex and the middle of its base, and the base's length. */
  | { kind: 'triangle'; apex: Point; baseMid: Point; base: number };

/** Directional glyphs, mirrored in right-to-left layouts. */
export const MIRRORED: ReadonlySet<GlyphName> = new Set<GlyphName>(['back', 'chevron', 'send']);

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Points along a circle from `a0` to `a1` degrees (0 is the end side, angles grow clockwise, as in SVG). */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number): Point[] {
  const steps = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 15));
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = rad(a0 + ((a1 - a0) * i) / steps);
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/** A run through `points`, closed back to the first when `closed`. */
export function poly(points: Point[], closed = false): GlyphShape[] {
  const out: GlyphShape[] = [];
  for (let i = 1; i < points.length; i++) out.push({ kind: 'line', from: points[i - 1]!, to: points[i]! });
  if (closed && points.length > 2) out.push({ kind: 'line', from: points[points.length - 1]!, to: points[0]! });
  return out;
}

const line = (x1: number, y1: number, x2: number, y2: number): GlyphShape => ({ kind: 'line', from: [x1, y1], to: [x2, y2] });

/** A rectangle with rounded corners, as one closed run. */
function roundedRect(x: number, y: number, w: number, h: number, r: number): Point[] {
  return [
    ...arc(x + w - r, y + r, r, -90, 0),
    ...arc(x + w - r, y + h - r, r, 0, 90),
    ...arc(x + r, y + h - r, r, 90, 180),
    ...arc(x + r, y + r, r, 180, 270),
  ];
}

const STAR_OUTER: Point[] = [
  [12, 3.5],
  [20.4, 9.6],
  [17.2, 19.5],
  [6.8, 19.5],
  [3.6, 9.6],
];
const STAR_INNER: Point[] = [
  [14.6, 8.8],
  [16.2, 13.7],
  [12, 16.8],
  [7.8, 13.7],
  [9.4, 8.8],
];
const starOutline = (): Point[] => STAR_OUTER.flatMap((p, i) => [p, STAR_INNER[i]!]);

/** The filled star: a triangle per point and a disc over the middle pentagon. */
function starFill(): GlyphShape[] {
  const out: GlyphShape[] = [];
  for (let i = 0; i < 5; i++) {
    const a = STAR_INNER[(i + 4) % 5]!;
    const b = STAR_INNER[i]!;
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    out.push({ kind: 'triangle', apex: STAR_OUTER[i]!, baseMid: mid, base: Math.hypot(b[0] - a[0], b[1] - a[1]) });
  }
  const cx = STAR_INNER.reduce((s, p) => s + p[0], 0) / 5;
  const cy = STAR_INNER.reduce((s, p) => s + p[1], 0) / 5;
  const r = Math.max(...STAR_INNER.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
  out.push({ kind: 'dot', center: [cx, cy], r });
  return out;
}

const DOCUMENT: GlyphShape[] = [
  ...poly(
    [
      [7, 3],
      [14, 3],
      [19, 8],
      [19, 21],
      [7, 21],
    ],
    true,
  ),
  ...poly([
    [14, 3],
    [14, 8],
    [19, 8],
  ]),
  line(10, 13, 16, 13),
  line(10, 17, 14, 17),
];

/** A glyph's shapes on the 24-unit grid. */
export function glyphShapes(name: GlyphName): GlyphShape[] {
  switch (name) {
    case 'close':
      return [line(6, 6, 18, 18), line(18, 6, 6, 18)];
    case 'back':
      return poly([
        [15, 6],
        [9, 12],
        [15, 18],
      ]);
    case 'chevron':
      return poly([
        [9, 6],
        [15, 12],
        [9, 18],
      ]);
    case 'search':
      return [{ kind: 'ring', center: [11, 11], r: 6.5 }, line(20, 20, 15.6, 15.6)];
    case 'plus':
      return [line(12, 5, 12, 19), line(5, 12, 19, 12)];
    case 'send':
      // A paper plane, pointing up and to the end.
      return [
        ...poly(
          [
            [21, 3],
            [14, 21],
            [10, 14],
            [3, 10],
          ],
          true,
        ),
        line(21, 3, 10, 14),
      ];
    case 'chat':
      return poly(
        [
          ...arc(19, 6, 2, -90, 0),
          ...arc(19, 15, 2, 0, 90),
          [11, 17],
          [6, 21],
          [6, 17],
          ...arc(5, 15, 2, 90, 180),
          ...arc(5, 6, 2, 180, 270),
        ],
        true,
      );
    case 'chats':
      return [
        ...poly(
          [
            ...arc(15, 6, 2, -90, 0),
            ...arc(15, 12, 2, 0, 90),
            [9, 14],
            [5, 17],
            [5, 14],
            ...arc(4, 12, 2, 90, 180),
            ...arc(4, 6, 2, 180, 270),
          ],
          true,
        ),
        ...poly([...arc(20, 11, 2, -90, 0), ...arc(20, 17, 2, 0, 90), [19, 19], [19, 22], [15, 19], [12, 19]]),
      ];
    case 'home':
      return poly(
        [
          [3, 10.5],
          [12, 3],
          [21, 10.5],
          ...arc(20, 20, 1, 0, 90),
          [15, 21],
          [15, 15],
          [9, 15],
          [9, 21],
          ...arc(4, 20, 1, 90, 180),
        ],
        true,
      );
    case 'help':
      return [
        { kind: 'ring', center: [12, 12], r: 9 },
        ...poly([...arc(12, 9.5, 2.5, 180, 426.5), [12.3, 12.4], [12, 13.5]]),
        { kind: 'dot', center: [12, 17], r: 1.15 },
      ];
    case 'alert':
      return [{ kind: 'ring', center: [12, 12], r: 9 }, line(12, 7.5, 12, 13), { kind: 'dot', center: [12, 16.5], r: 1.15 }];
    case 'clock':
      return [
        { kind: 'ring', center: [12, 12], r: 9 },
        ...poly([
          [12, 7],
          [12, 12],
          [15, 14],
        ]),
      ];
    case 'updates':
      // A megaphone: updates and news.
      return [
        ...poly(
          [
            [4, 10],
            [4, 14],
            ...arc(5, 14, 1, 180, 90),
            [7, 15],
            [15, 19],
            [15, 5],
            [7, 9],
            [5, 9],
            ...arc(5, 10, 1, 270, 180),
          ],
          true,
        ),
        ...poly(arc(15.38, 12, 4, -38.7, 38.7)),
      ];
    case 'sparkle':
      // A four-pointed star with a small one beside it: AI.
      return [
        ...poly(
          [
            [11, 5.5],
            [12.6, 10.7],
            [17.8, 12.3],
            [12.6, 13.9],
            [11, 19.1],
            [9.4, 13.9],
            [4.2, 12.3],
            [9.4, 10.7],
          ],
          true,
        ),
        line(18.5, 3, 18.5, 7),
        line(16.5, 5, 20.5, 5),
      ];
    case 'check':
      return poly([
        [5, 12.5],
        [9.5, 17],
        [19, 7.5],
      ]);
    case 'star':
      return poly(starOutline(), true);
    case 'starFilled':
      return [...starFill(), ...poly(starOutline(), true)];
    case 'document':
    case 'file':
      return DOCUMENT;
    case 'photo':
      return [
        ...poly(roundedRect(3, 5, 18, 14, 2), true),
        { kind: 'dot', center: [9, 10], r: 1.6 },
        ...poly([
          [4, 17],
          [9, 13],
          [13, 16],
          [16, 14],
          [20, 17],
        ]),
      ];
    case 'paperclip':
      return poly([
        [20, 11.5],
        [12, 19.5],
        ...arc(8.5, 16, 4.95, 45, 225),
        [13.5, 4],
        ...arc(16, 6.5, 3.54, 225, 405),
        [10, 17.5],
        ...arc(8.5, 16, 2.12, 45, 225),
        [14.5, 7],
      ]);
  }
}

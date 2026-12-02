/** An opaque colour as 0–255 channels. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** `#2f6bff` → Rgb, or undefined. */
export function parseHex(hex: string | undefined | null): Rgb | undefined {
  if (!hex) return undefined;
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return undefined;
  const n = parseInt(match[1]!, 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
}

export function toHex(c: Rgb): string {
  const h = (v: number) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
}

/** `rgba(...)` for `c` at `alpha`. */
export const withAlpha = (c: Rgb, alpha: number): string =>
  `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${alpha})`;

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

/** Relative luminance, as WCAG defines it. */
export const luminance = (c: Rgb): number => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);

/** The WCAG contrast ratio of two opaque colours, from 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [light, dark] = la > lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

/** `top` at `alpha` over the opaque `bottom`. */
export const alphaBlend = (top: Rgb, alpha: number, bottom: Rgb): Rgb => ({
  r: top.r * alpha + bottom.r * (1 - alpha),
  g: top.g * alpha + bottom.g * (1 - alpha),
  b: top.b * alpha + bottom.b * (1 - alpha),
});

export const lerp = (a: Rgb, b: Rgb, t: number): Rgb => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t,
});

interface Hsl {
  h: number;
  s: number;
  l: number;
}

export function toHsl(c: Rgb): Hsl {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = 60 * (((g - b) / d) % 6);
  else if (max === g) h = 60 * ((b - r) / d + 2);
  else h = 60 * ((r - g) / d + 4);
  return { h: h < 0 ? h + 360 : h, s, l };
}

export function fromHsl({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb: [number, number, number];
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255 };
}

/** WCAG's minimum contrast for body text (AA). */
export const TEXT_CONTRAST = 4.5;

/** WCAG's minimum contrast for large or bold text and for icons (AA). */
export const LABEL_CONTRAST = 3;
const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/**
 * `color`, darkened on a light background or lightened on a dark one, keeping its hue and
 * saturation, just enough to reach `minRatio`. Readable colours come back unchanged.
 */
export function readableOn(color: Rgb, background: Rgb, minRatio = TEXT_CONTRAST): Rgb {
  if (contrastRatio(color, background) >= minRatio) return color;
  const darken = contrastRatio(BLACK, background) >= contrastRatio(WHITE, background);
  const hsl = toHsl(color);
  let near = hsl.l;
  let far = darken ? 0 : 1;
  let best = fromHsl({ ...hsl, l: far });
  if (contrastRatio(best, background) < minRatio) return best;
  for (let i = 0; i < 24; i++) {
    const mid = (near + far) / 2;
    const candidate = fromHsl({ ...hsl, l: mid });
    if (contrastRatio(candidate, background) >= minRatio) {
      best = candidate;
      far = mid;
    } else {
      near = mid;
    }
  }
  return best;
}

/**
 * Black or white, for text and icons on `fill`: white while it reaches 3:1 (`LABEL_CONTRAST`),
 * otherwise black. The bar is 3:1 because what sits on a fill is a bold label or an icon, and
 * because WCAG's ratio undersells white on saturated colours: on pure red black scores 5.25:1
 * against white's 4:1, yet white is the one that reads.
 */
export function onColorFor(fill: Rgb): Rgb {
  return contrastRatio(WHITE, fill) >= LABEL_CONTRAST ? WHITE : BLACK;
}

/** A dark brand colour, lightened enough to read on the dark page. */
export function lift(color: Rgb): Rgb {
  const hsl = toHsl(color);
  return hsl.l < 0.45 ? fromHsl({ ...hsl, l: 0.55 }) : color;
}

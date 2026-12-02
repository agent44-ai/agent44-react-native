import { alphaBlend, lerp, lift, onColorFor, parseHex, readableOn, toHex, type Rgb } from './color';

/**
 * How the SDK's screens look. They get their own look from the brand colour (the
 * dashboard's, or `brandColor`), in the app's light or dark mode, with the platform's font.
 */
export interface Agent44Theme {
  /** Overrides the workspace's brand colour, as `#RRGGBB`. */
  brandColor?: string;
  /** The font family of the SDK's screens (one your app has loaded). Default: the platform's. */
  fontFamily?: string;
  /** Use the brand colour set in the dashboard when `brandColor` isn't given. Default true. */
  useWorkspaceBrandColor?: boolean;
  /** `light` or `dark` to pin the screens' mode; default follows the device. */
  colorScheme?: 'light' | 'dark';
  /** The chat's look. */
  chatStyle?: Agent44ChatStyle;
}

export interface Agent44ChatStyle {
  /** Corner radius of message bubbles. Default 20. */
  bubbleRadius?: number;
  /** Radius of the corner next to the speaker (the bubble's tail). Default 6. */
  tailRadius?: number;
  /** Show up to three teammates' faces over the greeting of a new conversation. Default true. */
  showTeamAvatars?: boolean;
  /** The user's bubbles. Default: the brand colour, faint, with dark text. */
  userBubbleColor?: string;
  /** The team's and AI agent's bubbles. Default: white (a dark grey in dark mode). */
  teamBubbleColor?: string;
}

/** The brand colour when neither the theme nor the dashboard sets one. */
export const DEFAULT_BRAND_COLOR = '#2F6BFF';

/** Every colour the screens draw with, like agent44-flutter's `MessengerPalette`. */
export interface Palette {
  dark: boolean;
  page: string;
  card: string;
  border: string;
  divider: string;
  text: string;
  muted: string;
  strong: string;
  onStrong: string;
  chip: string;
  brand: string;
  /** The brand colour where it's text, made readable on the page and cards. */
  brandText: string;
  /** Faint brand: the user's bubbles. */
  brandTint: string;
  onBrandTint: string;
  /** Text and icons on a brand-coloured fill. */
  onBrand: string;
  /** The brand colour as a fill (buttons, the launcher). */
  brandFill: string;
  success: string;
  warning: string;
  danger: string;
  star: string;
  overlay: string;
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const BLACK: Rgb = { r: 0, g: 0, b: 0 };

/** The brand colour the screens use: the theme's, else the dashboard's, else agent44's cobalt. */
export function resolveBrand(theme: Agent44Theme, workspaceBrandColor?: string): string {
  const own = parseHex(theme.brandColor);
  if (own) return toHex(own);
  const workspace = theme.useWorkspaceBrandColor === false ? undefined : parseHex(workspaceBrandColor);
  return toHex(workspace ?? parseHex(DEFAULT_BRAND_COLOR)!);
}

export function makePalette(brandHex: string, dark: boolean): Palette {
  const brand = parseHex(brandHex) ?? parseHex(DEFAULT_BRAND_COLOR)!;
  const onBrand = toHex(onColorFor(brand));
  if (dark) {
    const card: Rgb = parseHex('#1A1D22')!;
    const lifted = lift(brand);
    const tint = alphaBlend(brand, 0.24, card);
    return {
      dark: true,
      page: '#0F1114',
      card: toHex(card),
      border: '#2A2E35',
      divider: '#24282E',
      text: '#F3F4F6',
      muted: '#9AA1AD',
      strong: '#F3F4F6',
      onStrong: '#14161A',
      chip: '#2A2E35',
      brand: toHex(lifted),
      brandText: toHex(readableOn(lifted, card)),
      brandTint: toHex(tint),
      onBrandTint: toHex(readableOn(lerp(brand, WHITE, 0.55), tint)),
      onBrand,
      brandFill: toHex(brand),
      success: '#2FD072',
      warning: '#F5B82E',
      danger: '#FF6B6B',
      star: '#F5B82E',
      overlay: 'rgba(0, 0, 0, 0.55)',
    };
  }
  const page = parseHex('#F3F4F6')!;
  const tint = alphaBlend(brand, 0.14, WHITE);
  return {
    dark: false,
    page: toHex(page),
    card: '#FFFFFF',
    border: '#E4E6EA',
    divider: '#EEF0F3',
    text: '#14161A',
    muted: '#5B6270',
    strong: '#14161A',
    onStrong: '#FFFFFF',
    chip: '#E6E8EC',
    brand: toHex(brand),
    brandText: toHex(readableOn(brand, page)),
    brandTint: toHex(tint),
    onBrandTint: toHex(readableOn(lerp(brand, BLACK, 0.25), tint)),
    onBrand,
    brandFill: toHex(brand),
    success: '#2FD072',
    warning: '#F5B82E',
    danger: '#D93636',
    star: '#F5B82E',
    overlay: 'rgba(0, 0, 0, 0.4)',
  };
}

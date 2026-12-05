import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ImageSourcePropType,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { Agent44Error } from '../core/errors';
import { openExternal, POWERED_BY_URL } from '../core/links';
import { isRelease } from '../core/log';
import type { MessengerSettings } from '../models/messenger';
import { useAgent44Ui } from './context';
import { Glyph, type GlyphName } from './glyph';
import { motion, motionSwitch, Skeleton, useReduceMotion } from './motion';
import { greetingWaves, plainGreeting } from './strings';

type Variant = 'title' | 'heading' | 'subheading' | 'body' | 'bodyStrong' | 'small' | 'tiny' | 'label';

const variants: Record<Variant, TextStyle> = {
  title: { fontSize: 28, lineHeight: 34, fontWeight: '500', letterSpacing: -0.5 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600', letterSpacing: -0.3 },
  subheading: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 18 },
  tiny: { fontSize: 11.5, lineHeight: 15 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
};

/** Text in the SDK's font and colours. `tone` picks the palette colour. */
export function Txt({
  variant = 'body',
  tone = 'text',
  style,
  ...props
}: TextProps & { variant?: Variant; tone?: 'text' | 'muted' | 'brand' | 'onStrong' | 'onBrand' | 'danger'; children?: ReactNode }) {
  const { palette, fontFamily } = useAgent44Ui();
  const color =
    tone === 'muted'
      ? palette.muted
      : tone === 'brand'
        ? palette.brandText
        : tone === 'onStrong'
          ? palette.onStrong
          : tone === 'onBrand'
            ? palette.onBrand
            : tone === 'danger'
              ? palette.danger
              : palette.text;
  return <Text maxFontSizeMultiplier={1.8} {...props} style={[variants[variant], { color }, fontFamily ? { fontFamily } : null, style]} />;
}

/** A round button with a glyph (close, back, search…). */
export function RoundButton({ glyph, label, onPress, style }: { glyph: GlyphName; label: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const { palette } = useAgent44Ui();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.round,
        { backgroundColor: palette.card, borderColor: palette.border, opacity: pressed ? 0.7 : 1 },
        style,
      ]}
    >
      <Glyph name={glyph} size={18} color={palette.text} />
    </Pressable>
  );
}

/** Close or back, for the top of a screen. */
export function NavButton() {
  const { nav, strings, embedded } = useAgent44Ui();
  // Embedded in the app's own layout, there's nothing to close.
  if (embedded && !nav.canGoBack) return null;
  return nav.canGoBack ? (
    <RoundButton glyph="back" label={strings.back} onPress={nav.pop} />
  ) : (
    <RoundButton glyph="close" label={strings.close} onPress={nav.pop} />
  );
}

/** A screen's top bar: back or close, a title, and actions on the end side. */
export function TopBar({ title, actions, large }: { title?: string; actions?: ReactNode; large?: boolean }) {
  return (
    <View style={styles.topBar}>
      <NavButton />
      <View style={styles.topBarTitle}>
        {title && !large ? (
          <Txt variant="subheading" numberOfLines={1} accessibilityRole="header">
            {title}
          </Txt>
        ) : null}
      </View>
      <View style={styles.topBarActions}>{actions}</View>
    </View>
  );
}

/** A plain screen: a top bar and its body, over the host's brand backdrop. */
export function Screen({ title, actions, children, scroll = true }: { title?: string; actions?: ReactNode; children: ReactNode; scroll?: boolean }) {
  return (
    <View style={styles.fill}>
      <TopBar title={title} actions={actions} />
      {scroll ? (
        <ScrollView contentContainerStyle={styles.screenBody} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={styles.fill}>{children}</View>
      )}
    </View>
  );
}

/**
 * Whether a phone's keyboard leaves too little room for a screen's top bar: the keyboard is up
 * and the window is short (a phone sideways). The chat and Ask AI then drop their top bar, so the
 * message box and Send stay above the keyboard; the bar comes back when the keyboard closes.
 */
export function useKeyboardCrowded(): boolean {
  const { height } = useWindowDimensions();
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown && height < 500;
}

/**
 * Keeps `children`'s bottom (a message box, the end of a list) on top of the keyboard,
 * wherever this view sits: under a header, in a sheet or inside the app's own layout
 * (`Agent44Embed`). Its place in the window is measured, not guessed.
 */
export function KeyboardAware({ children }: { children: ReactNode }) {
  return Platform.OS === 'ios' ? <KeyboardAwareIos>{children}</KeyboardAwareIos> : <KeyboardAwareAndroid>{children}</KeyboardAwareAndroid>;
}

/**
 * On iOS `KeyboardAvoidingView` needs the distance from the top of the window to this
 * view. It's measured again once the screen has slid in, when the window changes and as
 * the keyboard opens.
 */
function KeyboardAwareIos({ children }: { children: ReactNode }) {
  const frame = useRef<View>(null);
  const [top, setTop] = useState(0);
  const measure = useCallback(() => {
    frame.current?.measureInWindow((_x, y) => {
      if (Number.isFinite(y)) setTop(Math.max(0, Math.round(y)));
    });
  }, []);
  useEffect(() => {
    // After the screen's slide-in (its transform moves it while it animates).
    const timer = setTimeout(measure, 450);
    const keyboard = Keyboard.addListener('keyboardWillShow', measure);
    const window = Dimensions.addEventListener('change', measure);
    return () => {
      clearTimeout(timer);
      keyboard.remove();
      window.remove();
    };
  }, [measure]);
  return (
    <View ref={frame} style={styles.fill} onLayout={measure} collapsable={false}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding" keyboardVerticalOffset={top}>
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}

/**
 * On Android the SDK's screens sit in a translucent modal, where adjustResize doesn't
 * apply. The padding is how far this view reaches below the keyboard's top edge, so it's
 * also right (nothing) where the app's own window did resize.
 */
function KeyboardAwareAndroid({ children }: { children: ReactNode }) {
  const frame = useRef<View>(null);
  const keyboardTop = useRef<number | undefined>(undefined);
  const [padding, setPadding] = useState(0);
  const update = useCallback(() => {
    const edge = keyboardTop.current;
    if (edge === undefined) {
      setPadding(0);
      return;
    }
    frame.current?.measure((_x, _y, _width, height, _pageX, pageY) => {
      if (keyboardTop.current === edge && Number.isFinite(pageY + height)) setPadding(Math.max(0, pageY + height - edge));
    });
  }, []);
  useEffect(() => {
    // Already open (the app's own field, in an embedded screen)?
    if (Keyboard.isVisible()) keyboardTop.current = Keyboard.metrics()?.screenY;
    // Again after the screen's slide-in, whose transform moves what's measured.
    const timer = setTimeout(update, 450);
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      update();
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = undefined;
      update();
    });
    return () => {
      clearTimeout(timer);
      shown.remove();
      hidden.remove();
    };
  }, [update]);
  return (
    <View ref={frame} style={[styles.fill, { paddingBottom: padding }]} onLayout={update} collapsable={false}>
      {children}
    </View>
  );
}

/**
 * A first load (docs/sdk/motion.md, M12): rows shaped like a list, shown only after 300 ms and
 * pulsing, never a spinner.
 */
export function LoadingView() {
  const { palette } = useAgent44Ui();
  return (
    <View style={styles.skeleton} accessible accessibilityRole="progressbar">
      <Skeleton color={palette.chip} width={160} height={24} radius={8} />
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.skeletonRow}>
          <Skeleton color={palette.chip} width={36} height={36} radius={12} />
          <View style={styles.skeletonText}>
            <Skeleton color={palette.chip} width="60%" />
            <Skeleton color={palette.chip} width="85%" />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const ui = useAgent44Ui();
  if (error instanceof Agent44Error && error.isInvalidKey) return <KeySetupView problem={`agent44 refused the public SDK key: ${error.message}.`} />;
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <Glyph name="alert" size={28} color={ui.palette.muted} />
      <Txt tone="muted" style={styles.centerText}>
        {ui.describe(error)}
      </Txt>
      {onRetry ? <TextButton label={ui.strings.retry} onPress={onRetry} /> : null}
    </View>
  );
}

/**
 * In place of a screen when the app's public SDK key is missing, malformed or refused:
 * what's wrong and, in dev builds, how to get a key. Release builds say only that support
 * isn't available, since the steps are for the app's developers. `problem` is for
 * developers (English, like the SDK's logs); the rest is `Agent44Strings` (`keySetup*`).
 *
 * The same as the Flutter SDK's `KeySetupView`: change both.
 */
export function KeySetupView({ problem, onClose }: { problem: string; onClose?: () => void }) {
  const { palette, strings } = useAgent44Ui();
  const close = onClose ? (
    <View style={styles.keyClose}>
      <RoundButton glyph="close" label={strings.close} onPress={onClose} />
    </View>
  ) : null;
  if (isRelease()) {
    return (
      <View style={styles.fill}>
        {close}
        <View style={styles.center}>
          <Glyph name="alert" size={28} color={palette.muted} />
          <Txt tone="muted" style={styles.centerText}>
            {strings.supportUnavailable}
          </Txt>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.fill}>
      {close}
      <ScrollView contentContainerStyle={styles.keyBody}>
        <Glyph name="alert" size={36} color={palette.danger} />
        <Txt variant="title" accessibilityRole="header">
          {strings.keySetupTitle}
        </Txt>
        <Txt tone="danger">{problem}</Txt>
        <Txt variant="bodyStrong" style={styles.keyStepsTitle}>
          {strings.keySetupHowTo}
        </Txt>
        {strings.keySetupSteps.map((step, i) => (
          <View key={i} style={styles.keyStep}>
            <Txt tone="muted" style={styles.keyStepNumber}>{`${i + 1}.`}</Txt>
            <Txt style={styles.fill}>{step}</Txt>
          </View>
        ))}
        <Txt variant="small" tone="muted">
          {strings.keySetupDebugOnly}
        </Txt>
      </ScrollView>
    </View>
  );
}

export function EmptyView({ text, glyph = 'document' }: { text: string; glyph?: GlyphName }) {
  const { palette } = useAgent44Ui();
  return (
    <View style={styles.center}>
      <Glyph name={glyph} size={28} color={palette.muted} />
      <Txt tone="muted" style={styles.centerText}>
        {text}
      </Txt>
    </View>
  );
}

export function TextButton({ label, onPress, disabled, glyph }: { label: string; onPress: () => void; disabled?: boolean; glyph?: GlyphName }) {
  const { palette } = useAgent44Ui();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={8}
      style={({ pressed }) => [styles.textButton, { opacity: pressed || disabled ? 0.5 : 1 }]}
    >
      {glyph ? <Glyph name={glyph} size={18} color={palette.brandText} /> : null}
      <Txt variant="label" tone="brand">
        {label}
      </Txt>
    </Pressable>
  );
}

/** The near-black "Send us a message" button. */
export function PrimaryButton({
  label,
  onPress,
  disabled,
  busy,
  glyph,
  glyphAtEnd,
  tone = 'strong',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  glyph?: GlyphName;
  /** The glyph after the label, at the button's end, with the label at its start ("Send us a message"). */
  glyphAtEnd?: boolean;
  tone?: 'strong' | 'brand';
}) {
  const { palette, fontFamily } = useAgent44Ui();
  const fill = tone === 'brand' ? palette.brandFill : palette.strong;
  const on = tone === 'brand' ? palette.onBrand : palette.onStrong;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      style={({ pressed }) => [styles.primary, { backgroundColor: fill, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }]}
    >
      {busy ? <ActivityIndicator color={on} /> : null}
      {!busy && glyph && !glyphAtEnd ? <Glyph name={glyph} size={18} color={on} /> : null}
      <Text maxFontSizeMultiplier={1.6} style={[styles.primaryText, glyphAtEnd && styles.primaryTextStart, { color: on }, fontFamily ? { fontFamily } : null]}>
        {label}
      </Text>
      {!busy && glyph && glyphAtEnd ? <Glyph name={glyph} size={18} color={on} /> : null}
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { palette } = useAgent44Ui();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.primary, { backgroundColor: palette.chip, opacity: pressed ? 0.8 : 1 }]}
    >
      <Txt variant="bodyStrong">{label}</Txt>
    </Pressable>
  );
}

/** A white card with a hairline border. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { palette } = useAgent44Ui();
  return <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }, style]}>{children}</View>;
}

/** A label over a card, like the messenger's sections. */
export function Section({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {label ? (
        <Txt variant="label" tone="muted" style={styles.sectionLabel} accessibilityRole="header">
          {label}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

/** A tappable row in a card: icon, title, subtitle, chevron. */
export function Row({
  title,
  subtitle,
  glyph,
  onPress,
  last,
  trailing,
  accessibilityLabel,
}: {
  title: string;
  subtitle?: string;
  glyph?: GlyphName;
  onPress?: () => void;
  last?: boolean;
  trailing?: ReactNode;
  accessibilityLabel?: string;
}) {
  const { palette } = useAgent44Ui();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.row,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.divider },
        pressed && { backgroundColor: palette.divider },
      ]}
    >
      {glyph ? <Glyph name={glyph} size={20} color={palette.brandText} style={styles.rowIcon} /> : null}
      <View style={styles.fill}>
        <Txt variant="bodyStrong" numberOfLines={2}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="small" tone="muted" numberOfLines={2} style={styles.rowSubtitle}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {trailing}
      {onPress ? <Glyph name="chevron" size={16} color={palette.muted} /> : null}
    </Pressable>
  );
}

/** An image, or the first letter of `name` on the brand colour. */
export function Avatar({ name, url, size = 32, borderColor }: { name: string; url?: string; size?: number; borderColor?: string }) {
  const { palette } = useAgent44Ui();
  const [failed, setFailed] = useState(false);
  const frame: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    overflow: 'hidden',
    backgroundColor: palette.brandFill,
    alignItems: 'center',
    justifyContent: 'center',
    ...(borderColor ? { borderWidth: 2, borderColor } : {}),
  };
  return (
    <View style={frame} accessibilityLabel={name} accessibilityRole="image">
      {url && !failed ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} onError={() => setFailed(true)} />
      ) : (
        <Text allowFontScaling={false} style={{ color: palette.onBrand, fontSize: size * 0.45, fontWeight: '700' }}>
          {(name.trim()[0] ?? '?').toUpperCase()}
        </Text>
      )}
    </View>
  );
}

/**
 * The workspace's logo, or its initial on the brand colour. While the settings or the logo are
 * still loading it's a pulsing placeholder, never a solid square, and the logo fades in (M12).
 */
export function LogoTile({ settings, size = 40 }: { settings?: MessengerSettings; size?: number }) {
  const { palette } = useAgent44Ui();
  const reduce = useReduceMotion();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const shown = useRef(new Animated.Value(motionSwitch.animate ? 0 : 1)).current;
  const name = settings?.name ?? '';
  const logo = settings?.logoUrl && !failed ? settings.logoUrl : undefined;
  const radius = size * 0.28;
  const onLoad = () => {
    setLoaded(true);
    if (!motionSwitch.animate) return shown.setValue(1);
    Animated.timing(shown, { toValue: 1, duration: reduce ? motion.micro : motion.short, easing: motion.enter, useNativeDriver: true }).start();
  };
  if (!settings) return <Skeleton color={palette.chip} width={size} height={size} radius={radius} />;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: logo ? undefined : palette.brandFill,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {logo ? (
        <>
          {loaded ? null : <Skeleton color={palette.chip} width={size} height={size} radius={radius} style={StyleSheet.absoluteFill} />}
          <Animated.Image
            source={{ uri: logo }}
            style={{ width: size, height: size, backgroundColor: palette.chip, opacity: shown }}
            onLoad={onLoad}
            onError={() => setFailed(true)}
          />
        </>
      ) : (
        <Text allowFontScaling={false} style={{ color: palette.onBrand, fontSize: size * 0.47, fontWeight: '700' }}>
          {(name.trim()[0] ?? 'a').toUpperCase()}
        </Text>
      )}
    </View>
  );
}

/** Up to three teammates' faces, overlapping. */
export function TeamAvatars({ settings, size = 32, border }: { settings: MessengerSettings; size?: number; border: string }) {
  return (
    <View style={styles.avatars}>
      {settings.team.slice(0, 3).map((m, i) => (
        <View key={`${m.name}-${i}`} style={i > 0 ? { marginStart: -size * 0.3 } : undefined}>
          <Avatar name={m.name} url={m.avatarUrl} size={size} borderColor={border} />
        </View>
      ))}
    </View>
  );
}

/** The faint brand wash at the top of the messenger and chat. */
export function BrandWash({ height = 360 }: { height?: number }) {
  const { palette } = useAgent44Ui();
  const bands = 12;
  return (
    <View pointerEvents="none" style={[styles.wash, { height }]}>
      {Array.from({ length: bands }, (_, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: palette.brandFill, opacity: (palette.dark ? 0.2 : 0.16) * (1 - i / bands) }} />
      ))}
    </View>
  );
}

// The SDK's own waving hand (assets/wave.svg, drawn to PNGs by scripts/wave_png.py), so
// it shows the same on every device whatever its emoji font.
const wave: ImageSourcePropType = require('./assets/wave.png');

/** The workspace's greeting as `plainGreeting`, with the waving hand after it when `greetingWaves`. */
export function Greeting({ greeting, variant, style }: { greeting: string; variant: Variant; style?: StyleProp<TextStyle> }) {
  const { strings } = useAgent44Ui();
  const size = variants[variant].lineHeight ?? 24;
  return (
    <Txt variant={variant} style={style} accessibilityRole="header">
      {plainGreeting(greeting, strings)}
      {greetingWaves(greeting) ? (
        <>
          {' '}
          <Image source={wave} style={{ width: size * 0.85, height: size * 0.85 }} accessibilityElementsHidden importantForAccessibility="no" />
        </>
      ) : null}
    </Txt>
  );
}

/** "Powered by agent44", a link to agent44.ai (`POWERED_BY_URL`) opened in the browser. */
export function PoweredBy() {
  const { strings, palette } = useAgent44Ui();
  return (
    <Pressable onPress={() => void openExternal(POWERED_BY_URL)} accessibilityRole="link" style={styles.powered} hitSlop={8}>
      <Txt variant="small" tone="muted">
        {strings.poweredBy}{' '}
      </Txt>
      <Txt variant="small" style={{ color: palette.dark ? '#6B95FF' : '#2F6BFF', fontWeight: '600' }}>
        agent44
      </Txt>
    </Pressable>
  );
}

/** A one-line note with a glyph, in the thread (the team will reply, closed…). */
export function SystemNote({ glyph, text }: { glyph: GlyphName; text: string }) {
  const { palette } = useAgent44Ui();
  return (
    <View style={styles.note} accessibilityLiveRegion="polite">
      <Glyph name={glyph} size={15} color={palette.muted} />
      <Txt variant="small" tone="muted" style={styles.noteText}>
        {text}
      </Txt>
    </View>
  );
}

/** Whether `error` means agent44 has nothing at that address (a 404). */
export const isNotFound = (error: unknown): boolean => error instanceof Agent44Error && error.isNotFound;

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  // A screen's content on a tablet: a centred column, not the phone layout stretched edge to edge.
  readable: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
  primaryTextStart: { flex: 1, textAlign: 'auto' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  skeleton: { flex: 1, paddingHorizontal: 16, paddingTop: 24, gap: 20 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  skeletonText: { flex: 1, gap: 8 },
  centerText: { textAlign: 'center' },
  keyClose: { flexDirection: 'row', justifyContent: 'flex-end', padding: 16 },
  keyBody: { padding: 28, gap: 8, maxWidth: 520 },
  keyStepsTitle: { marginTop: 12 },
  keyStep: { flexDirection: 'row', gap: 6 },
  keyStepNumber: { width: 20 },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 12, minHeight: 56 },
  topBarTitle: { flex: 1, alignItems: 'center' },
  topBarActions: { flexDirection: 'row', gap: 8, minWidth: 36, justifyContent: 'flex-end' },
  screenBody: { padding: 16, paddingBottom: 40, gap: 16 },
  textButton: { paddingVertical: 8, paddingHorizontal: 12, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  primary: {
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryText: { fontSize: 15, fontWeight: '600' },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  section: { gap: 8 },
  sectionLabel: { paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 12, minHeight: 52 },
  rowIcon: { alignSelf: 'flex-start', marginTop: 1 },
  rowSubtitle: { marginTop: 2 },
  avatars: { flexDirection: 'row' },
  wash: { position: 'absolute', left: 0, right: 0, top: 0 },
  powered: { flexDirection: 'row', justifyContent: 'center', paddingVertical: 12 },
  note: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 24 },
  noteText: { flexShrink: 1, textAlign: 'center' },
});

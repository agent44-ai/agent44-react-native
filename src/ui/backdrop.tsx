import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, I18nManager, Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import type { Palette } from '../theme/theme';

// White masks tinted with the brand colour (no SVG or gradient library), drawn by
// scripts/brand-backdrop.py for a 440pt box anchored at the top end corner.
const gradient: ImageSourcePropType = require('./assets/brand-gradient.png');
const dotImages: ImageSourcePropType[] = [
  require('./assets/brand-dots-0.png'),
  require('./assets/brand-dots-1.png'),
  require('./assets/brand-dots-2.png'),
  require('./assets/brand-dots-3.png'),
  require('./assets/brand-dots-4.png'),
  require('./assets/brand-dots-5.png'),
  require('./assets/brand-dots-6.png'),
  require('./assets/brand-dots-7.png'),
];

/** Each layer's twinkle: seconds per fade, and how far into its first fade it starts. The last layer stays still. */
const twinkles: ({ seconds: number; delay: number } | null)[] = [
  { seconds: 3.2, delay: 0.4 },
  { seconds: 4.1, delay: 2.3 },
  { seconds: 3.6, delay: 1.2 },
  { seconds: 4.6, delay: 3.1 },
  { seconds: 3.9, delay: 0.9 },
  { seconds: 5.0, delay: 2.7 },
  { seconds: 4.3, delay: 1.8 },
  null,
];

/** How faint a twinkling layer gets, as a share of its own opacity. */
const TWINKLE_LOW = 0.25;
const easeInOut = Easing.bezier(0.42, 0, 0.58, 1);

/** How tall the gradient and dots are: taller than the gradient's reach, so it fades out first. */
export const BACKDROP_HEIGHT = 440;

function TwinklingLayer({ source, color, beat, still }: { source: ImageSourcePropType; color: string; beat: { seconds: number; delay: number } | null; still: boolean }) {
  // 0 = full, 1 = faintest.
  const progress = useRef(new Animated.Value(beat ? easeInOut(beat.delay / beat.seconds) : 0)).current;
  useEffect(() => {
    if (!beat || still) {
      progress.setValue(0);
      return;
    }
    const ms = beat.seconds * 1000;
    // Opens mid-twinkle: finishes the first fade, then fades back and forth.
    const first = Animated.timing(progress, { toValue: 1, duration: ms - beat.delay * 1000, easing: easeInOut, useNativeDriver: true });
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, { toValue: 0, duration: ms, easing: easeInOut, useNativeDriver: true }),
        Animated.timing(progress, { toValue: 1, duration: ms, easing: easeInOut, useNativeDriver: true }),
      ]),
    );
    const all = Animated.sequence([first, loop]);
    all.start();
    return () => all.stop();
  }, [beat, still, progress]);
  const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [1, TWINKLE_LOW] });
  return <Animated.Image source={source} style={[styles.dots, { tintColor: color, opacity }]} />;
}

/**
 * The backdrop every SDK screen sits on, as on the messenger's home: the page colour, then
 * a soft wash of the brand colour and twinkling brand-coloured dots spreading from the top
 * end corner (the right, or the left in right-to-left layouts). Still with Reduce Motion.
 *
 * The same as the Flutter SDK's `BrandBackdrop`, `BrandGradient` and `BrandDots`
 * (lib/src/ui/messenger/messenger_style.dart): change both.
 */
export function BrandBackdrop({ palette, fill = true }: { palette: Palette; fill?: boolean }) {
  const [still, setStill] = useState(false);
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduce) => !cancelled && setStill(reduce),
      () => {},
    );
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, fill && { backgroundColor: palette.page }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.corner, I18nManager.isRTL && styles.flip]}>
        <Image source={gradient} style={[styles.gradient, { tintColor: palette.brand, opacity: palette.dark ? 0.24 : 0.2 }]} />
        {dotImages.map((source, i) => (
          <TwinklingLayer key={i} source={source} color={palette.brand} beat={twinkles[i] ?? null} still={still} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // At the top end corner; the masks are drawn for the right, so they're mirrored in right-to-left layouts.
  corner: { position: 'absolute', top: 0, end: 0, width: BACKDROP_HEIGHT, height: BACKDROP_HEIGHT },
  flip: { transform: [{ scaleX: -1 }] },
  gradient: { position: 'absolute', top: 0, width: BACKDROP_HEIGHT, height: BACKDROP_HEIGHT },
  dots: { position: 'absolute', top: 0, width: BACKDROP_HEIGHT, height: BACKDROP_HEIGHT },
});

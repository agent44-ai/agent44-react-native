import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { lerp, parseHex, toHex } from '../theme/color';

/**
 * agent44's AI agent as drawn everywhere (the Horizon character, agent44-nextjs
 * `components/horizon/`): a dark planet tinted from the brand colour with a lit rim and two
 * white eyes. Eyes always mean the AI agent: teammates keep their photo or initial.
 *
 * Proportions match the web and the other SDKs: an eye is 0.10 of the diameter wide (0.12
 * below 32), 1.85 times as tall, centres 2.9 eye widths apart, at 0.47 of the height (0.5
 * below 32). Without a gradient library the planet is two bands: the lit upper band over the
 * navy body. `scan` slides the eyes side to side every 1.8 s (the AI is answering); still
 * with Reduce Motion, and still otherwise, like the Flutter SDK.
 */
export function horizonPlanet(brandHex: string) {
  const brand = parseHex(brandHex) ?? { r: 47, g: 107, b: 255 };
  const mix = (hex: string, t: number) => toHex(lerp(brand, parseHex(hex)!, t));
  return { rim: mix('#FFFFFF', 0.3), lit: mix('#1B1A3E', 0.45), body: mix('#121129', 0.8) };
}

export function HorizonAvatar({
  brand,
  size = 22,
  scan = false,
  style,
}: {
  brand: string;
  size?: number;
  scan?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const small = size < 32;
  const planet = horizonPlanet(brand);
  const w = size * (small ? 0.12 : 0.1);
  const h = w * 1.85;
  const shift = useScan(scan, size * 0.05);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.planet,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: planet.body,
          borderColor: small ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.85)',
          borderWidth: Math.max(1, size * (small ? 0.035 : 0.018)),
        },
        style,
      ]}
    >
      <View style={[styles.band, { backgroundColor: planet.lit, height: size * 0.5, borderBottomLeftRadius: size, borderBottomRightRadius: size, top: -size * 0.12 }]} />
      <Animated.View
        style={[
          styles.eyes,
          { top: size * (small ? 0.5 : 0.47) - h / 2, gap: w * 1.9, transform: [{ translateX: shift }] },
        ]}
      >
        <View style={{ width: w, height: h, borderRadius: w / 2, backgroundColor: '#FFFFFF' }} />
        <View style={{ width: w, height: h, borderRadius: w / 2, backgroundColor: '#FFFFFF' }} />
      </Animated.View>
    </View>
  );
}

/** The launcher's eyes on the brand colour: [color], each a fifth of [size] wide. */
export function HorizonEyes({ color, size }: { color: string; size: number }) {
  const w = size * 0.19;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.row, { gap: w * 1.9 }]}>
      <View style={{ width: w, height: w * 1.85, borderRadius: w / 2, backgroundColor: color }} />
      <View style={{ width: w, height: w * 1.85, borderRadius: w / 2, backgroundColor: color }} />
    </View>
  );
}

function useScan(on: boolean, reach: number) {
  const value = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled?.().then(
      (reduce) => !cancelled && setStill(reduce),
      () => {},
    );
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setStill);
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);
  useEffect(() => {
    if (!on || still) {
      value.setValue(0);
      return;
    }
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: 450, easing: ease, useNativeDriver: true }),
        Animated.timing(value, { toValue: -1, duration: 900, easing: ease, useNativeDriver: true }),
        Animated.timing(value, { toValue: 0, duration: 450, easing: ease, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, still, value]);
  return value.interpolate({ inputRange: [-1, 1], outputRange: [-reach, reach] });
}

const styles = StyleSheet.create({
  planet: { overflow: 'hidden', alignItems: 'center' },
  band: { position: 'absolute', left: '-10%', right: '-10%', opacity: 0.9 },
  eyes: { position: 'absolute', flexDirection: 'row' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});

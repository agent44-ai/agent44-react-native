import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/**
 * The SDK's motion: the same tokens as every agent44 messenger (agent44-nextjs
 * `docs/sdk/motion.md`). Only opacity and transform move, always on the native driver. Under
 * Reduce Motion nothing moves or scales: entrances become a `micro` fade and loops stand still.
 */
export const motion = {
  micro: 120,
  short: 200,
  medium: 280,
  long: 340,
  exit: 240,
  /** Anything arriving: easeOutCubic. */
  enter: Easing.bezier(0.33, 1, 0.68, 1),
  /** Anything leaving: easeInCubic. */
  leave: Easing.bezier(0.32, 0, 0.67, 0),
  /** Loops: easeInOutCubic. */
  move: Easing.bezier(0.65, 0, 0.35, 1),
  /** A press coming back: stiffness 380, damping ratio 0.8, mass 1 (damping 2·0.8·√380). */
  spring: { stiffness: 380, damping: 2 * 0.8 * Math.sqrt(380), mass: 1 },
  chipStagger: 30,
  messageStagger: 40,
  maxStaggerSteps: 3,
  skeletonDelay: 300,
  typingLoop: 1200,
  scanLoop: 1800,
  blinkLoop: 5500,
  skeletonLoop: 1200,
} as const;

/**
 * Turns every animation the SDK runs by itself off (entrances, the typing dots, Ana's eyes,
 * skeletons), for tests that render the screens. On by default.
 */
export const motionSwitch = { animate: true };

let reduced = false;
const listeners = new Set<(reduce: boolean) => void>();
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  AccessibilityInfo.isReduceMotionEnabled?.().then(
    (r) => {
      reduced = r;
      listeners.forEach((l) => l(r));
    },
    () => {},
  );
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (r: boolean) => {
    reduced = r;
    listeners.forEach((l) => l(r));
  });
}

/** Whether the device asks for less motion (or motion is switched off), kept up to date. */
export function useReduceMotion(): boolean {
  watch();
  const [value, setValue] = useState(reduced);
  useEffect(() => {
    setValue(reduced);
    listeners.add(setValue);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value || !motionSwitch.animate;
}

export type EnterKind = 'message' | 'sent' | 'chip' | 'pop' | 'tab' | 'fade';

const ENTER: Record<EnterKind, { dy: number; scale: number }> = {
  message: { dy: 8, scale: 0.98 },
  sent: { dy: 12, scale: 1 },
  chip: { dy: 6, scale: 1 },
  pop: { dy: 0, scale: 0.96 },
  tab: { dy: 4, scale: 1 },
  fade: { dy: 0, scale: 1 },
};

/**
 * Plays an entrance on its children once, when first drawn with `animate` (later renders never
 * restart or cut it), and again whenever `replay` changes. A `micro` fade under Reduce Motion.
 */
export function Enter({
  children,
  kind = 'message',
  animate = true,
  delay = 0,
  replay,
  style,
}: {
  children: ReactNode;
  kind?: EnterKind;
  animate?: boolean;
  delay?: number;
  replay?: unknown;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReduceMotion();
  const play = animate && motionSwitch.animate;
  const t = useRef(new Animated.Value(play ? 0 : 1)).current;
  const first = useRef(true);
  useEffect(() => {
    const isFirst = first.current;
    first.current = false;
    if (isFirst ? !play : !motionSwitch.animate) return;
    t.setValue(0);
    const run = Animated.timing(t, {
      toValue: 1,
      duration: reduce ? motion.micro : motion.short,
      delay: reduce ? 0 : delay,
      easing: reduce ? Easing.linear : motion.enter,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
    // Only the first draw and `replay` start it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);
  const { dy, scale } = ENTER[kind];
  const transform = reduce
    ? []
    : [
        ...(dy ? [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) }] : []),
        ...(scale !== 1 ? [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [scale, 1] }) }] : []),
      ];
  return <Animated.View style={[style, { opacity: t, transform }]}>{children}</Animated.View>;
}

/**
 * A Pressable that presses in to `scale` under the finger and springs back on the settle
 * spring. Still under Reduce Motion.
 */
export function PressScale({
  scale = 0.94,
  style,
  wrapperStyle,
  children,
  ...props
}: PressableProps & { scale?: number; style?: StyleProp<ViewStyle>; wrapperStyle?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduce = useReduceMotion();
  const value = useRef(new Animated.Value(1)).current;
  const to = (v: number, down: boolean) => {
    if (reduce) return;
    (down
      ? Animated.timing(value, { toValue: v, duration: motion.micro, easing: motion.enter, useNativeDriver: true })
      : Animated.spring(value, { toValue: v, ...motion.spring, useNativeDriver: true })
    ).start();
  };
  return (
    <Animated.View style={[wrapperStyle, { transform: [{ scale: value }] }]}>
      <Pressable
        {...props}
        style={style}
        onPressIn={(e) => {
          to(scale, true);
          props.onPressIn?.(e);
        }}
        onPressOut={(e) => {
          to(1, false);
          props.onPressOut?.(e);
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/**
 * A loading block: nothing for 300 ms, so a quick load never flashes it, then a block that
 * pulses between full and half opacity every 1.2 s (still under Reduce Motion).
 */
export function Skeleton({ color, width, height = 12, radius = 6, style }: { color: string; width?: number | `${number}%`; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const shown = useRef(new Animated.Value(motionSwitch.animate ? 0 : 1)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!motionSwitch.animate) return;
    const show = Animated.timing(shown, { toValue: 1, duration: motion.short, delay: motion.skeletonDelay, easing: Easing.linear, useNativeDriver: true });
    show.start();
    if (reduce) return () => show.stop();
    const half = motion.skeletonLoop / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.5, duration: half, easing: motion.move, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: half, easing: motion.move, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      show.stop();
      loop.stop();
    };
  }, [reduce, shown, pulse]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: color, opacity: Animated.multiply(shown, pulse) }, style]}
    />
  );
}

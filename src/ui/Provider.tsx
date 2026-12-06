import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Dimensions, Easing, I18nManager, Keyboard, Modal, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Agent44, type Agent44Host } from '../agent44';
import type { InAppMessage, InAppMessageEvent } from '../models/engagement';
import type { Palette } from '../theme/theme';
import { Agent44UiContext, makeUi, useAgent44Configured, useAgent44KeyProblem, useAgent44Settings, usePalette, type Agent44Navigation } from './context';
import { Banner, InAppMessageView } from './engagement/InAppMessages';
import { BrandBackdrop } from './backdrop';
import { KeySetupView, styles as common } from './common';
import { motion, useReduceMotion } from './motion';
import { RouteScreen } from './Router';
import { routeRequest, type Agent44Route } from './routes';

interface StackItem {
  key: string;
  route: Agent44Route;
  request: string;
  resolve: () => void;
  closing?: boolean;
}

interface Overlay {
  key: string;
  message: InAppMessage;
  storeLink?: string;
  onEvent: (event: InAppMessageEvent) => void;
  resolve: () => void;
}

/**
 * Put this around your app (inside your own providers, outside your navigator). It shows
 * the SDK's screens over the app in a modal with their own small stack, the launch's
 * in-app message, and banners. Renders `children` unchanged.
 *
 * ```tsx
 * <Agent44Provider>
 *   <App />
 * </Agent44Provider>
 * ```
 */
export function Agent44Provider({ children }: { children: ReactNode }) {
  const configured = useAgent44Configured();
  // With a bad key the host still mounts, to show the screens that say so.
  const keyProblem = useAgent44KeyProblem();
  return (
    <SafeAreaProvider>
      <View style={styles.fill}>
        {children}
        {configured || keyProblem !== undefined ? <Host /> : null}
      </View>
    </SafeAreaProvider>
  );
}

let seq = 0;

function Host() {
  const settings = useAgent44Settings();
  const palette = usePalette(Agent44.theme, settings);
  const [stack, setStack] = useState<StackItem[]>([]);
  const [overlay, setOverlay] = useState<Overlay>();
  const [banner, setBanner] = useState<Overlay>();
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const insets = useSafeAreaInsets();

  const pop = (key?: string) => {
    setStack((list) => {
      const target = key ? list.find((i) => i.key === key) : [...list].reverse().find((i) => !i.closing);
      if (!target) return list;
      return list.map((i) => (i.key === target.key ? { ...i, closing: true } : i));
    });
  };

  const remove = (key: string) => {
    setStack((list) => {
      const item = list.find((i) => i.key === key);
      item?.resolve();
      return list.filter((i) => i.key !== key);
    });
  };

  useEffect(() => {
    const host: Agent44Host = {
      push: (route) =>
        new Promise<void>((resolve) => {
          // The screen underneath stays mounted: its text field would keep the keyboard up over the new one.
          Keyboard.dismiss();
          setStack((list) => [...list, { key: `s${++seq}`, route, request: routeRequest(route), resolve }]);
        }),
      topRequest: () => [...stackRef.current].reverse().find((i) => !i.closing)?.request,
      presentInAppMessage: (message, onEvent, storeLink) =>
        new Promise<void>((resolve) => {
          const item: Overlay = { key: `m${++seq}`, message, storeLink, onEvent, resolve };
          onEvent('shown');
          if (message.kind !== 'forceUpdate' && message.kind !== 'chat' && message.style === 'banner') setBanner(item);
          else setOverlay(item);
        }),
    };
    return Agent44.attachHost(host);
  }, []);

  // Close everything still open when the provider goes away.
  useEffect(
    () => () => {
      for (const item of stackRef.current) item.resolve();
    },
    [],
  );

  const closeOverlay = (o: Overlay) => {
    if (o.message.kind === 'forceUpdate') return; // only ends with the app
    setOverlay((current) => (current?.key === o.key ? undefined : current));
    o.resolve();
  };

  const visible = stack.length > 0 || overlay !== undefined;
  const topIndex = stack.length - 1;
  const navFor = (index: number, key: string): Agent44Navigation => ({
    push: (route) => Agent44.push(route),
    pop: () => pop(key),
    close: () => setStack((list) => list.map((i) => ({ ...i, closing: true }))),
    canGoBack: index > 0,
  });
  const overlayUi = useMemo(
    () => makeUi(navFor(stack.length, 'overlay'), palette, settings),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [palette, settings, stack.length],
  );

  return (
    <>
      {/* The status bar's text follows the SDK's palette while its screens are up (light on the dark
          palette, dark on the light one), and goes back to the app's when they close. */}
      {visible ? <StatusBar barStyle={palette.dark ? 'light-content' : 'dark-content'} animated /> : null}
      {banner ? (
        <Agent44UiContext.Provider value={overlayUi}>
          <Banner
            message={banner.message}
            onEvent={banner.onEvent}
            top={insets.top}
            close={() => {
              setBanner(undefined);
              banner.resolve();
            }}
          />
        </Agent44UiContext.Provider>
      ) : null}
      <Modal
        visible={visible}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        supportedOrientations={['portrait', 'landscape']}
        onRequestClose={() => {
          if (stackRef.current.some((i) => !i.closing)) pop();
          else if (overlay && overlay.message.dismissible) {
            overlay.onEvent('dismissed');
            closeOverlay(overlay);
          }
        }}
      >
        <SafeAreaProvider>
          <ModalBody>
            {overlay ? (
              <Agent44UiContext.Provider value={overlayUi}>
                <InAppMessageView message={overlay.message} storeLink={overlay.storeLink} onEvent={overlay.onEvent} close={() => closeOverlay(overlay)} />
              </Agent44UiContext.Provider>
            ) : null}
            {stack.map((item, index) => (
              <StackScreen
                key={item.key}
                item={item}
                pushed={index > 0}
                palette={palette}
                onClosed={() => remove(item.key)}
                active={index === topIndex && !item.closing && overlay === undefined}
                ui={makeUi(navFor(index, item.key), palette, settings)}
              />
            ))}
          </ModalBody>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

/** The modal's content inside the device's safe area. */
function ModalBody({ children }: { children: ReactNode }) {
  return <View style={styles.fill}>{children}</View>;
}

/**
 * One screen of the SDK's stack. The first comes up from the bottom edge over 340 ms and goes
 * back down over 240 ms (docs/sdk/motion.md, M1); screens pushed on it come in from the end edge
 * a third of the width while fading in, 280 ms, and leave the same way, 240 ms (M2). Under Reduce
 * Motion they fade.
 */
function StackScreen({
  item,
  pushed,
  ui,
  active,
  palette,
  onClosed,
}: {
  item: StackItem;
  pushed: boolean;
  ui: ReturnType<typeof makeUi>;
  active: boolean;
  palette: Palette;
  onClosed: () => void;
}) {
  const insets = useSafeAreaInsets();
  const keyProblem = useAgent44KeyProblem();
  const { width, height } = Dimensions.get('window');
  const reduceMotion = useReduceMotion();
  // 0 off screen, 1 in place.
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const run = Animated.timing(t, {
      toValue: 1,
      duration: reduceMotion ? motion.micro : pushed ? motion.medium : motion.long,
      easing: reduceMotion ? Easing.linear : motion.enter,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!item.closing) return;
    Animated.timing(t, {
      toValue: 0,
      duration: reduceMotion ? motion.micro : motion.exit,
      easing: reduceMotion ? Easing.linear : motion.leave,
      useNativeDriver: true,
    }).start(() => onClosed());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.closing]);

  const motionStyle = reduceMotion
    ? { opacity: t }
    : pushed
      ? {
          // Opaque by halfway (the first ~50 ms on the enter curve), so the screen below doesn't
          // show through the one coming in.
          opacity: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }),
          transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [(I18nManager.isRTL ? -width : width) / 3, 0] }) }],
        }
      : { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] };

  return (
    <Agent44UiContext.Provider value={ui}>
      <Animated.View
        style={[StyleSheet.absoluteFill, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }, motionStyle]}
        accessibilityViewIsModal={active}
        importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      >
        {/* Every screen sits on the brand backdrop; it fills the padding (the safe area) too. */}
        <BrandBackdrop palette={palette} />
        {/* agent44 refusing the key, even while the screen is up, turns it into the key screen. */}
        {keyProblem !== undefined ? (
          <KeySetupView problem={keyProblem} onClose={ui.nav.close} />
        ) : item.route.name === 'messenger' ? (
          // The messenger keeps its tab bar full width, and puts its pages in the column itself.
          <RouteScreen route={item.route} active={active} />
        ) : (
          <View style={common.readable}>
            <RouteScreen route={item.route} active={active} />
          </View>
        )}
      </Animated.View>
    </Agent44UiContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

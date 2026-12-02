import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, Modal, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Agent44, type Agent44Host } from '../agent44';
import type { InAppMessage, InAppMessageEvent } from '../models/engagement';
import type { Palette } from '../theme/theme';
import { Agent44UiContext, makeUi, useAgent44Configured, useAgent44KeyProblem, useAgent44Settings, usePalette, type Agent44Navigation } from './context';
import { Banner, InAppMessageView } from './engagement/InAppMessages';
import { BrandBackdrop } from './backdrop';
import { KeySetupView, styles as common } from './common';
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

function StackScreen({
  item,
  ui,
  active,
  palette,
  onClosed,
}: {
  item: StackItem;
  ui: ReturnType<typeof makeUi>;
  active: boolean;
  palette: Palette;
  onClosed: () => void;
}) {
  const insets = useSafeAreaInsets();
  const keyProblem = useAgent44KeyProblem();
  const height = Dimensions.get('window').height;
  const offset = useRef(new Animated.Value(height)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduce) => {
        if (cancelled) return;
        setReduceMotion(reduce);
        if (reduce) offset.setValue(0);
        else Animated.timing(offset, { toValue: 0, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      },
      () => offset.setValue(0),
    );
    return () => {
      cancelled = true;
    };
  }, [offset]);

  useEffect(() => {
    if (!item.closing) return;
    if (reduceMotion) {
      onClosed();
      return;
    }
    Animated.timing(offset, { toValue: height, duration: 240, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => onClosed());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.closing]);

  return (
    <Agent44UiContext.Provider value={ui}>
      <Animated.View
        style={[StyleSheet.absoluteFill, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right, transform: [{ translateY: offset }] }]}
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

import { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Agent44 } from '../agent44';
import { BrandBackdrop } from './backdrop';
import { KeySetupView, styles as common } from './common';
import { Agent44UiContext, makeUi, useAgent44Configured, useAgent44KeyProblem, useAgent44Settings, usePalette, type Agent44Navigation } from './context';
import { RouteScreen } from './Router';
import type { Agent44Route } from './routes';

export interface Agent44EmbedProps {
  /** The screen to show: `{ name: 'helpCenter' }`, `{ name: 'changelog' }`, `{ name: 'conversations' }`, `{ name: 'messenger' }`… */
  route: Agent44Route;
  /**
   * Whether the screen is on screen: pass false while the tab it sits in isn't focused, so
   * chats stop polling. Default true.
   */
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * An SDK screen inside the app's own layout, a tab for example, like the Flutter SDK's
 * `Agent44.embed`. It gets the SDK's theme and backdrop, and has no close button: it's
 * the app's to place. What it opens (an article, the chat) opens over the app as usual,
 * so `<Agent44Provider>` must still be mounted around the app.
 *
 * ```tsx
 * <Agent44Embed route={{ name: 'helpCenter' }} />
 * ```
 *
 * Draws nothing while the SDK is off, and the key setup screen when the key is refused.
 */
export function Agent44Embed({ route, active = true, style }: Agent44EmbedProps) {
  const configured = useAgent44Configured();
  const keyProblem = useAgent44KeyProblem();
  const settings = useAgent44Settings();
  const palette = usePalette(Agent44.theme, settings);
  const ui = useMemo(() => {
    const nav: Agent44Navigation = {
      push: (next) => Agent44.push(next),
      pop: () => undefined,
      close: () => undefined,
      canGoBack: false,
    };
    return makeUi(nav, palette, settings, true);
  }, [palette, settings]);
  if (!configured && keyProblem === undefined) return null;
  return (
    <SafeAreaProvider style={[styles.fill, style]}>
      <Agent44UiContext.Provider value={ui}>
        <View style={[styles.fill, { backgroundColor: palette.page }]}>
          <BrandBackdrop palette={palette} />
          {keyProblem !== undefined ? (
            <KeySetupView problem={keyProblem} />
          ) : route.name === 'messenger' ? (
            <RouteScreen route={route} active={active} />
          ) : (
            <View style={common.readable}>
              <RouteScreen route={route} active={active} />
            </View>
          )}
        </View>
      </Agent44UiContext.Provider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

import { useContext } from 'react';
import { StyleSheet, Text, useColorScheme, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { Agent44 } from '../../agent44';
import { makePalette, resolveBrand } from '../../theme/theme';
import { useAgent44Configured, useAgent44Settings, useAgent44UnreadCount, useObservable } from '../context';
import { HorizonEyes } from '../horizon';
import { Enter, PressScale } from '../motion';

export interface Agent44LauncherProps {
  /** Overrides the side set in agent44 (Settings › Messenger). */
  position?: 'left' | 'right';
  /** Distance from the bottom edge, above any navigation bar or taskbar the app draws behind. Default 24. */
  bottom?: number;
  /** What a tap opens: the chat (default) or the messenger. */
  opens?: 'chat' | 'messenger';
  style?: StyleProp<ViewStyle>;
}

/**
 * The round chat button for the corner of a screen: the AI agent's eyes on the brand colour, the unread count,
 * and a tap opens the chat. Hides while the SDK is off. Put it inside a screen whose
 * container fills the window (it's positioned absolutely).
 */
export function Agent44Launcher({ position, bottom = 24, opens = 'chat', style }: Agent44LauncherProps) {
  const configured = useAgent44Configured();
  const disabled = useObservable(Agent44.disabled);
  const settings = useAgent44Settings();
  const unread = useAgent44UnreadCount();
  const scheme = useColorScheme();
  // Clear of the navigation bar or taskbar when the app draws edge to edge (Android 15+, tablets'
  // taskbar): the app's SafeAreaProvider says how far; without one, the old 24pt from the edge.
  const inset = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  if (!configured || disabled) return null;
  const theme = Agent44.theme;
  const palette = makePalette(resolveBrand(theme, settings?.brandColor), theme.colorScheme ? theme.colorScheme === 'dark' : scheme === 'dark');
  const side = position ?? settings?.position ?? 'right';
  const label = unread > 0 ? `${Agent44.strings.chatWithUs}, ${Agent44.strings.unreadConversations.replace('{n}', `${unread}`)}` : Agent44.strings.chatWithUs;
  return (
    // Presses to 0.94 and springs back; the badge pops in on the settle spring (M13, M14).
    <PressScale
      onPress={() => void (opens === 'messenger' ? Agent44.showMessenger() : Agent44.openChat())}
      accessibilityRole="button"
      accessibilityLabel={label}
      wrapperStyle={[styles.position, { bottom: bottom + inset }, side === 'left' ? { left: 20 } : { right: 20 }, style]}
      style={[styles.launcher, { backgroundColor: palette.brandFill }]}
    >
      <HorizonEyes color={palette.onBrand} size={28} />
      {unread > 0 ? (
        <Enter kind="pop" style={styles.badge}>
          <Text allowFontScaling={false} style={styles.badgeText}>
            {unread > 9 ? '9+' : `${unread}`}
          </Text>
        </Enter>
      ) : null}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  position: { position: 'absolute' },
  launcher: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#E5484D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
});

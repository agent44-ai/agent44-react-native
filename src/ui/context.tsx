import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

import { Agent44, type AttachmentPicker } from '../agent44';
import type { Agent44Client } from '../client';
import { openContentLink } from '../core/links';
import type { Observable } from '../core/observable';
import { publicArticleId } from '../models/help';
import type { MessengerSettings } from '../models/messenger';
import { makePalette, resolveBrand, type Agent44ChatStyle, type Agent44Theme, type Palette } from '../theme/theme';
import { describeError } from './describe';
import type { Agent44Route } from './routes';
import type { Agent44Strings } from './strings';

export interface Agent44Navigation {
  push(route: Agent44Route): Promise<void>;
  /** Closes the screen on top. */
  pop(): void;
  /** Closes every SDK screen. */
  close(): void;
  /** Whether there's an SDK screen under this one (a back button, rather than close). */
  canGoBack: boolean;
}

export interface Agent44Ui {
  client: Agent44Client;
  strings: Agent44Strings;
  theme: Agent44Theme;
  settings?: MessengerSettings;
  palette: Palette;
  fontFamily?: string;
  chat: Required<Pick<Agent44ChatStyle, 'bubbleRadius' | 'tailRadius' | 'showTeamAvatars'>> & Agent44ChatStyle;
  nav: Agent44Navigation;
  pickAttachment?: AttachmentPicker;
  deepLinkSchemes: Set<string>;
  /** The app's way to ask for notification permission, for a message whose button does that. */
  requestPushPermission?: () => Promise<boolean>;
  /** A sentence for an error, safe to show. */
  describe(error: unknown): string;
  /** Opens a link from content: a help center article opens in the SDK, the rest outside (if allowed). */
  openLink(href: string): void;
  /** "Talk to the team": opens the chat. */
  contactTeam(): void;
  /** Shown inside the app's own layout (`Agent44Embed`): no close button. */
  embedded?: boolean;
}

export const Agent44UiContext = createContext<Agent44Ui | undefined>(undefined);

/** The SDK's screens' context. Only inside `<Agent44Provider>`'s screens. */
export function useAgent44Ui(): Agent44Ui {
  const ui = useContext(Agent44UiContext);
  if (!ui) throw new Error('agent44: this component must be shown by <Agent44Provider>.');
  return ui;
}

/** Follows an `Observable`'s value in a component. */
export function useObservable<T>(observable: Observable<T>): T {
  return useSyncExternalStore(
    (onChange) => observable.subscribe(onChange),
    () => observable.value,
    () => observable.value,
  );
}

/** The number of conversations with replies the user hasn't read; updates live. */
export function useAgent44UnreadCount(): number {
  return useObservable(Agent44.unreadCount);
}

/** The messenger's settings from the dashboard, once loaded. */
export function useAgent44Settings(): MessengerSettings | undefined {
  return useObservable(Agent44.settings);
}

/** Whether the SDK is configured (and re-renders when it is). */
export function useAgent44Configured(): boolean {
  useObservable(Agent44.configured);
  return Agent44.isConfigured;
}

/** What's wrong with the public SDK key, or undefined. */
export function useAgent44KeyProblem(): string | undefined {
  return useObservable(Agent44.keyProblem);
}

/** The light or dark palette for the SDK's screens. */
export function usePalette(theme: Agent44Theme, settings: MessengerSettings | undefined): Palette {
  const scheme = useColorScheme();
  const dark = theme.colorScheme ? theme.colorScheme === 'dark' : scheme === 'dark';
  return makePalette(resolveBrand(theme, settings?.brandColor), dark);
}

/** Builds the context the screens read. */
export function makeUi(nav: Agent44Navigation, palette: Palette, settings: MessengerSettings | undefined, embedded = false): Agent44Ui {
  const theme = Agent44.theme;
  const strings = Agent44.strings;
  const schemes = Agent44.deepLinkSchemes;
  return {
    // Read when used: with a bad key the screens that say so have no client.
    get client() {
      return Agent44.client;
    },
    strings,
    theme,
    settings,
    palette,
    fontFamily: theme.fontFamily,
    chat: { bubbleRadius: 20, tailRadius: 6, showTeamAvatars: true, ...(theme.chatStyle ?? {}) },
    nav,
    pickAttachment: Agent44.pickAttachment,
    deepLinkSchemes: schemes,
    requestPushPermission: Agent44.requestPushPermission,
    describe: (error) => describeError(error, strings),
    openLink: (href) => {
      const id = publicArticleId(href);
      if (id) {
        void nav.push({ name: 'article', articleId: id });
        return;
      }
      if (href.startsWith('#')) return;
      void openContentLink(href, schemes);
    },
    contactTeam: () => void nav.push({ name: 'chat' }),
    embedded,
  };
}

/** Re-renders every `ms` (relative times). */
export function useTicker(ms: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return tick;
}

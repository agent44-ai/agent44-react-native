import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, I18nManager, Image, PixelRatio, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Agent44 } from '../../agent44';
import type { Conversation } from '../../models/conversation';
import type { MediaResolver } from '../../models/doc';
import { noMedia, resolveMedia } from '../../models/doc';
import type { ChangelogEntry, Post } from '../../models/engagement';
import type { HelpArticleSummary } from '../../models/help';
import type { MessengerSettings } from '../../models/messenger';
import { Card, ErrorView, Greeting, LoadingView, LogoTile, NavButton, PoweredBy, PrimaryButton, Row, Section, Txt, styles as common } from '../common';
import { useAgent44Ui } from '../context';
import { Glyph, type GlyphName } from '../glyph';
import { ChangelogView, changelogSummary, firstImageSrc } from '../engagement/Changelog';
import { HelpCenterView } from '../help/HelpCenter';
import { format, shortTime } from '../strings';
import { TabLoadingContext } from '../tab-title';
import { Enter } from '../motion';
import { ConversationListView } from './ConversationList';

export type MessengerTab = 'home' | 'messages' | 'help' | 'updates';

interface Home {
  settings: MessengerSettings;
  conversations: Conversation[];
  featured: HelpArticleSummary[];
  posts: Post[];
  changelog: ChangelogEntry[];
  changelogMedia: MediaResolver;
}

const hasHelp = (h: Home) => h.settings.showHelp && h.settings.helpCenter !== undefined;
const tabsOf = (h: Home): MessengerTab[] => ['home', 'messages', ...(hasHelp(h) ? (['help'] as const) : []), ...(h.settings.showUpdates && h.changelog.length ? (['updates'] as const) : [])];

/**
 * The messenger: tabs for the home (greeting, the latest conversation, popular articles,
 * news and the newest update), the user's conversations, the help center and the
 * changelog. Help shows when the workspace has a help center, updates when the changelog has any.
 */
export function MessengerScreen({ initialTab = 'home', active = true }: { initialTab?: MessengerTab; active?: boolean }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const insets = useSafeAreaInsets();
  const [home, setHome] = useState<Home>();
  const [error, setError] = useState<unknown>();
  const [tab, setTab] = useState<MessengerTab>(initialTab);
  const [opened, setOpened] = useState<Set<MessengerTab>>(() => new Set([initialTab]));
  const [refreshing, setRefreshing] = useState(false);
  const [width, setWidth] = useState(() => Dimensions.get('window').width);
  const homeRef = useRef<Home | undefined>(undefined);
  homeRef.current = home;

  const load = useCallback(async () => {
    const client = ui.client;
    const settings = client.conversations.settings();
    const conversations = client.conversations.list();
    conversations.catch(() => undefined);
    const featured = settings
      .then((s) => (s.showHelp && s.helpCenter ? client.help.articles({ featured: true }) : []))
      .catch((): HelpArticleSummary[] => []);
    const posts = client.engagement
      .posts()
      .then((p) => p.posts)
      .catch((): Post[] => []);
    const changelog = client.engagement.changelog({ limit: 1 }).catch(() => undefined);
    try {
      const page = await changelog;
      const news = await posts;
      // For the dashboard's analytics: what the home puts on screen (once each per session).
      for (const p of news.slice(0, 3)) void client.engagement.trackPost(p.id, 'shown');
      if (page?.entries[0]) void client.engagement.trackChangelog(page.entries[0].id, 'shown');
      const next: Home = {
        settings: await settings,
        conversations: await conversations,
        featured: await featured,
        posts: news,
        changelog: page?.entries ?? homeRef.current?.changelog ?? [],
        changelogMedia: page?.media ?? homeRef.current?.changelogMedia ?? noMedia,
      };
      setHome(next);
      setError(undefined);
      Agent44.unreadCount.value = next.conversations.filter((c) => c.unread).length;
    } catch (e) {
      if (!homeRef.current) setError(e);
    }
  }, [ui.client]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => ui.client.identityChanges.subscribe(() => void load()), [ui.client, load]);

  const select = (next: MessengerTab) => {
    if (next === tab) return;
    setTab(next);
    setOpened((o) => new Set([...o, next]));
    if (next === 'home') void load();
  };

  const startConversation = () => void ui.nav.push({ name: 'newConversation' }).then(load);

  if (!home) {
    return (
      <View style={styles.fill}>
        <View style={styles.closeRow}>
          <NavButton />
        </View>
        {error !== undefined ? <ErrorView error={error} onRetry={() => void load()} /> : <LoadingView />}
      </View>
    );
  }

  const tabs = tabsOf(home);
  const current = tabs.includes(tab) ? tab : 'home';
  const unread = home.conversations.filter((c) => c.unread).length;

  const wide = width >= MESSENGER_RAIL_WIDTH;
  const pages = (
    <View style={wide ? styles.fill : common.readable}>
      {tabs.map((t) =>
        opened.has(t) || t === current ? (
          // Each time its tab is picked, the page fades in and rises 4 pt (docs/sdk/motion.md, M3).
          <Enter
            key={t}
            kind="tab"
            animate={false}
            replay={t === current}
            style={[wide && t !== 'home' ? styles.widePage : styles.fill, t !== current && styles.hidden]}
          >
          <View
            style={styles.fill}
            accessibilityElementsHidden={t !== current}
            importantForAccessibility={t === current ? 'auto' : 'no-hide-descendants'}
          >
            {t === 'home' ? (
              <HomeTab
                home={home}
                wide={wide}
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await load();
                  setRefreshing(false);
                }}
                onStart={startConversation}
                onReturn={() => void load()}
                onOpenUpdates={home.settings.showUpdates ? () => select('updates') : undefined}
              />
            ) : t === 'messages' ? (
              <TabPage title={strings.messengerTitle}>
                <ConversationListView active={active && current === 'messages'} />
              </TabPage>
            ) : t === 'help' ? (
              <TabPage title={strings.helpTitle}>
                <HelpCenterView showFeatured={false} />
              </TabPage>
            ) : (
              <TabPage title={strings.latestUpdates}>
                <ChangelogView />
              </TabPage>
            )}
          </View>
          </Enter>
        ) : null,
      )}
    </View>
  );
  const tabItems = tabs.map((t) => <TabItem key={t} tab={t} selected={t === current} unread={unread} rail={wide} onPress={() => select(t)} />);

  if (wide) {
    // Tablets: a navigation rail at the side and the pages beside it, as Flutter's messenger from 600pt.
    // The rail's colour runs on to the screen's edges: the host pads the screen by the insets.
    const side = I18nManager.isRTL ? insets.right : insets.left;
    return (
      <View style={[styles.fill, styles.row]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <ScrollView
          style={[
            styles.rail,
            { backgroundColor: palette.card, borderEndColor: palette.border, width: 88 + side, marginStart: -side, marginTop: -insets.top, marginBottom: -insets.bottom },
          ]}
          contentContainerStyle={[styles.railContent, { paddingStart: 8 + side, paddingTop: 20 + insets.top, paddingBottom: 16 + insets.bottom }]}
          accessibilityRole="tablist"
        >
          <LogoTile settings={home.settings} size={34} />
          <View style={styles.railTabs}>{tabItems}</View>
        </ScrollView>
        {pages}
      </View>
    );
  }
  return (
    <View style={styles.fill} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {pages}
      <View
        // Runs on under the home indicator in its own colour: the host pads the screen by the bottom inset.
        style={[styles.tabBar, { backgroundColor: palette.card, borderTopColor: palette.border, marginBottom: -insets.bottom, paddingBottom: 8 + insets.bottom }]}
        accessibilityRole="tablist"
      >
        {tabItems}
      </View>
    </View>
  );
}

/** From this width the messenger has a navigation rail at the side instead of the bar at the bottom, and the home two columns (Flutter's `messengerRailWidth`). */
export const MESSENGER_RAIL_WIDTH = 600;

/** A tab in the bottom bar, or on the tablet's rail: its icon (the messages tab's with the unread badge) and label. */
function TabItem({ tab, selected, unread, rail, onPress }: { tab: MessengerTab; selected: boolean; unread: number; rail: boolean; onPress: () => void }) {
  const { palette, strings } = useAgent44Ui();
  const [glyph, label] = tabInfo(tab, strings);
  const color = selected ? (rail ? palette.onBrandTint : palette.brandText) : palette.muted;
  const a11y = tab === 'messages' && unread > 0 ? `${label}, ${format.unreadConversations(strings, unread)}` : label;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={a11y}
      accessibilityState={{ selected }}
      style={rail ? [styles.railTab, selected && { backgroundColor: palette.brandTint }] : styles.tab}
    >
      <View>
        <Glyph name={glyph} size={22} color={color} />
        {tab === 'messages' && unread > 0 ? (
          <View style={[styles.badge, { backgroundColor: palette.danger }]}>
            {/* The count keeps its size, like the icon it sits on (and the platforms' own badges): grown with
                large text it spilled out of the pill. Screen readers get it from the tab's label. */}
            <Txt variant="tiny" allowFontScaling={false} style={styles.badgeText}>
              {unread > 9 ? '9+' : `${unread}`}
            </Txt>
          </View>
        ) : null}
      </View>
      <Txt variant="tiny" numberOfLines={1} style={{ color, fontWeight: selected || rail ? '600' : '400' }}>
        {label}
      </Txt>
    </Pressable>
  );
}

function tabInfo(tab: MessengerTab, strings: ReturnType<typeof useAgent44Ui>['strings']): [GlyphName, string] {
  switch (tab) {
    case 'home':
      return ['home', strings.homeTab];
    case 'messages':
      return ['chat', strings.messengerTitle];
    case 'help':
      return ['help', strings.helpTitle];
    case 'updates':
      return ['updates', strings.updatesTab];
  }
}

/** A messenger tab: its title bar, then its content, which hides the bar while it loads (`useTabLoading`). */
function TabPage({ title, children }: { title: string; children: ReactNode }) {
  const [loading, setLoading] = useState(false);
  return (
    <View style={styles.fill}>
      {loading ? null : (
        <View style={styles.tabHeader}>
          <Txt variant="title" accessibilityRole="header" style={styles.fill}>
            {title}
          </Txt>
          <NavButton />
        </View>
      )}
      <View style={styles.fill}>
        <TabLoadingContext.Provider value={setLoading}>{children}</TabLoadingContext.Provider>
      </View>
    </View>
  );
}

function HomeTab({
  home,
  refreshing,
  onRefresh,
  onStart,
  onReturn,
  onOpenUpdates,
  wide,
}: {
  home: Home;
  refreshing: boolean;
  onRefresh: () => void;
  onStart: () => void;
  onReturn: () => void;
  /** Left out while the Updates tab is switched off: Home then has no See all. */
  onOpenUpdates?: () => void;
  /** The tablet home: the name on top (the logo is on the rail), and two columns. */
  wide?: boolean;
}) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const s = home.settings;
  const status = s.aiAgentName && !s.teamOnline ? format.aiAnswersNow(strings, s.aiAgentName) : s.expectedReply;
  const available = s.teamOnline || !!s.aiAgentName;
  const recent = home.conversations.find((c) => c.unread) ?? home.conversations[0];
  const entry = home.changelog[0];

  const recentSection = recent ? (
    <Section key="recent" label={strings.recentMessage}>
      <Card>
        <Row
          glyph="chat"
          title={(recent.lastMessagePreview?.trim() || recent.subject) ?? strings.messengerTitle}
          subtitle={shortTime(recent.lastMessageAt, strings)}
          onPress={() => void ui.nav.push({ name: 'conversation', conversationId: recent.id }).then(onReturn)}
          trailing={recent.unread ? <View accessible accessibilityLabel={strings.unreadReply} style={[styles.dot, { backgroundColor: palette.brandFill }]} /> : undefined}
          last
        />
      </Card>
    </Section>
  ) : null;
  const articlesSection =
    hasHelp(home) && home.featured.length > 0 ? (
      <Section key="articles" label={strings.featured}>
        <Card>
          {home.featured.slice(0, 3).map((a, i, all) => (
            <Row
              key={a.id}
              glyph="document"
              title={a.title}
              onPress={() => void ui.nav.push({ name: 'article', articleId: a.id, title: a.title, url: a.url })}
              last={i === all.length - 1}
            />
          ))}
        </Card>
      </Section>
    ) : null;
  const newsSection =
    home.posts.length > 0 ? (
      <Section key="news" label={strings.latestNews}>
        <Card>
          {home.posts.slice(0, 3).map((p, i, all) => (
            <Row key={p.id} title={p.title} subtitle={p.excerpt} onPress={() => void ui.nav.push({ name: 'post', postId: p.id, title: p.title })} last={i === all.length - 1} />
          ))}
        </Card>
      </Section>
    ) : null;
  const updateSection = entry ? (
    <Section key="update" label={strings.latestUpdates}>
      <UpdateCard large={wide} entry={entry} media={home.changelogMedia} onPress={() => void ui.nav.push({ name: 'changelogEntry', entryId: entry.id, title: entry.title })} />
      {onOpenUpdates ? (
        <Pressable onPress={onOpenUpdates} accessibilityRole="button" style={styles.seeAll}>
          <Txt variant="label" tone="brand">
            {strings.seeAllConversations}
          </Txt>
        </Pressable>
      ) : null}
    </Section>
  ) : null;

  const start = <PrimaryButton label={strings.newConversation} glyph="send" glyphAtEnd onPress={onStart} />;
  const availability = status ? (
    <View style={styles.availability}>
      <View style={[styles.dot, { backgroundColor: available ? palette.success : palette.warning }]} />
      <Txt variant="small" tone="muted" style={styles.fill}>
        {status}
      </Txt>
    </View>
  ) : null;
  const greeting = (
    <View style={styles.greeting}>
      <Greeting greeting={s.greeting} variant="title" />
      <Txt variant="title" tone="muted">
        {strings.startCardTitle}
      </Txt>
    </View>
  );

  let body: ReactNode;
  if (wide) {
    // Conversations and news on the start side, help and updates on the end side (as Flutter's tablet home).
    const [first, second] = homeColumns([recentSection, newsSection], [articlesSection, updateSection]);
    body = (
      <>
        <View style={styles.brandRow}>
          <Txt variant="subheading" numberOfLines={1} style={styles.fill}>
            {s.name.trim()}
          </Txt>
          <NavButton />
        </View>
        {greeting}
        <View style={styles.columns}>
          <View style={styles.column}>
            {start}
            {availability}
          </View>
          <View style={styles.column} />
        </View>
        <View style={styles.columns}>
          <View style={styles.column}>{first}</View>
          <View style={styles.column}>{second}</View>
        </View>
      </>
    );
  } else {
    body = (
      <>
        <View style={styles.brandRow}>
          <LogoTile settings={s} size={44} />
          <Txt variant="subheading" numberOfLines={1} style={styles.fill}>
            {s.name.trim()}
          </Txt>
          <NavButton />
        </View>
        {greeting}
        {start}
        {availability}
        {recentSection}
        {articlesSection}
        {newsSection}
        {updateSection}
      </>
    );
  }
  return (
    <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />} contentContainerStyle={[styles.homeContent, wide && styles.homeWide]}>
      {body}
      <View style={styles.powered}>
        <PoweredBy />
      </View>
    </ScrollView>
  );
}

/**
 * The tablet home's two columns: `start` and `end` as given, or, when one would be empty,
 * the sections dealt out between the two so neither column stands alone.
 */
export function homeColumns<T>(start: (T | null)[], end: (T | null)[]): [T[], T[]] {
  const a = start.filter((x): x is T => x !== null);
  const b = end.filter((x): x is T => x !== null);
  if (a.length > 0 && b.length > 0) return [a, b];
  const all = [...a, ...b];
  return [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2 === 1)];
}

/**
 * The newest update on the home, as Flutter's card: its image (its main image, else the
 * first in its body) as a thumbnail beside the title and summary, or across the top when
 * `large` (the tablet home). An image that doesn't load takes no room.
 */
function UpdateCard({ entry, media, onPress, large }: { entry: ChangelogEntry; media: MediaResolver; onPress: () => void; large?: boolean }) {
  const { palette } = useAgent44Ui();
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const src = entry.image ?? firstImageSrc(entry.doc);
  const url = !src || failed ? undefined : large ? (width > 0 ? resolveMedia(media, src, width, PixelRatio.get()) : undefined) : resolveMedia(media, src, 64, PixelRatio.get());
  const showImage = !!src && !failed && (large ? width === 0 || !!url : !!url);
  const summary = changelogSummary(entry);
  const image = showImage ? (
    <View
      onLayout={large ? (e) => setWidth(e.nativeEvent.layout.width) : undefined}
      style={[large ? styles.updateHero : styles.updateThumb, { backgroundColor: palette.chip }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} /> : null}
    </View>
  ) : null;
  const text = (
    <View style={large ? styles.updateTextLarge : styles.fill}>
      <Txt variant="subheading" numberOfLines={large ? 2 : 1}>
        {entry.title}
      </Txt>
      {summary ? (
        <Txt variant="small" tone="muted" numberOfLines={3}>
          {summary}
        </Txt>
      ) : null}
    </View>
  );
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.update, large ? styles.updateLarge : styles.updateRow, { backgroundColor: palette.card, borderColor: palette.border }, pressed && { opacity: 0.85 }]}
    >
      {image}
      {text}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  update: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  updateRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12 },
  updateLarge: { padding: 10 },
  updateThumb: { width: 64, height: 64, borderRadius: 12, overflow: 'hidden' },
  updateHero: { width: '100%', aspectRatio: 2.1, borderRadius: 12, overflow: 'hidden' },
  updateTextLarge: { paddingHorizontal: 4, paddingTop: 12, paddingBottom: 6, gap: 2 },
  hidden: { display: 'none' },
  closeRow: { flexDirection: 'row', justifyContent: 'flex-end', padding: 16 },
  homeContent: { padding: 20, paddingTop: 16, gap: 20, flexGrow: 1 },
  homeWide: { paddingHorizontal: 32, paddingTop: 28, width: '100%', maxWidth: 960, alignSelf: 'center' },
  // The other tabs beside the rail: the home's column and gutters (32, less the pages' own 20), so the close button stays put between tabs.
  widePage: { flex: 1, width: '100%', maxWidth: 960, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 12 },
  columns: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  column: { flex: 1, gap: 20 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  greeting: { marginTop: 12, gap: 2 },
  availability: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  seeAll: { alignSelf: 'flex-end', paddingVertical: 4, paddingHorizontal: 4 },
  powered: { flex: 1, justifyContent: 'flex-end', paddingTop: 12 },
  row: { flexDirection: 'row' },
  rail: { flexGrow: 0, flexShrink: 0, borderEndWidth: StyleSheet.hairlineWidth },
  railContent: { alignItems: 'center', paddingEnd: 8 },
  railTabs: { marginTop: 24, gap: 6 },
  // At least 58 high; large text makes it taller.
  railTab: { width: 72, minHeight: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 4 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingBottom: 8 },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4, minHeight: 48 },
  tabHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, gap: 12 },
  badge: { position: 'absolute', top: -4, end: -10, minWidth: 16, minHeight: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  badgeText: { color: '#fff', fontWeight: '700', fontSize: 10, lineHeight: 12 },
});

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, PixelRatio, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { nodeAttr, resolveMedia, type Doc, type DocNode, type MediaResolver } from '../../models/doc';
import type { ChangelogEntry, Post } from '../../models/engagement';
import { Card, EmptyView, ErrorView, LoadingView, PoweredBy, Screen, TextButton, Txt } from '../common';
import { useAgent44Ui } from '../context';
import { useTabLoading } from '../tab-title';
import { DocView } from '../DocView';
import { format, shortTime } from '../strings';

/** Labels ("New", "Improved", "Fixed") as pills: "New" in the brand colour, the others grey. */
export function Labels({ labels }: { labels: string[] }) {
  const { palette, strings } = useAgent44Ui();
  if (labels.length === 0) return null;
  return (
    <View style={styles.labels}>
      {labels.map((l) => (
        <View key={l} style={[styles.pill, { backgroundColor: l === 'new' ? palette.brandTint : palette.chip }]}>
          <Txt variant="label" style={{ color: l === 'new' ? palette.onBrandTint : palette.text }}>
            {format.changelogLabel(strings, l)}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** An update's or post's main image, above its title: 16:9, rounded, sized to its width. */
export function MainImage({ src, media }: { src: string; media: MediaResolver }) {
  const { palette } = useAgent44Ui();
  const [width, setWidth] = useState(0);
  const [failed, setFailed] = useState(false);
  const url = width > 0 ? resolveMedia(media, src, width, PixelRatio.get()) : undefined;
  // No empty 16:9 box: an image that doesn't load, or that the SDK can't address, takes no room.
  if (failed || (width > 0 && !url)) return null;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      // Beside the messenger's rail 16:9 across the column would fill the screen.
      style={[styles.mainImage, width > 640 ? styles.mainImageWide : styles.mainImageRatio, { backgroundColor: palette.chip }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {url ? <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(true)} /> : null}
    </View>
  );
}

function EntryCard({ entry, media }: { entry: ChangelogEntry; media: MediaResolver }) {
  const { strings } = useAgent44Ui();
  return (
    <Card style={styles.entry}>
      {entry.image ? <MainImage src={entry.image} media={media} /> : null}
      <Labels labels={entry.labels} />
      <Txt variant="heading" accessibilityRole="header">
        {entry.title}
      </Txt>
      <Txt variant="small" tone="muted">
        {[entry.version ? format.version(strings, entry.version) : undefined, shortTime(entry.publishedAt, strings)].filter(Boolean).join(' · ')}
      </Txt>
      {entry.doc ? <DocView doc={entry.doc} media={media} /> : entry.excerpt ? <Txt>{entry.excerpt}</Txt> : null}
    </Card>
  );
}

/** An update's excerpt, else the start of its body. */
export function changelogSummary(entry: ChangelogEntry): string {
  const excerpt = entry.excerpt?.trim() ?? '';
  if (excerpt) return excerpt;
  const parts: string[] = [];
  const walk = (nodes: DocNode[]) => {
    for (const n of nodes) {
      if (n.text) parts.push(n.text);
      walk(n.content);
      if (n.type === 'paragraph' || n.type === 'heading') parts.push(' ');
    }
  };
  walk(entry.doc?.content ?? []);
  const text = parts.join('').replace(/\s+/g, ' ').trim();
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

/** The `src` of the first image in `doc`, if any. */
export function firstImageSrc(doc: Doc | undefined): string | undefined {
  const find = (nodes: DocNode[]): string | undefined => {
    for (const n of nodes) {
      const src = n.type === 'image' ? nodeAttr(n, 'src') : undefined;
      if (src) return src;
      const inner = find(n.content);
      if (inner) return inner;
    }
    return undefined;
  };
  return doc ? find(doc.content) : undefined;
}

/**
 * The newest update, at the top of the changelog: its main image (else its first image),
 * labels and date, title and a two-line summary, on the page with no card around it.
 */
function FeaturedEntry({ entry, media, onPress }: { entry: ChangelogEntry; media: MediaResolver; onPress: () => void }) {
  const { strings } = useAgent44Ui();
  const src = entry.image ?? firstImageSrc(entry.doc);
  const summary = changelogSummary(entry);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.featured, pressed && styles.pressed]}>
      {src ? <MainImage src={src} media={media} /> : null}
      <View style={styles.meta}>
        <Labels labels={entry.labels} />
        <Txt variant="small" tone="muted">
          {[entry.version ? format.version(strings, entry.version) : undefined, shortTime(entry.publishedAt, strings)].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      <Txt variant="subheading" style={styles.featuredTitle} accessibilityRole="header">
        {entry.title}
      </Txt>
      {summary ? (
        <Txt tone="muted" numberOfLines={2}>
          {summary}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** An update in the "Earlier" list: its title on one line and its date at the end. */
function EarlierRow({ entry, onPress }: { entry: ChangelogEntry; onPress: () => void }) {
  const { palette, strings } = useAgent44Ui();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.earlier, pressed && { backgroundColor: palette.chip }]}>
      <Txt variant="bodyStrong" numberOfLines={1} style={styles.fill}>
        {entry.title}
      </Txt>
      <Txt variant="small" tone="muted">
        {shortTime(entry.publishedAt, strings)}
      </Txt>
    </Pressable>
  );
}

/** The changelog: the newest update large, the earlier ones listed under it, with "Load more". Each opens its own screen. */
export function ChangelogView() {
  const ui = useAgent44Ui();
  const [entries, setEntries] = useState<ChangelogEntry[]>();
  const [media, setMedia] = useState<MediaResolver>({});
  const [next, setNext] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [more, setMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const page = await ui.client.engagement.changelog();
      setEntries(page.entries);
      setMedia(page.media);
      setNext(page.nextBefore);
      setError(undefined);
      setMoreError(undefined);
      for (const e of page.entries) void ui.client.engagement.trackChangelog(e.id, 'shown');
    } catch (e) {
      setError(e);
    }
  }, [ui.client]);

  useEffect(() => {
    void load();
  }, [load]);

  /** The next page, asked for as the end of the list scrolls near (or by Try again after a failure). */
  const loadMore = async () => {
    if (!next || more) return;
    setMore(true);
    setMoreError(undefined);
    try {
      const page = await ui.client.engagement.changelog({ before: next });
      setEntries((list) => [...(list ?? []), ...page.entries.filter((e) => !list?.some((x) => x.id === e.id))]);
      setNext(page.nextBefore);
      for (const e of page.entries) void ui.client.engagement.trackChangelog(e.id, 'shown');
    } catch (e) {
      setMoreError(e);
    } finally {
      setMore(false);
    }
  };

  useTabLoading(!entries && error === undefined);
  if (!entries) return error !== undefined ? <ErrorView error={error} onRetry={() => void load()} /> : <LoadingView />;
  const open = (entry: ChangelogEntry) =>
    void ui.nav.push({
      name: 'changelogEntry',
      entryId: entry.id,
      title: entry.title,
    });
  const [latest, ...earlier] = entries;
  return (
    <FlatList
      data={earlier}
      keyExtractor={(e) => e.id}
      contentContainerStyle={entries.length ? styles.list : styles.empty}
      ListHeaderComponent={
        latest ? (
          <View>
            <FeaturedEntry entry={latest} media={media} onPress={() => open(latest)} />
            {earlier.length ? (
              <Txt variant="label" tone="muted" style={styles.earlierLabel} accessibilityRole="header">
                {ui.strings.earlier}
              </Txt>
            ) : null}
          </View>
        ) : null
      }
      renderItem={({ item }) => <EarlierRow entry={item} onPress={() => open(item)} />}
      ListEmptyComponent={latest ? null : <EmptyView text={ui.strings.changelogEmpty} glyph="updates" />}
      onEndReached={() => {
        if (moreError === undefined) void loadMore();
      }}
      onEndReachedThreshold={0.5}
      ListFooterComponent={
        <View>
          {moreError !== undefined && !more ? (
            <View style={styles.footer}>
              <Txt tone="muted" style={styles.moreError} accessibilityLiveRegion="polite">
                {ui.describe(moreError)}
              </Txt>
              <TextButton label={ui.strings.retry} onPress={() => void loadMore()} />
            </View>
          ) : next ? (
            <ActivityIndicator color={ui.palette.muted} style={styles.footer} accessibilityLabel={ui.strings.loadMore} />
          ) : null}
          {entries.length ? (
            <View style={styles.powered}>
              <PoweredBy />
            </View>
          ) : null}
        </View>
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    />
  );
}

export function ChangelogScreen() {
  const { strings } = useAgent44Ui();
  return (
    <Screen title={strings.changelogTitle} scroll={false}>
      <ChangelogView />
    </Screen>
  );
}

/** One changelog update. */
export function ChangelogEntryScreen({ entryId, title }: { entryId: string; title?: string }) {
  const ui = useAgent44Ui();
  const [data, setData] = useState<{ entry: ChangelogEntry; media: MediaResolver }>();
  const [error, setError] = useState<unknown>();
  const load = useCallback(() => {
    setError(undefined);
    ui.client.engagement.changelogEntry(entryId).then((result) => {
      setData(result);
      void ui.client.engagement.trackChangelog(entryId, 'shown');
      void ui.client.engagement.trackChangelog(entryId, 'clicked');
    }, setError);
  }, [ui.client, entryId]);
  useEffect(load, [load]);
  return (
    <Screen title={data?.entry.title ?? title}>
      {data ? <EntryCard entry={data.entry} media={data.media} /> : error !== undefined ? <ErrorView error={error} onRetry={load} /> : <LoadingView />}
    </Screen>
  );
}

/** One post from the messenger's news. */
export function PostScreen({ postId, title }: { postId: string; title?: string }) {
  const ui = useAgent44Ui();
  const [data, setData] = useState<{ post: Post; media: MediaResolver }>();
  const [error, setError] = useState<unknown>();
  const load = useCallback(() => {
    setError(undefined);
    ui.client.engagement.post(postId).then((result) => {
      setData(result);
      void ui.client.engagement.trackPost(postId, 'shown');
      void ui.client.engagement.trackPost(postId, 'clicked');
    }, setError);
  }, [ui.client, postId]);
  useEffect(load, [load]);
  return (
    <Screen title={data?.post.title ?? title}>
      {data ? (
        <Card style={styles.entry}>
          {data.post.image ? <MainImage src={data.post.image} media={data.media} /> : null}
          <Txt variant="heading" accessibilityRole="header">
            {data.post.title}
          </Txt>
          <Txt variant="small" tone="muted">
            {shortTime(data.post.publishedAt, ui.strings)}
          </Txt>
          {data.post.doc ? <DocView doc={data.post.doc} media={data.media} /> : data.post.excerpt ? <Txt>{data.post.excerpt}</Txt> : null}
        </Card>
      ) : error !== undefined ? (
        <ErrorView error={error} onRetry={load} />
      ) : (
        <LoadingView />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  powered: { paddingTop: 12 },
  list: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 },
  fill: { flex: 1 },
  featured: { gap: 8, borderRadius: 16 },
  pressed: { opacity: 0.7 },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  featuredTitle: { fontSize: 18, lineHeight: 24 },
  earlierLabel: { marginTop: 28, marginBottom: 4 },
  earlier: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginHorizontal: -10,
    borderRadius: 12,
  },
  footer: { marginTop: 16, alignItems: 'center', gap: 8 },
  moreError: { textAlign: 'center' },
  empty: { flexGrow: 1 },
  entry: { padding: 16, gap: 10 },
  mainImage: { borderRadius: 12, overflow: 'hidden' },
  mainImageRatio: { aspectRatio: 16 / 9 },
  mainImageWide: { height: 340 },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
});

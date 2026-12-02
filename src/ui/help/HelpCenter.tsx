import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import type { HelpArticleSummary, HelpCenterInfo, HelpCollection } from '../../models/help';
import { Card, EmptyView, ErrorView, LoadingView, PoweredBy, PrimaryButton, Row, Screen, Section, Txt } from '../common';
import { useAgent44Ui } from '../context';
import { useTabLoading } from '../tab-title';
import { Glyph } from '../glyph';
import { format } from '../strings';

interface HelpHome {
  info: HelpCenterInfo;
  tabId?: string;
  collections: HelpCollection[];
  featured: HelpArticleSummary[];
  uncollected: HelpArticleSummary[];
}

/** The help center: search, Ask AI, tabs, collections and articles, and "Talk to the team". */
export function HelpCenterView({ tabId: initialTab, showFeatured = true }: { tabId?: string; showFeatured?: boolean }) {
  const ui = useAgent44Ui();
  const { strings, palette } = ui;
  const [tabId, setTabId] = useState(initialTab);
  const [home, setHome] = useState<HelpHome | null>();
  const [error, setError] = useState<unknown>();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (tab: string | undefined) => {
      const help = ui.client.help;
      try {
        const info = await help.info();
        if (!info) {
          setHome(null);
          return;
        }
        const selected = tab ?? info.tabs[0]?.id;
        const [collections, featured, articles] = await Promise.all([
          help.collections(selected),
          showFeatured ? help.articles({ tabId: selected, featured: true }) : Promise.resolve([] as HelpArticleSummary[]),
          help.articles({ tabId: selected }),
        ]);
        setHome({ info, tabId: selected, collections, featured, uncollected: articles.filter((a) => a.collectionId === undefined) });
        setError(undefined);
      } catch (e) {
        setError(e);
      }
    },
    [ui.client, showFeatured],
  );

  useEffect(() => {
    void load(tabId);
  }, [load, tabId]);

  useTabLoading(home === undefined && error === undefined);
  if (home === undefined) return error !== undefined ? <ErrorView error={error} onRetry={() => void load(tabId)} /> : <LoadingView />;
  if (home === null) return <EmptyView text={strings.noResults} />;
  const topLevel = home.collections.filter((c) => c.parentId === undefined);
  const info = home.info;
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load(tabId);
            setRefreshing(false);
          }}
        />
      }
    >
      <Pressable
        onPress={() => void ui.nav.push({ name: 'helpSearch' })}
        accessibilityRole="search"
        accessibilityLabel={info.searchPlaceholder}
        style={[styles.search, { backgroundColor: palette.card }]}
      >
        <Glyph name="search" size={18} color={palette.muted} />
        <Txt tone="muted">{info.searchPlaceholder}</Txt>
      </Pressable>
      {info.tabs.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
          {info.tabs.map((t) => {
            const selected = t.id === home.tabId;
            return (
              <Pressable
                key={t.id}
                onPress={() => setTabId(t.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                // 36 high on screen, 44 to tap.
                hitSlop={{ top: 4, bottom: 4 }}
                style={[styles.tab, { backgroundColor: selected ? palette.strong : palette.card }]}
              >
                <Txt variant="body" tone={selected ? 'onStrong' : 'muted'} style={styles.tabText}>
                  {t.name}
                </Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {home.featured.length > 0 ? (
        <Section label={strings.featured}>
          <ArticleCard articles={home.featured} />
        </Section>
      ) : null}
      {topLevel.length > 0 ? (
        <View>
          {topLevel.map((c) => (
            <CollectionRow
              key={c.id}
              collection={c}
              onPress={() =>
                void ui.nav.push({
                  name: 'collection',
                  collectionId: c.id,
                  title: c.name,
                  tabId: home.tabId,
                })
              }
            />
          ))}
        </View>
      ) : null}
      {home.uncollected.length > 0 ? (
        <Section label={strings.articles}>
          <ArticleList articles={home.uncollected} />
        </Section>
      ) : null}
      {topLevel.length === 0 && home.uncollected.length === 0 && home.featured.length === 0 ? <EmptyView text={strings.noResults} /> : null}
      <Section label={strings.cantFindIt}>
        <PrimaryButton
          label={strings.contactTeam}
          glyph="chat"
          onPress={() => {
            void ui.client.help.trackContactClick();
            ui.contactTeam();
          }}
        />
      </Section>
      <View style={styles.powered}>
        <PoweredBy />
      </View>
    </ScrollView>
  );
}

/** Articles in a card, each opening its page. */
export function ArticleCard({ articles }: { articles: HelpArticleSummary[] }) {
  const ui = useAgent44Ui();
  return (
    <Card>
      {articles.map((a, i) => (
        <Row
          key={a.id}
          glyph="document"
          title={a.title}
          subtitle={a.excerpt}
          onPress={() =>
            void ui.nav.push({
              name: 'article',
              articleId: a.id,
              title: a.title,
              url: a.url,
            })
          }
          last={i === articles.length - 1}
        />
      ))}
    </Card>
  );
}

/** A collection on the page, with no card around it: its name, description and article count, and a chevron. */
function CollectionRow({ collection, onPress }: { collection: HelpCollection; onPress: () => void }) {
  const { palette, strings } = useAgent44Ui();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.listRow, styles.collection, pressed && { backgroundColor: palette.chip }]}
    >
      <View style={styles.fill}>
        <Txt variant="subheading" style={styles.collectionName}>
          {collection.name}
        </Txt>
        {collection.description ? (
          <Txt tone="muted" numberOfLines={3} style={styles.collectionText}>
            {collection.description}
          </Txt>
        ) : null}
        <Txt variant="small" tone="muted" style={styles.collectionCount}>
          {format.articleCount(strings, collection.articleCount)}
        </Txt>
      </View>
      <Glyph name="chevron" size={16} color={palette.muted} />
    </Pressable>
  );
}

/** Articles as rows on the page, with no card around them, each opening its page. */
export function ArticleList({ articles }: { articles: HelpArticleSummary[] }) {
  const ui = useAgent44Ui();
  return (
    <View>
      {articles.map((a) => (
        <Pressable
          key={a.id}
          onPress={() =>
            void ui.nav.push({
              name: 'article',
              articleId: a.id,
              title: a.title,
              url: a.url,
            })
          }
          accessibilityRole="button"
          style={({ pressed }) => [styles.listRow, styles.article, pressed && { backgroundColor: ui.palette.chip }]}
        >
          <Glyph name="document" size={18} color={ui.palette.muted} />
          <Txt variant="bodyStrong" numberOfLines={2} style={styles.fill}>
            {a.title}
          </Txt>
          <Glyph name="chevron" size={16} color={ui.palette.muted} />
        </Pressable>
      ))}
    </View>
  );
}

export function HelpCenterScreen({ tabId }: { tabId?: string }) {
  const { strings } = useAgent44Ui();
  return (
    <Screen title={strings.helpTitle} scroll={false}>
      <HelpCenterView tabId={tabId} />
    </Screen>
  );
}

/** A collection: its sub-collections, then its articles. */
export function CollectionScreen({ collectionId, title, tabId }: { collectionId: string; title?: string; tabId?: string }) {
  const ui = useAgent44Ui();
  const { strings } = ui;
  const [data, setData] = useState<{
    all: HelpCollection[];
    articles: HelpArticleSummary[];
  }>();
  const [error, setError] = useState<unknown>();
  const load = useCallback(async () => {
    try {
      const [all, articles] = await Promise.all([ui.client.help.collections(tabId), ui.client.help.articles({ collectionId })]);
      setData({ all, articles });
      setError(undefined);
    } catch (e) {
      setError(e);
    }
  }, [ui.client, collectionId, tabId]);
  useEffect(() => {
    void load();
  }, [load]);
  const collection = data?.all.find((c) => c.id === collectionId);
  const children = data?.all.filter((c) => c.parentId === collectionId) ?? [];
  return (
    <Screen title={collection?.name ?? title} scroll={false}>
      {!data ? (
        error !== undefined ? (
          <ErrorView error={error} onRetry={() => void load()} />
        ) : (
          <LoadingView />
        )
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {collection?.description ? <Txt tone="muted">{collection.description}</Txt> : null}
          {children.length > 0 ? (
            <View>
              {children.map((c) => (
                <CollectionRow
                  key={c.id}
                  collection={c}
                  onPress={() =>
                    void ui.nav.push({
                      name: 'collection',
                      collectionId: c.id,
                      title: c.name,
                      tabId,
                    })
                  }
                />
              ))}
            </View>
          ) : null}
          {data.articles.length > 0 ? (
            <Section label={strings.articles}>
              <ArticleList articles={data.articles} />
            </Section>
          ) : null}
          {data.articles.length === 0 && children.length === 0 ? <EmptyView text={strings.noResults} /> : null}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  powered: { paddingTop: 12 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
    gap: 18,
  },
  fill: { flex: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 999,
    paddingHorizontal: 20,
    minHeight: 52,
  },
  // The vertical padding keeps the pills' taller tap area inside the scroll view.
  tabs: { gap: 8, paddingVertical: 4 },
  tab: {
    borderRadius: 999,
    paddingHorizontal: 14,
    minHeight: 36,
    justifyContent: 'center',
  },
  tabText: { fontSize: 14, fontWeight: '500' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: -10,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  collection: { paddingVertical: 14 },
  collectionName: { fontSize: 16, lineHeight: 22 },
  collectionText: { marginTop: 4 },
  collectionCount: { marginTop: 6 },
  article: { minHeight: 44, paddingVertical: 10 },
});

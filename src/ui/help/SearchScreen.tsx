import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import type { HelpArticleSummary } from '../../models/help';
import { EmptyView, ErrorView, KeyboardAware, NavButton, PrimaryButton, Row, Txt } from '../common';
import { useAgent44Ui } from '../context';
import { Glyph } from '../glyph';

/** Search help: results as you type (from 2 characters), with Ask AI and "Talk to the team" when nothing fits. */
export function HelpSearchScreen({ query: initialQuery = '', returnToChat }: { query?: string; returnToChat?: boolean }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<HelpArticleSummary[]>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);
  const [aiAnswers, setAiAnswers] = useState(false);
  // Goes up on "Try again": the same words are searched again.
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    ui.client.help.info().then(
      (info) => setAiAnswers(!!info?.aiAnswers),
      () => undefined,
    );
  }, [ui.client]);

  useEffect(() => {
    const q = query.trim();
    const run = ++generation.current;
    if (q.length < 2) {
      setResults(undefined);
      setError(undefined);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const found = await ui.client.help.search(q);
        if (run !== generation.current) return;
        setResults(found);
        setError(undefined);
      } catch (e) {
        if (run === generation.current) setError(e);
      } finally {
        if (run === generation.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, attempt, ui.client]);

  const contact = () => {
    void ui.client.help.trackContactClick();
    if (returnToChat) ui.nav.pop();
    else ui.contactTeam();
  };

  return (
    <View style={styles.fill}>
      <View style={styles.bar}>
        <NavButton />
        <View style={[styles.field, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Glyph name="search" size={18} color={palette.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder={ui.settings?.helpCenter?.searchPlaceholder ?? strings.searchHelp}
            placeholderTextColor={palette.muted}
            returnKeyType="search"
            accessibilityLabel={strings.searchTitle}
            style={[styles.input, { color: palette.text }, ui.fontFamily ? { fontFamily: ui.fontFamily } : null]}
          />
          {loading ? <ActivityIndicator size="small" color={palette.muted} /> : null}
          {query !== '' ? (
            <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel={strings.clearSearch} hitSlop={8}>
              <Glyph name="close" size={14} color={palette.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <KeyboardAware>
        {error !== undefined ? (
          <ErrorView error={error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <FlatList
            data={results ?? []}
            keyExtractor={(a) => a.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.list}
            renderItem={({ item, index }) => (
              <View style={[styles.item, { backgroundColor: palette.card, borderColor: palette.border }, index === 0 && styles.first, index === (results?.length ?? 0) - 1 && styles.last]}>
                <Row
                  glyph="document"
                  title={item.title}
                  subtitle={(item.snippet ?? item.excerpt)?.replace(/[«»]/g, '')}
                  onPress={() => void ui.nav.push({ name: 'article', articleId: item.id, title: item.title, url: item.url })}
                  last
                />
              </View>
            )}
            ListEmptyComponent={results ? <EmptyView text={strings.noResults} glyph="search" /> : null}
            ListFooterComponent={
              results ? (
                <View style={styles.footer}>
                  <Txt variant="label" tone="muted">
                    {strings.cantFindIt}
                  </Txt>
                  {aiAnswers ? <PrimaryButton label={strings.askAi} glyph="sparkle" tone="brand" onPress={() => void ui.nav.push({ name: 'askAi', question: query.trim() })} /> : null}
                  <PrimaryButton label={strings.contactTeam} glyph="chat" onPress={contact} />
                </View>
              ) : null
            }
          />
        )}
      </KeyboardAware>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16, paddingBottom: 8 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, minHeight: 44 },
  input: { flex: 1, fontSize: 15, paddingVertical: 8 },
  list: { padding: 16, flexGrow: 1 },
  item: { borderStartWidth: StyleSheet.hairlineWidth, borderEndWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  first: { borderTopWidth: StyleSheet.hairlineWidth, borderTopStartRadius: 16, borderTopEndRadius: 16, overflow: 'hidden' },
  last: { borderBottomStartRadius: 16, borderBottomEndRadius: 16, overflow: 'hidden' },
  footer: { gap: 10, paddingTop: 24 },
});

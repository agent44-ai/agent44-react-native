import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Agent44 } from '../../agent44';
import type { Conversation } from '../../models/conversation';
import { EmptyView, ErrorView, LoadingView, PrimaryButton, Screen, Txt } from '../common';
import { useAgent44Ui, useTicker } from '../context';
import { useTabLoading } from '../tab-title';
import { Glyph } from '../glyph';
import { shortTime } from '../strings';

/** The user's conversations, newest first, with unread ones marked. */
export function ConversationListView({ active = true }: { active?: boolean }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const [conversations, setConversations] = useState<Conversation[]>();
  const [error, setError] = useState<unknown>();
  const [refreshing, setRefreshing] = useState(false);
  useTicker(60_000);

  const load = useCallback(async () => {
    try {
      const list = await ui.client.conversations.list();
      setConversations(list);
      setError(undefined);
      Agent44.unreadCount.value = list.filter((c) => c.unread).length;
    } catch (e) {
      setError(e);
    }
  }, [ui.client]);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  useEffect(() => ui.client.identityChanges.subscribe(() => void load()), [ui.client, load]);

  useTabLoading(!conversations && error === undefined);
  if (!conversations) return error !== undefined ? <ErrorView error={error} onRetry={() => void load()} /> : <LoadingView />;
  return (
    <View style={styles.fill}>
      <FlatList
        data={conversations}
        keyExtractor={(c) => c.id}
        contentContainerStyle={conversations.length === 0 ? styles.emptyList : styles.list}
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
        ListEmptyComponent={<EmptyView text={strings.noConversations} glyph="chat" />}
        renderItem={({ item }) => <ConversationRow conversation={item} onPress={() => void ui.nav.push({ name: 'conversation', conversationId: item.id }).then(load)} />}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: palette.divider }]} />}
      />
      <View style={styles.button}>
        <PrimaryButton label={strings.newConversation} glyph="send" onPress={() => void ui.nav.push({ name: 'newConversation' }).then(load)} />
      </View>
    </View>
  );
}

export function ConversationRow({ conversation: c, onPress }: { conversation: Conversation; onPress: () => void }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const preview = c.lastMessagePreview?.trim() || c.subject || strings.messengerTitle;
  const who = c.lastMessageAuthor === 'user' ? `${strings.you}: ` : '';
  const time = shortTime(c.lastMessageAt, strings);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${who}${preview}, ${time}${c.unread ? `, ${strings.unreadConversations.replace('{n}', '1')}` : ''}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? palette.divider : palette.card }]}
    >
      <View style={[styles.icon, { backgroundColor: palette.brandTint }]}>
        <Glyph name="chat" size={18} color={palette.onBrandTint} />
      </View>
      <View style={styles.fill}>
        <Txt variant={c.unread ? 'bodyStrong' : 'body'} numberOfLines={2}>
          {who}
          {preview}
        </Txt>
        <Txt variant="small" tone="muted">
          {time}
        </Txt>
      </View>
      {c.unread ? <View accessible accessibilityLabel={strings.unreadReply} style={[styles.unread, { backgroundColor: palette.brandFill }]} /> : null}
    </Pressable>
  );
}

/** The conversation list as a screen of its own. */
export function ConversationListScreen({ active }: { active?: boolean }) {
  const { strings } = useAgent44Ui();
  return (
    <Screen title={strings.recentConversations} scroll={false}>
      <ConversationListView active={active} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { paddingVertical: 8 },
  emptyList: { flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  unread: { width: 10, height: 10, borderRadius: 5 },
  separator: { height: StyleSheet.hairlineWidth, marginStart: 64 },
  button: { padding: 16 },
});

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Agent44Error } from '../../core/errors';
import { ChatController, type ChatEntry } from '../../messenger/chatController';
import { isFromAiAgent } from '../../models/conversation';
import { introMentionsReplyTime } from '../../models/messenger';
import { ErrorView, Greeting, KeyboardAware, LoadingView, RoundButton, SystemNote, TeamAvatars, TextButton, TopBar, Txt, useKeyboardCrowded } from '../common';
import { useAgent44Ui } from '../context';
import { Enter, motion } from '../motion';
import { Glyph } from '../glyph';
import { dayLabel, format, isSameDay } from '../strings';
import { DaySeparator, MessageBubble, TypingBubble } from './Bubbles';
import { EMAIL_INPUT, looksLikeEmail } from './RichContent';
import { Composer } from './Composer';
import { QuickReplies } from './QuickReplies';
import { TeamCard } from './TeamCard';

export interface ConversationScreenProps {
  conversationId?: string;
  /** Open the user's latest open conversation, else a new one. */
  resumeLatest?: boolean;
  /** Prefills the message box. */
  initialMessage?: string;
  /** Whether the screen is on top (it polls only while it is, and the app is in the foreground). */
  active?: boolean;
  pollIntervalMs?: number;
}

/** A conversation: the team's card, the thread, and the composer. */
export function ConversationScreen(props: ConversationScreenProps) {
  const ui = useAgent44Ui();
  const [chat, setChat] = useState<ChatController>();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const active = props.active ?? true;

  // Made in the effect, so React's StrictMode (which runs effects twice) gets a fresh one each time.
  useEffect(() => {
    const controller = new ChatController(ui.client, {
      conversationId: props.conversationId,
      resumeLatest: props.resumeLatest,
      pollIntervalMs: props.pollIntervalMs,
      describe: ui.describe,
    });
    controller.start(ui.settings);
    setChat(controller);
    return () => controller.dispose();
    // The controller lives as long as the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    chat?.setVisible(active && foreground);
  }, [chat, active, foreground]);

  if (!chat) {
    return (
      <View style={styles.fill}>
        <TopBar />
        <LoadingView />
      </View>
    );
  }
  return <Chat chat={chat} initialMessage={props.initialMessage} />;
}

function Chat({ chat, initialMessage }: { chat: ChatController; initialMessage?: string }) {
  const crowded = useKeyboardCrowded();
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  useSyncExternalStore(
    (onChange) => chat.subscribe(onChange),
    () => chat.snapshot,
    () => chat.snapshot,
  );

  // Screen readers hear replies that arrive while the chat is open (the chat emits them only after its first load).
  useEffect(
    () =>
      ui.client.events.subscribe((event) => {
        if (event.type !== 'messageReceived' || event.conversationId !== chat.id) return;
        const m = event.message;
        const name = m.authorName ?? strings.support;
        const who = isFromAiAgent(m) ? `${name} (${strings.aiLabel})` : name;
        const text = m.body.trim() || (m.attachments.length ? strings.sentAFile : '');
        if (text) AccessibilityInfo.announceForAccessibility(format.incomingMessage(strings, who, text));
      }),
    [chat, ui.client, strings],
  );

  const settings = chat.settings ?? ui.settings;
  const entries = chat.entries();
  const typing = chat.typing;
  const help = settings?.helpCenter;
  const busy = chat.busyEntry;
  const quickReplies = chat.quickReplies(entries);
  const entrances = useEntrances(entries, chat.loading && chat.messages.length === 0);

  const footer = (
    <View>
      {typing ? (
        <TypingBubble
          name={typing.name}
          isAgent={typing.author === 'agent'}
          avatarUrl={typing.author === 'agent' ? (settings?.team[0]?.avatarUrl ?? settings?.logoUrl) : undefined}
        />
      ) : null}
      {chat.waitingForTeam ? <SystemNote glyph="clock" text={settings?.expectedReply || strings.firstReplyNote} /> : null}
      {chat.answerError ? <SystemNote glyph="alert" text={chat.answerError} /> : null}
      {chat.isClosed ? <SystemNote glyph="check" text={strings.closedConversation} /> : null}
      {chat.conversation && !chat.isClosed && (chat.savedEmail || (chat.conversation.askEmail && !chat.emailCardDismissed)) ? (
        <EmailCard key={`email-${chat.conversation.id}`} chat={chat} />
      ) : null}
      {chat.conversation?.ratingRequested ? <RatingCard onRate={(rating, comment) => chat.rate(rating, comment)} /> : null}
    </View>
  );

  const showThread = chat.loadError === undefined && !(chat.loading && chat.messages.length === 0) && entries.length > 0;
  let body;
  if (showThread || (chat.loadError === undefined && !chat.loading && (typing || chat.isClosed || chat.conversation?.ratingRequested))) {
    const reversed = [...entries].reverse();
    body = (
      <FlatList
        inverted
        data={reversed}
        keyExtractor={entryKey}
        renderItem={({ item, index }) => {
          const older = reversed[index + 1];
          const newer = reversed[index - 1];
          // Over the day's first message (each cell is drawn upright inside the inverted list).
          const newDay = !older || !isSameDay(older.createdAt, item.createdAt);
          const entering = entrances.get(entryKey(item));
          const bubble = (
            // Only messages that arrive while the chat is open come in (docs/sdk/motion.md, M4 and M5).
            <Enter
              animate={entering !== undefined}
              delay={entering ?? 0}
              kind={item.author === 'user' ? 'sent' : 'message'}
            >
            <MessageBubble
              entry={item}
              grouped={!!older && sameSpeaker(older, item)}
              followed={!!newer && sameSpeaker(newer, item)}
              busy={busy === item.id}
              sent={index === 0 && item.author === 'user' && !item.outgoing}
              onChoose={busy === undefined ? (e, p, c) => void chat.choose(e, p, c) : undefined}
              onSubmitField={busy === undefined ? (e, f, v) => void chat.submitField(e, f, v) : undefined}
              onConfirm={busy === undefined ? (e, c, yes) => void chat.confirm(e, c, yes) : undefined}
              onRetry={(e) => chat.retry(e)}
              onDiscard={(e) => chat.discard(e)}
            />
            </Enter>
          );
          return newDay ? (
            <View>
              <DaySeparator label={dayLabel(item.createdAt, strings)} />
              {bubble}
            </View>
          ) : (
            bubble
          );
        }}
        ListHeaderComponent={footer}
        ListFooterComponent={
          <View>
            <TeamCard settings={settings} />
            {chat.loadingOlder ? <ActivityIndicator style={styles.older} color={palette.muted} /> : null}
            {chat.olderError !== undefined ? (
              <View style={styles.older}>
                <Txt variant="small" tone="muted" style={styles.center}>
                  {ui.describe(chat.olderError)}
                </Txt>
                <TextButton label={strings.retry} onPress={() => chat.retryOlder()} />
              </View>
            ) : null}
          </View>
        }
        // Inverted, so the footer is the top: it takes the room a short chat leaves, with the team card at its top.
        ListFooterComponentStyle={styles.threadTop}
        onEndReached={() => void chat.loadOlder()}
        onEndReachedThreshold={0.4}
        contentContainerStyle={styles.thread}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      />
    );
  } else {
    let state;
    if (chat.loadError !== undefined && chat.messages.length === 0) state = <ErrorView error={chat.loadError} onRetry={() => chat.retryLoad()} />;
    else if (chat.loading && chat.messages.length === 0) state = <LoadingView />;
    else state = <EmptyChat />;
    body = (
      <View style={styles.fill}>
        <View style={styles.cardPad}>
          <TeamCard settings={settings} />
        </View>
        {state}
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      {/* A phone sideways with the keyboard up has room for the messages and the composer only. */}
      {crowded ? null : (
        <TopBar
          actions={
            <>
              {settings?.showHelp && help ? (
                <RoundButton glyph="search" label={strings.searchHelpTooltip} onPress={() => void ui.nav.push({ name: 'helpSearch', returnToChat: true })} />
              ) : null}
              <RoundButton glyph="chats" label={strings.history} onPress={() => void ui.nav.push({ name: 'conversations' })} />
            </>
          }
        />
      )}
      <KeyboardAware>
        <View style={styles.fill}>{body}</View>
        {quickReplies ? (
          <QuickReplies
            key={quickReplies.entry.id}
            picker={quickReplies.picker}
            onChoose={busy === undefined ? (choice) => void chat.choose(quickReplies.entry, quickReplies.picker, choice) : undefined}
          />
        ) : null}
        <Composer onSend={(text, attachments) => chat.queue(text, attachments)} initialText={initialMessage} />
      </KeyboardAware>
    </View>
  );
}

const sameSpeaker = (a: ChatEntry, b: ChatEntry): boolean =>
  a.author === b.author &&
  isSameDay(a.createdAt, b.createdAt) &&
  (a.author === 'user' || (a.authorName === b.authorName && a.senderKind === b.senderKind)) && Math.abs(a.createdAt.getTime() - b.createdAt.getTime()) < 5 * 60_000;

function EmptyChat() {
  const ui = useAgent44Ui();
  const s = ui.settings;
  const replyNote = !!s && s.expectedReply !== '' && !!s.aiAgentName && !s.teamOnline && !introMentionsReplyTime(s);
  return (
    <View style={styles.empty}>
      {ui.chat.showTeamAvatars && s && s.team.length > 0 ? <TeamAvatars settings={s} size={48} border={ui.palette.page} /> : null}
      {s && s.greeting ? (
        <Greeting greeting={s.greeting} variant="heading" style={[styles.center, styles.greeting]} />
      ) : null}
      {s && s.intro ? (
        <Txt tone="muted" style={styles.center}>
          {s.intro}
        </Txt>
      ) : null}
      {replyNote ? <SystemNote glyph="clock" text={s!.expectedReply} /> : null}
    </View>
  );
}

/**
 * "Get the reply by email" (`Conversation.askEmail`): while the conversation waits on the team
 * and the user left no address, a card asks for one. Saved, it says where replies go and that a
 * confirmation email is on its way; closed, it stays away in this conversation while the app runs.
 */
function EmailCard({ chat }: { chat: ChatController }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const saved = chat.savedEmail;
  if (saved) return <SystemNote glyph="check" text={format.emailCaptureSaved(strings, saved.email, saved.confirmed)} />;
  const submit = async () => {
    const address = email.trim();
    if (!looksLikeEmail(address)) {
      setError(strings.emailCaptureInvalid);
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      await chat.saveEmail(address);
    } catch (e) {
      setError(e instanceof Agent44Error && e.statusCode === 422 ? strings.emailCaptureInvalid : ui.describe(e));
      setSaving(false);
    }
  };
  return (
    <View style={[styles.emailCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View style={styles.emailHead}>
        <Txt variant="subheading" accessibilityRole="header" style={styles.fill}>
          {strings.emailCaptureTitle}
        </Txt>
        <Pressable
          onPress={() => chat.dismissEmailCard()}
          accessibilityRole="button"
          accessibilityLabel={strings.emailCaptureDismiss}
          hitSlop={8}
          style={styles.emailClose}
        >
          <Glyph name="close" size={16} color={palette.muted} />
        </Pressable>
      </View>
      <Txt variant="small" tone="muted">
        {strings.emailCaptureBody}
      </Txt>
      <View style={styles.emailRow}>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder={strings.emailCaptureHint}
          placeholderTextColor={palette.muted}
          accessibilityLabel={strings.emailCaptureLabel}
          maxLength={254}
          editable={!saving}
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          {...EMAIL_INPUT}
          style={[styles.emailInput, { color: palette.text, backgroundColor: palette.page }, ui.fontFamily ? { fontFamily: ui.fontFamily } : null]}
        />
        <Pressable
          onPress={() => void submit()}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel={strings.emailCaptureSave}
          style={[styles.emailSave, { backgroundColor: palette.strong }]}
        >
          {saving ? <ActivityIndicator color={palette.onStrong} size="small" /> : <Txt style={{ color: palette.onStrong, fontWeight: '600' }}>{strings.emailCaptureSave}</Txt>}
        </Pressable>
      </View>
      {error ? (
        <Txt variant="small" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

function RatingCard({ onRate }: { onRate: (rating: number, comment?: string) => Promise<void> }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async () => {
    setSaving(true);
    setError(undefined);
    try {
      await onRate(rating, comment);
    } catch (e) {
      setError(ui.describe(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={[styles.rating, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <Txt variant="subheading" style={styles.center}>
        {strings.rateTitle}
      </Txt>
      <View style={styles.stars} accessibilityRole="radiogroup">
        {[1, 2, 3, 4, 5].map((i) => (
          <Pressable
            key={i}
            onPress={() => setRating(i)}
            disabled={saving}
            accessibilityRole="radio"
            accessibilityLabel={format.ratingStar(strings, i)}
            accessibilityState={{ selected: rating === i }}
            style={styles.star}
          >
            <Glyph name={i <= rating ? 'starFilled' : 'star'} size={32} color={i <= rating ? palette.star : palette.muted} />
          </Pressable>
        ))}
      </View>
      {rating > 0 ? (
        <>
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder={strings.rateCommentHint}
            placeholderTextColor={palette.muted}
            maxLength={1000}
            multiline
            style={[styles.comment, { color: palette.text, borderColor: palette.border }]}
          />
          {error ? (
            <Txt variant="small" tone="danger">
              {error}
            </Txt>
          ) : null}
          <TextButton label={strings.rateSubmit} onPress={() => void submit()} disabled={saving} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  greeting: { fontWeight: '500' },
  fill: { flex: 1 },
  thread: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 12 },
  threadTop: { flexGrow: 1 },
  cardPad: { paddingHorizontal: 16, paddingTop: 4 },
  older: { paddingVertical: 12, alignItems: 'center' },
  center: { textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  rating: { marginVertical: 12, padding: 16, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', gap: 8 },
  stars: { flexDirection: 'row', gap: 2 },
  // 44pt touch targets around 32pt stars.
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  emailCard: { marginVertical: 12, padding: 16, paddingTop: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, gap: 8 },
  emailHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  emailClose: { width: 44, height: 44, marginEnd: -12, alignItems: 'center', justifyContent: 'center' },
  emailRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  emailInput: { flex: 1, minHeight: 44, borderRadius: 12, paddingHorizontal: 12, fontSize: 15 },
  emailSave: { minHeight: 44, minWidth: 64, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  comment: { alignSelf: 'stretch', borderWidth: 1, borderRadius: 12, padding: 10, minHeight: 44, fontSize: 15 },
});

/** An entry's key: the user's own keeps its client id from "sending" to stored, so its bubble stays put. */
function entryKey(e: ChatEntry): string {
  return e.author === 'user' && e.clientId ? e.clientId : e.id;
}

/**
 * Which entries animate in, and after how long: only those that appear after the chat first
 * drew its messages (never the first load or older pages). The team's and Ana's are 40 ms apart
 * in a burst, at most three steps. Fixed the first time an entry is seen.
 */
function useEntrances(entries: ChatEntry[], loading: boolean): Map<string, number> {
  const known = useRef<Set<string> | null>(null);
  const entering = useRef(new Map<string, number>()).current;
  if (loading) return entering;
  if (known.current === null) {
    known.current = new Set(entries.map(entryKey));
    return entering;
  }
  let burst = 0;
  for (const e of entries) {
    const key = entryKey(e);
    if (known.current.has(key)) continue;
    known.current.add(key);
    entering.set(key, e.author === 'user' ? 0 : Math.min(burst++, motion.maxStaggerSteps) * motion.messageStagger);
  }
  return entering;
}

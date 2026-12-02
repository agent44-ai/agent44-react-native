import { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Image, KeyboardAvoidingView, PanResponder, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Agent44Error } from '../../core/errors';
import { isAllowedCampaignLink, isAllowedContentLink, openExternal } from '../../core/links';
import { sdkError, sdkLog } from '../../core/log';
import { openStore, resolveStoreLink } from '../../engagement/storeLink';
import type { InAppMessage, InAppMessageEvent } from '../../models/engagement';
import { Glyph } from '../glyph';
import { Avatar, BrandWash, LogoTile, PrimaryButton, RoundButton, SecondaryButton, TextButton, Txt } from '../common';
import { useAgent44Ui, type Agent44Ui } from '../context';
import { DocView } from '../DocView';
import { format } from '../strings';
import { Labels } from './Changelog';

export interface InAppMessageViewProps {
  message: InAppMessage;
  /** A force update's store page (always set for one). */
  storeLink?: string;
  onEvent: (event: InAppMessageEvent) => void;
  /** Takes the message off screen. */
  close: () => void;
}

/**
 * Runs the primary button's action. Resolves true when the message should close. A
 * changelog entry opens in its place (the message closes first).
 */
export async function runPrimaryAction(ui: Agent44Ui, message: InAppMessage, close: () => void): Promise<boolean> {
  switch (message.primary.action) {
    case 'dismiss':
      return true;
    case 'url': {
      const link = message.primary.url;
      if (link && isAllowedContentLink(link, ui.deepLinkSchemes)) await openExternal(link.trim());
      else sdkLog(`agent44: ignored the link of in-app message ${message.id}: ${link ?? ''}`);
      return true;
    }
    case 'deepLink': {
      const link = message.primary.url;
      // Only the app's own schemes (and https): never whatever a message names.
      if (link && isAllowedCampaignLink(link, ui.deepLinkSchemes)) await openExternal(link.trim());
      else sdkLog(`agent44: ignored the deep link of in-app message ${message.id}: only the deepLinkSchemes given to configure are opened.`);
      return true;
    }
    case 'requestPush':
      try {
        await ui.requestPushPermission?.();
      } catch (e) {
        sdkError('in_app_messages', e, `agent44: asking for notification permission failed: ${String(e)}`);
      }
      return true;
    case 'openStore':
      await openStore(ui.client, message.storeUrl);
      return message.kind !== 'forceUpdate';
    case 'openChat':
      // A new chat, as the messenger's "New message": the first message opens the conversation.
      close();
      void ui.nav.push({ name: 'newConversation' });
      return false;
    case 'openChangelog': {
      const entry = message.entry;
      if (!entry) return true;
      close();
      void ui.nav.push({ name: 'changelogEntry', entryId: entry.id, title: entry.title });
      return false;
    }
  }
}

/** The right view for `message`: a force update, a chat, a banner, a sheet or a modal. */
export function InAppMessageView(props: InAppMessageViewProps) {
  const { message } = props;
  if (message.kind === 'forceUpdate') return <ForceUpdate {...props} />;
  if (message.kind === 'chat') return <ChatMessage {...props} />;
  if (message.kind === 'survey') return <Survey {...props} />;
  if (message.style === 'banner') return <Banner {...props} />;
  return <MessageCard {...props} sheet={message.style === 'sheet'} />;
}

function MessageCard({ message, onEvent, close, sheet }: InAppMessageViewProps & { sheet: boolean }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const acted = useRef(false);
  const act = (event: InAppMessageEvent) => {
    if (acted.current) return false;
    acted.current = true;
    onEvent(event);
    return true;
  };
  const dismiss = () => {
    if (!message.dismissible) return;
    act('dismissed');
    close();
  };
  const primary = async () => {
    if (!act('clicked')) return;
    if (await runPrimaryAction(ui, message, close)) close();
  };
  const entry = message.entry;
  return (
    <View style={[StyleSheet.absoluteFill, sheet ? styles.sheetFrame : styles.modalFrame]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: palette.overlay }]} onPress={dismiss} accessibilityLabel={strings.close} accessible={message.dismissible} />
      <View
        accessibilityViewIsModal
        style={[
          styles.card,
          sheet ? styles.sheet : styles.modal,
          { backgroundColor: palette.card, borderColor: palette.border, maxWidth: sheet ? 640 : 520, maxHeight: height * (sheet ? 0.9 : 0.82), width: sheet ? width : width - 40 },
        ]}
      >
        <BrandWash height={220} />
        {sheet ? <View style={[styles.handle, { backgroundColor: palette.border }]} /> : null}
        {message.dismissible ? (
          <View style={styles.close}>
            <RoundButton glyph="close" label={strings.close} onPress={dismiss} />
          </View>
        ) : null}
        <ScrollView contentContainerStyle={styles.cardBody} bounces={false}>
          {message.imageUrl ? <Image source={{ uri: message.imageUrl }} style={styles.hero} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
          {message.kind === 'whatsNew' ? (
            <Txt variant="label" tone="brand">
              {strings.whatsNew}
            </Txt>
          ) : null}
          <Txt variant="heading" accessibilityRole="header">
            {message.title || entry?.title}
          </Txt>
          {entry?.version ? (
            <Txt variant="small" tone="muted">
              {format.version(strings, entry.version)}
            </Txt>
          ) : message.kind === 'recommendedUpdate' && message.latestVersion ? (
            <Txt variant="small" tone="muted">
              {format.version(strings, message.latestVersion)}
            </Txt>
          ) : null}
          {entry ? <Labels labels={entry.labels} /> : null}
          {message.body ? <Txt tone="muted">{message.body}</Txt> : null}
          {entry && !entry.doc.content.length ? null : entry ? <DocView doc={entry.doc} media={message.media} /> : null}
        </ScrollView>
        <View style={[styles.buttons, sheet ? { paddingBottom: 24 + insets.bottom } : null]}>
          <PrimaryButton label={message.primary.label || (message.primary.action === 'openStore' ? strings.updateNow : 'OK')} onPress={() => void primary()} tone="brand" />
          {message.secondary && message.dismissible ? <SecondaryButton label={message.secondary.label} onPress={dismiss} /> : null}
        </View>
      </View>
    </View>
  );
}

function ForceUpdate({ message, storeLink, onEvent }: InAppMessageViewProps) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const update = async () => {
    onEvent('clicked');
    const opened = storeLink ? await openExternal(storeLink) : await openStore(ui.client, message.storeUrl);
    setFailed(!opened);
  };
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.page, paddingTop: insets.top, paddingBottom: insets.bottom }]} accessibilityViewIsModal>
      <BrandWash height={480} />
      <ScrollView contentContainerStyle={styles.force}>
        <LogoTile settings={ui.settings} size={64} />
        <Txt variant="title" style={styles.center} accessibilityRole="header">
          {message.title}
        </Txt>
        {message.body ? (
          <Txt tone="muted" style={styles.center}>
            {message.body}
          </Txt>
        ) : null}
        {message.latestVersion ? (
          <Txt variant="small" tone="muted">
            {format.version(strings, message.latestVersion)}
          </Txt>
        ) : null}
      </ScrollView>
      <View style={styles.forceButtons}>
        {failed ? (
          <Txt variant="small" tone="danger" style={styles.center} accessibilityLiveRegion="assertive">
            {strings.somethingWentWrong}
          </Txt>
        ) : null}
        <PrimaryButton label={message.primary.label || strings.updateNow} onPress={() => void update()} tone="brand" />
        <TextButton label={strings.contactSupport} onPress={ui.contactTeam} />
      </View>
    </View>
  );
}

function ChatMessage({ message, onEvent, close }: InAppMessageViewProps) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const done = useRef(false);
  const dismiss = () => {
    if (!done.current) {
      done.current = true;
      onEvent('dismissed');
    }
    close();
  };
  const send = async () => {
    const body = reply.trim();
    if (!body) return;
    setSending(true);
    setError(undefined);
    try {
      const thread = await ui.client.engagement.replyToChat(message.id, body);
      done.current = true;
      onEvent('clicked');
      close();
      void ui.nav.push({ name: 'conversation', conversationId: thread.conversation.id });
    } catch (e) {
      setError(ui.describe(e));
    } finally {
      setSending(false);
    }
  };
  const sender = message.sender;
  return (
    // Moves up with the keyboard (padding works in the SDK's translucent modal on both platforms), and the
    // message scrolls between the header and the reply box when there isn't room for all of it.
    <KeyboardAvoidingView behavior="padding" style={[StyleSheet.absoluteFill, styles.modalFrame, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: palette.overlay }]} onPress={dismiss} accessibilityLabel={strings.close} />
      <View
        accessibilityViewIsModal
        style={[
          styles.card,
          styles.modal,
          styles.chat,
          { backgroundColor: palette.card, borderColor: palette.border, width: width - 40, maxHeight: height - insets.top - insets.bottom - 40 },
        ]}
      >
        <View style={styles.chatHeader}>
          <Avatar name={sender?.name ?? ui.settings?.name ?? strings.support} url={sender?.avatarUrl} size={36} />
          <View style={styles.fill}>
            <Txt variant="bodyStrong">{sender?.name || strings.support}</Txt>
            {ui.settings?.name ? (
              <Txt variant="small" tone="muted">
                {format.fromWorkspace(strings, ui.settings.name)}
              </Txt>
            ) : null}
          </View>
          <RoundButton glyph="close" label={strings.close} onPress={dismiss} />
        </View>
        <ScrollView style={styles.chatScroll} contentContainerStyle={styles.chatBody} keyboardShouldPersistTaps="handled">
          {message.title ? <Txt variant="subheading">{message.title}</Txt> : null}
          {message.body ? <Txt>{message.body}</Txt> : null}
        </ScrollView>
        {error ? (
          <Txt variant="small" tone="danger">
            {error}
          </Txt>
        ) : null}
        <View style={[styles.replyRow, { borderColor: palette.border, backgroundColor: palette.page }]}>
          <TextInput
            value={reply}
            onChangeText={setReply}
            placeholder={strings.replyHint}
            placeholderTextColor={palette.muted}
            editable={!sending}
            onSubmitEditing={() => void send()}
            returnKeyType="send"
            accessibilityLabel={strings.reply}
            style={[styles.input, { color: palette.text }]}
          />
          <TextButton label={strings.reply} onPress={() => void send()} disabled={sending || reply.trim() === ''} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

/** The store page with the review form open, where the store has one (the App Store's `action=write-review`). */
export function storeReviewLink(store: string): string {
  if (!/^https:\/\/(apps|itunes)\.apple\.com\//.test(store)) return store;
  if (/[?&]action=/.test(store)) return store;
  return `${store}${store.includes('?') ? '&' : '?'}action=write-review`;
}

/**
 * A survey: the question, its answer (a 0 to 10 scale, stars, options or a text box), an
 * optional comment, and Send. The answer goes to agent44 before the card closes; a failure
 * stays on the card to try again. After a rating at or above the survey's `storeThreshold`,
 * the card offers the app's store page instead of closing.
 */
function Survey({ message, onEvent, close }: InAppMessageViewProps) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const survey = message.survey!;
  const sheet = message.style !== 'modal';
  const [score, setScore] = useState<number>();
  const [choice, setChoice] = useState<number>();
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [storeLink, setStoreLink] = useState<string>();
  const done = useRef(false);

  const answered = survey.kind === 'choice' ? choice !== undefined : survey.kind === 'text' ? comment.trim() !== '' : score !== undefined;
  const dismiss = () => {
    if (storeLink === undefined) {
      if (!message.dismissible) return;
      if (!done.current) {
        done.current = true;
        onEvent('dismissed');
      }
    }
    close();
  };
  const send = async () => {
    if (sending || !answered || done.current) return;
    setSending(true);
    setError(undefined);
    try {
      await ui.client.engagement.respondToSurvey(message.id, { score, choice, comment });
    } catch (e) {
      if (!(e instanceof Agent44Error) || !e.isNetworkError) {
        sdkError('in_app_messages', e, `agent44: sending the answer to survey ${message.id} failed: ${String(e)}`);
      }
      setError(ui.describe(e));
      setSending(false);
      return;
    }
    done.current = true;
    onEvent('clicked');
    // A happy rating is offered the store page; anything lower stays with the team.
    let store: string | undefined;
    if (survey.storeThreshold !== undefined && score !== undefined && score >= survey.storeThreshold) {
      try {
        store = await resolveStoreLink(ui.client, message.storeUrl);
      } catch (e) {
        sdkLog(`agent44: finding the store page after survey ${message.id} failed: ${String(e)}`);
      }
    }
    if (store === undefined) close();
    else {
      setSending(false);
      setStoreLink(storeReviewLink(store));
    }
  };
  const box = [styles.surveyInput, { color: palette.text, borderColor: palette.border, backgroundColor: palette.page }];

  return (
    <View style={[StyleSheet.absoluteFill, sheet ? styles.sheetFrame : styles.modalFrame]}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: palette.overlay }]} onPress={dismiss} accessibilityLabel={strings.close} accessible={message.dismissible} />
      <View
        accessibilityViewIsModal
        style={[
          styles.card,
          sheet ? styles.sheet : styles.modal,
          { backgroundColor: palette.card, borderColor: palette.border, maxWidth: sheet ? 640 : 520, maxHeight: height * 0.9, width: sheet ? width : width - 40 },
        ]}
      >
        <BrandWash height={220} />
        {sheet ? <View style={[styles.handle, { backgroundColor: palette.border }]} /> : null}
        {message.dismissible || storeLink !== undefined ? (
          <View style={styles.close}>
            <RoundButton glyph="close" label={strings.close} onPress={dismiss} />
          </View>
        ) : null}
        {storeLink !== undefined ? (
          <>
            <View style={styles.cardBody}>
              <Txt variant="heading" accessibilityRole="header">
                {strings.surveyStoreTitle}
              </Txt>
              <Txt tone="muted">{strings.surveyStoreBody}</Txt>
            </View>
            <View style={[styles.buttons, sheet ? { paddingBottom: 24 + insets.bottom } : null]}>
              <PrimaryButton
                label={strings.surveyRateOnStore}
                tone="brand"
                onPress={() => {
                  void openExternal(storeLink);
                  close();
                }}
              />
              <SecondaryButton label={strings.notNow} onPress={close} />
            </View>
          </>
        ) : (
          <>
            <ScrollView contentContainerStyle={styles.cardBody} bounces={false} keyboardShouldPersistTaps="handled">
              <Txt variant="heading" accessibilityRole="header">
                {message.title}
              </Txt>
              {message.body ? <Txt tone="muted">{message.body}</Txt> : null}
              {survey.kind === 'nps' ? (
                <View style={styles.surveyGap}>
                  <View style={styles.scores}>
                    {Array.from({ length: 11 }, (_, n) => (
                      <Pressable
                        key={n}
                        onPress={() => setScore(n)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: score === n }}
                        accessibilityLabel={format.surveyScore(strings, n, 10)}
                        style={[styles.score, { backgroundColor: score === n ? palette.strong : palette.card, borderColor: score === n ? palette.strong : palette.border }]}
                      >
                        <Txt variant="bodyStrong" style={{ color: score === n ? palette.onStrong : palette.text }}>
                          {`${n}`}
                        </Txt>
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.scaleEnds}>
                    <Txt variant="small" tone="muted">{`0: ${strings.surveyNotLikely}`}</Txt>
                    <Txt variant="small" tone="muted">{`10: ${strings.surveyVeryLikely}`}</Txt>
                  </View>
                </View>
              ) : survey.kind === 'rating' ? (
                <View style={styles.stars}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const on = score !== undefined && n <= score;
                    return (
                      <Pressable
                        key={n}
                        onPress={() => setScore(n)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={format.ratingStar(strings, n)}
                        style={styles.star}
                      >
                        <Glyph name={on ? 'starFilled' : 'star'} size={30} color={on ? palette.brand : palette.muted} />
                      </Pressable>
                    );
                  })}
                </View>
              ) : survey.kind === 'choice' ? (
                <View style={styles.surveyGap}>
                  {survey.options.map((option, i) => (
                    <Pressable
                      key={`${i}`}
                      onPress={() => setChoice(i)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: choice === i }}
                      style={[styles.option, { backgroundColor: choice === i ? palette.strong : palette.card, borderColor: choice === i ? palette.strong : palette.border }]}
                    >
                      <Txt variant="bodyStrong" style={{ color: choice === i ? palette.onStrong : palette.text }}>
                        {option}
                      </Txt>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <TextInput
                  value={comment}
                  onChangeText={setComment}
                  placeholder={strings.surveyAnswerHint}
                  placeholderTextColor={palette.muted}
                  accessibilityLabel={strings.surveyAnswerHint}
                  multiline
                  maxLength={1000}
                  style={[box, styles.surveyAnswer]}
                />
              )}
              {survey.comment && survey.kind !== 'text' ? (
                <TextInput
                  value={comment}
                  onChangeText={setComment}
                  placeholder={strings.surveyCommentHint}
                  placeholderTextColor={palette.muted}
                  accessibilityLabel={strings.surveyCommentHint}
                  multiline
                  maxLength={1000}
                  style={box}
                />
              ) : null}
              {error ? (
                <Txt variant="small" tone="danger" accessibilityLiveRegion="assertive">
                  {error}
                </Txt>
              ) : null}
            </ScrollView>
            <View style={[styles.buttons, sheet ? { paddingBottom: 24 + insets.bottom } : null]}>
              <PrimaryButton label={message.primary.label || strings.send} onPress={() => void send()} disabled={!answered} busy={sending} tone="brand" />
              {message.secondary && message.dismissible ? <SecondaryButton label={message.secondary.label} onPress={dismiss} /> : null}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

/** A banner at the top of the app, over whatever is on screen; it doesn't block the app. */
/** Whether a banner dragged up by `dy` (negative is up) at `vy` is swiped away rather than springing back. */
export function bannerSwipeDismisses(dy: number, vy: number): boolean {
  return dy < -40 || (dy < -12 && vy < -0.5);
}

/** A banner at the top of the app. A dismissible one closes with its button or a swipe up, as in Flutter. */
export function Banner({ message, onEvent, close, top = 0 }: InAppMessageViewProps & { top?: number }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const closed = useRef(false);
  const offset = useRef(new Animated.Value(0)).current;
  const finish = (event?: InAppMessageEvent) => {
    if (closed.current) return;
    closed.current = true;
    if (event) onEvent(event);
    close();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const swipe = useMemo(
    () =>
      PanResponder.create({
        // Only an upward drag takes over: taps still reach the banner's button.
        onMoveShouldSetPanResponder: (_e, g) => message.dismissible && g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => offset.setValue(Math.min(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (bannerSwipeDismisses(g.dy, g.vy)) {
            AccessibilityInfo.isReduceMotionEnabled().then(
              (reduce) => {
                if (reduce) finishRef.current('dismissed');
                else Animated.timing(offset, { toValue: -240, duration: 160, useNativeDriver: true }).start(() => finishRef.current('dismissed'));
              },
              () => finishRef.current('dismissed'),
            );
          } else {
            Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () => Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [message.dismissible, offset],
  );
  return (
    <Animated.View style={[styles.bannerWrap, { top: top + 8, transform: [{ translateY: offset }] }]} pointerEvents="box-none" {...swipe.panHandlers}>
      {/* The banner and its close button are siblings: inside the banner's button, screen readers couldn't reach close. */}
      <View
        style={[styles.banner, { backgroundColor: palette.card, borderColor: palette.border }]}
        accessibilityActions={message.dismissible ? [{ name: 'escape', label: strings.close }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'escape' && message.dismissible) finish('dismissed');
        }}
      >
        <Pressable
          onPress={async () => {
            if (closed.current) return;
            finish('clicked');
            if (message.primary.action !== 'dismiss') await runPrimaryAction(ui, message, () => undefined);
          }}
          accessibilityRole="button"
          accessibilityLabel={[message.title, message.body].filter(Boolean).join('. ')}
          style={styles.fill}
        >
          <Txt variant="subheading">{message.title}</Txt>
          {message.body ? (
            <Txt variant="small" tone="muted" numberOfLines={3}>
              {message.body}
            </Txt>
          ) : null}
        </Pressable>
        {message.dismissible ? <RoundButton glyph="close" label={strings.close} onPress={() => finish('dismissed')} /> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  modalFrame: { alignItems: 'center', justifyContent: 'center' },
  sheetFrame: { justifyContent: 'flex-end', alignItems: 'center' },
  card: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  modal: { borderRadius: 28 },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingBottom: 16 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginTop: 8 },
  close: { position: 'absolute', top: 12, end: 12, zIndex: 2 },
  cardBody: { padding: 24, paddingTop: 28, gap: 10 },
  hero: { width: '100%', aspectRatio: 16 / 9, borderRadius: 16, marginBottom: 6 },
  buttons: { paddingHorizontal: 24, paddingBottom: 24, gap: 10 },
  force: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  forceButtons: { padding: 24, paddingBottom: 40, gap: 6 },
  chat: { padding: 18, gap: 10, maxWidth: 480 },
  chatScroll: { flexGrow: 0, flexShrink: 1 },
  chatBody: { gap: 10 },
  chatHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  replyRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingStart: 12, minHeight: 46 },
  input: { flex: 1, fontSize: 15, paddingVertical: 8 },
  surveyGap: { gap: 8, marginTop: 6 },
  scores: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  score: { minWidth: 44, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  scaleEnds: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  stars: { flexDirection: 'row', marginTop: 6 },
  star: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  option: { minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12, justifyContent: 'center' },
  surveyInput: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginTop: 6 },
  surveyAnswer: { minHeight: 96, textAlignVertical: 'top' },
  bannerWrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  banner: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 14,
    paddingStart: 18,
    paddingEnd: 10,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});

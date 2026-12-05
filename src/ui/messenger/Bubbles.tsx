import { useEffect, useRef } from 'react';
import { Animated, Image, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { openContentLink } from '../../core/links';
import type { ChatEntry } from '../../messenger/chatController';
import { isFromAiAgent, isImage } from '../../models/conversation';
import { isQuickReplies, type ConfirmContent, type FieldContent, type PickerChoice, type PickerContent } from '../../models/content';
import { parseHex, luminance } from '../../theme/color';
import { Avatar, TextButton, Txt } from '../common';
import { useAgent44Ui } from '../context';
import { HorizonAvatar } from '../horizon';
import { Glyph } from '../glyph';
import { Enter, motion, useReduceMotion } from '../motion';
import { clockTime, format } from '../strings';
import { RichContent } from './RichContent';

export interface BubbleProps {
  entry: ChatEntry;
  /** The previous bubble is the same speaker's: no name or avatar, a tighter gap. */
  grouped: boolean;
  /** The next bubble is the same speaker's: no tail. */
  followed: boolean;
  busy: boolean;
  /** "Sent" under it (with its time): the user's own message, delivered, when it's the newest in the chat. */
  sent?: boolean;
  onChoose?: (entry: ChatEntry, picker: PickerContent, choice: PickerChoice) => void;
  onSubmitField?: (entry: ChatEntry, field: FieldContent, value: string) => void;
  onConfirm?: (entry: ChatEntry, card: ConfirmContent, confirm: boolean) => void;
  onRetry?: (entry: ChatEntry) => void;
  onDiscard?: (entry: ChatEntry) => void;
}

/**
 * A message: the user's on the faint brand colour at the end side, the team's on white
 * cards under the speaker's name at the start side, with a tail on the speaker's side.
 */
export function MessageBubble({
  entry,
  grouped,
  followed,
  busy,
  sent,
  onChoose,
  onSubmitField,
  onConfirm,
  onRetry,
  onDiscard,
}: BubbleProps) {
  const ui = useAgent44Ui();
  const { palette, chat, strings } = ui;
  const mine = entry.author === 'user';
  const radius = chat.bubbleRadius;
  const tail = followed ? radius : chat.tailRadius;
  const background = mine ? (chat.userBubbleColor ?? palette.brandTint) : (chat.teamBubbleColor ?? palette.card);
  const custom = mine && chat.userBubbleColor ? parseHex(chat.userBubbleColor) : undefined;
  const foreground = custom ? (luminance(custom) > 0.5 ? '#14161A' : '#FFFFFF') : mine ? palette.onBrandTint : palette.text;
  const shape: ViewStyle = mine
    ? { borderTopStartRadius: radius, borderTopEndRadius: radius, borderBottomStartRadius: radius, borderBottomEndRadius: tail }
    : { borderTopStartRadius: radius, borderTopEndRadius: radius, borderBottomEndRadius: radius, borderBottomStartRadius: tail };
  const name = entry.authorName ?? (mine ? strings.you : strings.support);
  // A workflow speaking under the workspace's name gets an initials tile, never the AI agent's face or label.
  const isAi = isFromAiAgent(entry);
  // Quick replies are chips over the message box (the chat draws them): the bubble shows the question alone.
  const content = isQuickReplies(entry.content) ? undefined : entry.content;
  const failed = entry.outgoing?.status === 'failed';
  const sending = entry.outgoing?.status === 'sending';
  const images = entry.attachments.filter(isImage);
  const files = entry.attachments.filter((a) => !isImage(a));
  const time = clockTime(entry.createdAt);
  const label = `${mine ? strings.you : name}${isAi ? ` (${strings.aiLabel})` : ''}, ${time}: ${entry.body}`;

  return (
    <View style={[styles.wrap, { marginTop: grouped ? 3 : 14 }, mine ? styles.end : styles.start]}>
      {!mine && !grouped ? (
        <View style={styles.speaker}>
          {isAi ? <HorizonAvatar brand={palette.brandFill} size={22} /> : <Avatar name={name} url={entry.avatarUrl} size={22} />}
          <Txt variant="small" tone="muted">
            {name}
          </Txt>
          {isAi ? (
            <View style={[styles.badge, { backgroundColor: palette.chip }]}>
              <Txt variant="tiny" tone="muted" style={styles.badgeText}>
                {strings.aiLabel}
              </Txt>
            </View>
          ) : null}
          <Txt variant="tiny" tone="muted" accessibilityElementsHidden importantForAccessibility="no">
            {time}
          </Txt>
        </View>
      ) : null}
      {images.map((a) => (
        <Pressable
          key={a.id}
          onPress={a.url ? () => void openContentLink(a.url, ui.deepLinkSchemes) : undefined}
          accessibilityRole="image"
          accessibilityLabel={a.name}
          style={[styles.imageWrap, shape]}
        >
          <Image source={{ uri: a.localUri ?? a.url }} style={styles.image} resizeMode="cover" />
        </Pressable>
      ))}
      {entry.body !== '' || content || files.length > 0 ? (
        <View
          accessible={!content}
          accessibilityLabel={content ? undefined : label}
          style={[
            styles.bubble,
            shape,
            { backgroundColor: background, opacity: sending ? 0.7 : 1 },
            !mine && { borderWidth: StyleSheet.hairlineWidth, borderColor: palette.border },
            content && content.type !== 'text' ? styles.rich : null,
          ]}
        >
          {entry.body !== '' ? (
            <Txt selectable style={{ color: foreground }}>
              <Cited text={entry.body} sources={entry.sources} color={mine ? foreground : palette.brandText} />
            </Txt>
          ) : null}
          {content ? (
            <RichContent
              content={content}
              busy={busy}
              onChoose={onChoose ? (p, c) => onChoose(entry, p, c) : undefined}
              onSubmitField={onSubmitField ? (f, v) => onSubmitField(entry, f, v) : undefined}
              onConfirm={onConfirm ? (card, yes) => onConfirm(entry, card, yes) : undefined}
            />
          ) : null}
          {files.map((a) => (
            <Pressable key={a.id} onPress={a.url ? () => void openContentLink(a.url, ui.deepLinkSchemes) : undefined} accessibilityRole="link" style={styles.file}>
              <Glyph name="file" size={16} color={mine ? foreground : palette.brandText} />
              <Txt variant="small" numberOfLines={1} style={[styles.fileName, { color: mine ? foreground : palette.brandText }]}>
                {a.name}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
      {entry.sources.length > 0 ? <Sources entry={entry} /> : null}
      {/* The time under the user's last message in a group, as in Flutter; "Sent · time" under the newest. */}
      {mine && !sending && !failed && (sent || !followed) ? (
        <Txt variant="tiny" tone="muted" style={styles.status} accessibilityElementsHidden={!sent} importantForAccessibility={sent ? 'auto' : 'no'}>
          {sent ? `${strings.sent} · ${time}` : time}
        </Txt>
      ) : null}
      {sending ? (
        <Txt variant="tiny" tone="muted" style={styles.status} accessibilityLiveRegion="polite">
          {strings.sending}
        </Txt>
      ) : null}
      {failed ? (
        <View style={styles.failed} accessibilityLiveRegion="assertive">
          <Txt variant="tiny" tone="danger">
            {strings.notSent}
          </Txt>
          <View style={styles.failedActions}>
            <TextButton label={strings.retry} onPress={() => onRetry?.(entry)} />
            <TextButton label={strings.deleteUnsent} onPress={() => onDiscard?.(entry)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** `[n]` citations in the AI agent's answers, drawn as small brand-coloured links to the source. */
function Cited({ text, sources, color }: { text: string; sources: ChatEntry['sources']; color: string }) {
  const ui = useAgent44Ui();
  if (sources.length === 0) return <>{text}</>;
  const parts = text.split(/(\[\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = /^\[(\d+)\]$/.exec(part);
        const source = m ? sources.find((s) => s.n === Number(m[1])) : undefined;
        if (!source) return part;
        return (
          <Txt
            key={i}
            variant="small"
            style={{ color, fontWeight: '600' }}
            onPress={() => ui.openLink(source.url)}
            accessibilityRole="link"
            accessibilityLabel={format.citation(ui.strings, source.n, source.title)}
          >
            {` [${source.n}]`}
          </Txt>
        );
      })}
    </>
  );
}

function Sources({ entry }: { entry: ChatEntry }) {
  const ui = useAgent44Ui();
  return (
    <View style={[styles.sources, { borderColor: ui.palette.border, backgroundColor: ui.palette.card }]}>
      <Txt variant="tiny" tone="muted" style={styles.badgeText}>
        {ui.strings.sources}
      </Txt>
      {entry.sources.map((s) => (
        <Pressable key={s.n} onPress={() => ui.openLink(s.url)} accessibilityRole="link" style={styles.source}>
          <Txt variant="small" tone="brand" numberOfLines={1}>
            {`${s.n}. ${s.title}`}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** "Today", "Yesterday" or the date, centred over the day's first message. */
export function DaySeparator({ label }: { label: string }) {
  return (
    <View style={styles.day}>
      <Txt variant="tiny" tone="muted" accessibilityRole="header" style={styles.dayText}>
        {label}
      </Txt>
    </View>
  );
}

/** "Ana is typing…", with the AI badge for the AI agent. */
export function TypingBubble({ name, isAgent, avatarUrl }: { name: string; isAgent: boolean; avatarUrl?: string }) {
  const ui = useAgent44Ui();
  return (
    // The row pops in (fade, scale from 0.96: docs/sdk/motion.md, M6 and M7).
    <Enter kind="pop" style={[styles.wrap, styles.start, { marginTop: 14 }]}>
    <View accessibilityLiveRegion="polite" style={styles.typing}>
      <View style={styles.speaker}>
        {isAgent ? <HorizonAvatar brand={ui.palette.brandFill} size={22} /> : <Avatar name={name} url={avatarUrl} size={22} />}
        <Txt variant="small" tone="muted">
          {format.typing(ui.strings, name)}
        </Txt>
        {isAgent ? (
          <View style={[styles.badge, { backgroundColor: ui.palette.chip }]}>
            <Txt variant="tiny" tone="muted" style={styles.badgeText}>
              {ui.strings.aiLabel}
            </Txt>
          </View>
        ) : null}
      </View>
      {isAgent ? (
        // The AI agent's eyes scanning (horizon.tsx); three dots for a person.
        <View style={[styles.bubble, styles.eyes, { backgroundColor: ui.palette.card, borderColor: ui.palette.border, borderRadius: ui.chat.bubbleRadius }]}>
          <HorizonAvatar brand={ui.palette.brandFill} size={26} scan />
        </View>
      ) : (
        <View style={[styles.bubble, styles.dots, { backgroundColor: ui.palette.card, borderColor: ui.palette.border, borderRadius: ui.chat.bubbleRadius }]}>
          <TypingDots color={ui.palette.muted} />
        </View>
      )}
    </View>
    </Enter>
  );
}

const styles = StyleSheet.create({
  wrap: { maxWidth: '84%', gap: 4 },
  start: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  end: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  speaker: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  badge: { borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  badgeText: { fontWeight: '700', letterSpacing: 0.4 },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, gap: 8 },
  rich: { minWidth: 220 },
  imageWrap: { overflow: 'hidden' },
  image: { width: 220, height: 220 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fileName: { flexShrink: 1, textDecorationLine: 'underline' },
  sources: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 8, gap: 4, alignSelf: 'stretch' },
  source: { paddingVertical: 2 },
  status: { marginTop: 2 },
  day: { alignItems: 'center', paddingTop: 14, paddingBottom: 4 },
  dayText: { fontWeight: '500' },
  failed: { alignItems: 'flex-end' },
  failedActions: { flexDirection: 'row' },
  dots: { flexDirection: 'row', gap: 5, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 14 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  typing: { gap: 4, alignItems: 'flex-start' },
  eyes: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 7 },
});

/**
 * Three dots that brighten and lift 2 pt in turn, 200 ms apart, on a 1.2 s loop (the web's
 * `a44-dot`); still at 70% under Reduce Motion.
 */
function TypingDots({ color }: { color: string }) {
  const reduce = useReduceMotion();
  const clock = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) {
      clock.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: motion.typingLoop, easing: (t) => t, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, clock]);
  return (
    <>
      {[0, 1, 2].map((i) => {
        // Dot i peaks at 40% of its own turn, which starts a sixth of the loop after the one before it.
        const s = i / 6;
        const lift = reduce
          ? undefined
          : clock.interpolate(
              s === 0
                ? { inputRange: [0, 0.4, 1], outputRange: [0, 1, 0] }
                : { inputRange: [0, s, s + 0.4, 1], outputRange: [s / 0.6, 0, 1, s / 0.6] },
            );
        return (
          <Animated.View
            key={i}
            style={[
              styles.dot,
              { backgroundColor: color },
              lift
                ? { opacity: lift.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }), transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }] }
                : { opacity: 0.7 },
            ]}
          />
        );
      })}
    </>
  );
}


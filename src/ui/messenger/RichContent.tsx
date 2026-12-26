import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { openContentLink } from '../../core/links';
import {
  isConfirmOpen,
  type CarouselContent,
  type ConfirmContent,
  type FieldContent,
  type MessageContent,
  type PickerChoice,
  type PickerContent,
} from '../../models/content';
import { Txt } from '../common';
import { useAgent44Ui } from '../context';
import { Glyph } from '../glyph';

export interface RichContentProps {
  content: MessageContent;
  busy: boolean;
  onChoose?: (picker: PickerContent, choice: PickerChoice) => void;
  onSubmitField?: (field: FieldContent, value: string) => void;
  /** Confirm (true) or Cancel (false) on the AI agent's confirm card. */
  onConfirm?: (card: ConfirmContent, confirm: boolean) => void;
}

/** A bot's or the app's rich content inside a team bubble: text, file, GIF, audio, picker, field, carousel. */
export function RichContent({ content, busy, onChoose, onSubmitField, onConfirm }: RichContentProps) {
  const ui = useAgent44Ui();
  switch (content.type) {
    case 'text':
      return <Txt selectable>{content.text}</Txt>;
    case 'file':
      return (
        <Pressable onPress={() => void openContentLink(content.url, ui.deepLinkSchemes)} accessibilityRole="link" style={styles.file}>
          <Glyph name="file" size={18} color={ui.palette.brandText} />
          <Txt variant="bodyStrong" tone="brand" numberOfLines={1} style={styles.flex}>
            {content.name}
          </Txt>
        </Pressable>
      );
    case 'animation':
      return (
        <Image
          source={{ uri: content.url }}
          style={styles.gif}
          resizeMode="cover"
          accessibilityLabel={ui.strings.gif}
          accessibilityRole="image"
        />
      );
    case 'audio':
      return (
        <Pressable onPress={() => void openContentLink(content.url, ui.deepLinkSchemes)} accessibilityRole="button" style={styles.file}>
          <Txt tone="brand">▶</Txt>
          <Txt variant="bodyStrong" tone="brand">
            {`${ui.strings.audio}${content.duration ? ` · ${Math.floor(content.duration / 60)}:${String(content.duration % 60).padStart(2, '0')}` : ''}`}
          </Txt>
        </Pressable>
      );
    case 'picker':
      return <Picker picker={content} busy={busy} onChoose={onChoose} />;
    case 'field':
      return <Field field={content} busy={busy} onSubmit={onSubmitField} />;
    case 'carousel':
      return <Carousel carousel={content} />;
    case 'confirm':
      return <ConfirmCard card={content} busy={busy} onDecide={onConfirm} />;
  }
}

/** The AI agent asking to confirm an action: its title and details, then Confirm and Cancel while it waits, or how it went. */
function ConfirmCard({ card, busy, onDecide }: { card: ConfirmContent; busy: boolean; onDecide?: RichContentProps['onConfirm'] }) {
  const { palette, strings } = useAgent44Ui();
  const open = isConfirmOpen(card);
  const outcome =
    card.status === 'waiting'
      ? open
        ? undefined
        : strings.confirmExpired
      : {
          confirmed: strings.confirmWorking,
          done: strings.confirmDone,
          failed: strings.confirmFailed,
          cancelled: strings.confirmCancelled,
          expired: strings.confirmExpired,
        }[card.status];
  const disabled = busy || !onDecide;
  // Screen readers hear how it went when the status changes while the card is on screen
  // (Confirm tapped, the action done or failed), never for a card that arrives already decided.
  const shown = useRef(outcome);
  useEffect(() => {
    if (outcome === shown.current) return;
    shown.current = outcome;
    if (outcome !== undefined) AccessibilityInfo.announceForAccessibility(outcome);
  }, [outcome]);
  return (
    <View style={styles.gap}>
      <View>
        <Txt variant="bodyStrong" accessibilityRole="header">
          {card.title}
        </Txt>
        {card.body ? <Txt tone="muted">{card.body}</Txt> : null}
      </View>
      {outcome === undefined ? (
        <View style={styles.choices}>
          <Pressable
            disabled={disabled}
            onPress={() => onDecide?.(card, true)}
            accessibilityRole="button"
            accessibilityState={{ disabled, busy }}
            style={({ pressed }) => [styles.confirm, { backgroundColor: palette.strong, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}
          >
            {busy ? (
              <ActivityIndicator color={palette.onStrong} size="small" />
            ) : (
              <Txt variant="bodyStrong" style={{ color: palette.onStrong }}>
                {card.confirmLabel}
              </Txt>
            )}
          </Pressable>
          <Pressable
            disabled={disabled}
            onPress={() => onDecide?.(card, false)}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            style={({ pressed }) => [
              styles.confirm,
              { borderWidth: 1, borderColor: palette.border, backgroundColor: palette.card, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
            ]}
          >
            <Txt variant="bodyStrong">{card.cancelLabel}</Txt>
          </Pressable>
        </View>
      ) : (
        <Txt variant="small" tone="muted" accessibilityLiveRegion="polite">
          {outcome}
        </Txt>
      )}
    </View>
  );
}

function Picker({ picker, busy, onChoose }: { picker: PickerContent; busy: boolean; onChoose?: RichContentProps['onChoose'] }) {
  const { palette } = useAgent44Ui();
  const selected = picker.choices.find((c) => c.selected);
  return (
    <View style={styles.gap}>
      {picker.text ? <Txt>{picker.text}</Txt> : null}
      <View style={styles.choices} accessibilityRole="radiogroup">
        {picker.choices.map((choice) => {
          const isSelected = selected?.value === choice.value;
          const disabled = !!selected || busy || !onChoose;
          return (
            <Pressable
              key={choice.value}
              disabled={disabled}
              onPress={() => onChoose?.(picker, choice)}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected, disabled }}
              style={({ pressed }) => [
                styles.choice,
                {
                  borderColor: isSelected ? palette.brandFill : palette.border,
                  backgroundColor: isSelected ? palette.brandTint : palette.card,
                  opacity: selected && !isSelected ? 0.5 : pressed ? 0.7 : 1,
                },
              ]}
            >
              <Txt variant="bodyStrong" style={isSelected ? { color: palette.onBrandTint } : undefined}>
                {choice.icon ? `${choice.icon}  ${choice.label}` : choice.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {busy ? <ActivityIndicator color={palette.muted} /> : null}
    </View>
  );
}

function Field({ field, busy, onSubmit }: { field: FieldContent; busy: boolean; onSubmit?: RichContentProps['onSubmitField'] }) {
  const ui = useAgent44Ui();
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const answered = field.value !== undefined;
  const email = field.format === 'email';
  const submit = () => {
    const v = value.trim();
    if (!v || !onSubmit) return;
    if (email && !looksLikeEmail(v)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onSubmit(field, v);
  };
  return (
    <View style={styles.gap}>
      {field.text ? <Txt>{field.text}</Txt> : null}
      {answered ? (
        <View style={[styles.answer, { backgroundColor: ui.palette.chip }]}>
          <Txt>{field.value}</Txt>
          <Glyph name="check" size={16} color={ui.palette.success} />
        </View>
      ) : (
        <View style={[styles.fieldRow, { borderColor: ui.palette.border, backgroundColor: ui.palette.page }]}>
          <TextInput
            value={value}
            onChangeText={setValue}
            placeholder={field.explain || (email ? ui.strings.emailCaptureHint : '')}
            placeholderTextColor={ui.palette.muted}
            {...(email ? EMAIL_INPUT : {})}
            editable={!busy && !!onSubmit}
            onSubmitEditing={submit}
            returnKeyType="send"
            accessibilityLabel={field.text || field.explain}
            style={[styles.input, { color: ui.palette.text }, ui.fontFamily ? { fontFamily: ui.fontFamily } : null]}
          />
          <Pressable
            onPress={submit}
            disabled={busy || value.trim() === ''}
            accessibilityRole="button"
            accessibilityLabel={ui.strings.submit}
            style={[styles.fieldSend, { backgroundColor: ui.palette.strong, opacity: value.trim() === '' ? 0.4 : 1 }]}
          >
            {busy ? <ActivityIndicator color={ui.palette.onStrong} size="small" /> : <Glyph name="send" size={16} color={ui.palette.onStrong} />}
          </Pressable>
        </View>
      )}
      {invalid && !answered ? (
        <Txt variant="small" tone="danger" accessibilityLiveRegion="polite">
          {ui.strings.emailCaptureInvalid}
        </Txt>
      ) : null}
    </View>
  );
}

/** What an email field asks of the keyboard and autofill. */
export const EMAIL_INPUT = {
  keyboardType: 'email-address',
  autoComplete: 'email',
  textContentType: 'emailAddress',
  autoCapitalize: 'none',
  autoCorrect: false,
} as const;

/** A quick check before sending: agent44 checks the address properly and answers 422 otherwise. */
export const looksLikeEmail = (value: string): boolean => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

function Carousel({ carousel }: { carousel: CarouselContent }) {
  const ui = useAgent44Ui();
  return (
    <View style={styles.gap}>
      {carousel.text ? <Txt>{carousel.text}</Txt> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
        {carousel.targets.map((t, i) => (
          <View key={i} style={[styles.card, { backgroundColor: ui.palette.card, borderColor: ui.palette.border }]}>
            {t.image ? <Image source={{ uri: t.image }} style={styles.cardImage} resizeMode="cover" /> : null}
            <View style={styles.cardBody}>
              <Txt variant="bodyStrong" numberOfLines={2}>
                {t.title}
              </Txt>
              {t.description ? (
                <Txt variant="small" tone="muted" numberOfLines={3}>
                  {t.description}
                </Txt>
              ) : null}
              {(t.actions ?? []).map((a, j) => (
                <Pressable key={j} onPress={() => void openContentLink(a.url, ui.deepLinkSchemes)} accessibilityRole="link" style={styles.cardAction}>
                  <Txt variant="label" tone="brand">
                    {a.label}
                  </Txt>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flexShrink: 1 },
  gap: { gap: 10 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  gif: { width: 220, height: 160, borderRadius: 12 },
  choices: { gap: 8 },
  choice: { borderWidth: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14 },
  confirm: { borderRadius: 14, minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  answer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, padding: 12, gap: 8 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingStart: 12, paddingEnd: 4, minHeight: 44 },
  input: { flex: 1, fontSize: 15, paddingVertical: 8 },
  fieldSend: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cards: { gap: 10, paddingEnd: 8 },
  card: { width: 220, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  cardImage: { width: '100%', height: 120 },
  cardBody: { padding: 12, gap: 4 },
  cardAction: { paddingTop: 6 },
});

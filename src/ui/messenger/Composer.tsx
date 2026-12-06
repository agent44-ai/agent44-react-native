import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ConversationsApi } from '../../api/conversations';
import { Agent44Error } from '../../core/errors';
import type { OutgoingAttachment } from '../../messenger/outbox';
import { Txt } from '../common';
import { useAgent44Ui } from '../context';
import { PressScale } from '../motion';
import { Glyph } from '../glyph';

interface Pending {
  key: string;
  name: string;
  type: string;
  localUri: string;
  uploaded?: OutgoingAttachment;
  error?: string;
}

/**
 * The message box, as Flutter's: a text field, then a paperclip (a file) and a photo
 * button (when `configure` was given `pickAttachment`) and the near-black "Send" button
 * with its paper plane. Files upload as soon as they're picked; Send queues the message.
 */
export function Composer({ onSend, initialText, disabled }: { onSend: (body: string, attachments: OutgoingAttachment[]) => void; initialText?: string; disabled?: boolean }) {
  const ui = useAgent44Ui();
  const { palette, strings } = ui;
  const [text, setText] = useState(initialText ?? '');
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string>();
  const seq = useRef(0);
  const uploading = pending.some((p) => !p.uploaded && !p.error);
  const ready = pending.filter((p) => p.uploaded).map((p) => p.uploaded!);
  const canSend = !disabled && !uploading && (text.trim() !== '' || ready.length > 0);

  const send = () => {
    if (!canSend) return;
    onSend(text.trim(), ready);
    setText('');
    setPending([]);
    setError(undefined);
  };

  const pick = async (kind: 'photo' | 'file') => {
    const picker = ui.pickAttachment;
    if (!picker) return;
    if (pending.length >= ConversationsApi.maxAttachments) {
      setError(strings.attachmentLimit);
      return;
    }
    let file;
    try {
      file = await picker(kind);
    } catch {
      setError(strings.attachmentPickFailed);
      return;
    }
    if (!file) return;
    const type = file.type && ConversationsApi.allowedTypes.has(file.type) ? file.type : ConversationsApi.contentTypeFor(file.name);
    if (!type) {
      setError(strings.attachmentUnsupported);
      return;
    }
    if (file.size !== undefined && file.size > ConversationsApi.maxAttachmentBytes) {
      setError(strings.attachmentTooLarge);
      return;
    }
    setError(undefined);
    const key = `p${++seq.current}`;
    const item: Pending = { key, name: file.name, type, localUri: file.uri };
    setPending((list) => [...list, item]);
    try {
      const uploaded = await ui.client.conversations.upload({ uri: file.uri, name: file.name, type, size: file.size });
      setPending((list) =>
        list.map((p) => (p.key === key ? { ...p, uploaded: { ...uploaded, localUri: type.startsWith('image/') ? file.uri : undefined } } : p)),
      );
    } catch (e) {
      const message =
        e instanceof Agent44Error && e.statusCode === 413 ? strings.attachmentTooLarge : e instanceof Agent44Error && e.statusCode === 415 ? strings.attachmentUnsupported : ui.describe(e);
      setPending((list) => list.map((p) => (p.key === key ? { ...p, error: message } : p)));
    }
  };

  return (
    <View style={[styles.wrap, { backgroundColor: palette.card, borderColor: palette.border }]}>
      {pending.length > 0 ? (
        <View style={styles.pending}>
          {pending.map((p) => (
            <View key={p.key} style={[styles.chip, { backgroundColor: palette.chip, borderColor: p.error ? palette.danger : palette.border }]}>
              {p.type.startsWith('image/') ? (
                <Image source={{ uri: p.localUri }} style={styles.thumb} />
              ) : (
                <Glyph name="file" size={16} color={palette.muted} />
              )}
              <Txt variant="tiny" numberOfLines={1} style={styles.chipName}>
                {p.error ?? p.name}
              </Txt>
              {!p.uploaded && !p.error ? <ActivityIndicator size="small" color={palette.muted} /> : null}
              <Pressable
                onPress={() => setPending((list) => list.filter((x) => x.key !== p.key))}
                accessibilityRole="button"
                accessibilityLabel={`${strings.deleteUnsent} ${p.name}`}
                hitSlop={8}
              >
                <Glyph name="close" size={12} color={palette.muted} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {error ? (
        <Txt variant="small" tone="danger" style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={strings.composerHint}
        placeholderTextColor={palette.muted}
        multiline
        maxLength={10000}
        editable={!disabled}
        accessibilityLabel={strings.composerHint}
        style={[styles.input, { color: palette.text }, ui.fontFamily ? { fontFamily: ui.fontFamily } : null]}
      />
      <View style={styles.actions}>
        {ui.pickAttachment ? (
          <>
            <Pressable
              onPress={() => void pick('file')}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={strings.attach}
              style={({ pressed }) => [styles.attach, pressed && { backgroundColor: palette.chip }]}
            >
              <Glyph name="paperclip" size={22} color={palette.muted} />
            </Pressable>
            <Pressable
              onPress={() => void pick('photo')}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={strings.attachPhotoTooltip}
              style={({ pressed }) => [styles.attach, pressed && { backgroundColor: palette.chip }]}
            >
              <Glyph name="photo" size={22} color={palette.muted} />
            </Pressable>
          </>
        ) : null}
        <View style={styles.spacer} />
        {/* Presses to 0.94 and springs back (M11). */}
        <PressScale
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel={strings.send}
          accessibilityState={{ disabled: !canSend }}
          style={[styles.send, { backgroundColor: canSend ? palette.strong : palette.chip }]}
        >
          <Txt variant="label" style={{ color: canSend ? palette.onStrong : palette.muted }}>
            {strings.send}
          </Txt>
          <Glyph name="send" size={16} color={canSend ? palette.onStrong : palette.muted} />
        </PressScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Shrinks (the text scrolls) when the keyboard leaves less room than a long message needs, so Send stays in view.
  wrap: { flexShrink: 1, marginHorizontal: 12, marginBottom: 8, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8 },
  pending: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 200 },
  chipName: { flexShrink: 1 },
  thumb: { width: 22, height: 22, borderRadius: 4 },
  error: { marginBottom: 4 },
  input: { flexShrink: 1, fontSize: 15, lineHeight: 21, minHeight: 24, maxHeight: 140, paddingVertical: 4, paddingHorizontal: 0, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginStart: -8 },
  spacer: { flex: 1 },
  attach: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  // 44pt high, as Flutter's: a comfortable target.
  send: { borderRadius: 14, paddingHorizontal: 16, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});

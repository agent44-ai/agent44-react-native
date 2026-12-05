import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import type { AskFailure, AskSource } from '../../models/help';
import { Card, KeyboardAware, PrimaryButton, Row, Section, TopBar, Txt, useKeyboardCrowded } from '../common';
import { useAgent44Ui } from '../context';
import { Glyph } from '../glyph';
import { format } from '../strings';

interface Answer {
  question: string;
  text: string;
  sources: AskSource[];
  state: 'streaming' | 'done' | 'noAnswer' | 'failed';
  failure?: { limited: boolean; message: string; reason: AskFailure };
}

/** Ask AI: an answer written from the help center's articles as it streams in, with its sources. */
export function AskAiScreen({ question: initialQuestion }: { question?: string }) {
  const ui = useAgent44Ui();
  const crowded = useKeyboardCrowded();
  const { palette, strings } = ui;
  const [input, setInput] = useState('');
  const [answer, setAnswer] = useState<Answer>();
  const [intro, setIntro] = useState<string>();
  const run = useRef(0);

  useEffect(() => {
    ui.client.help.info().then(
      (info) => setIntro(info?.aiIntro || undefined),
      () => undefined,
    );
    if (initialQuestion && initialQuestion.trim().length >= 3) void ask(initialQuestion);
    return () => {
      run.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ask = async (question: string) => {
    const q = question.trim();
    if (q === '') return;
    const id = ++run.current;
    let current: Answer = { question: q, text: '', sources: [], state: 'streaming' };
    setAnswer(current);
    setInput('');
    for await (const event of ui.client.help.ask(q)) {
      if (id !== run.current) return;
      switch (event.type) {
        case 'sources':
          // A second, empty list after text means the model declined: clear what was shown.
          current = { ...current, sources: event.sources, ...(event.sources.length === 0 && current.text ? { text: '' } : {}) };
          break;
        case 'delta':
          current = { ...current, text: current.text + event.text };
          break;
        case 'done':
          current = { ...current, state: event.answered ? 'done' : 'noAnswer' };
          break;
        case 'failed':
          current = { ...current, state: 'failed', failure: { limited: event.limited, message: event.message, reason: event.reason } };
          break;
      }
      setAnswer(current);
    }
  };

  const failureText = (f: NonNullable<Answer['failure']>): string =>
    f.reason === 'rejected' ? f.message : f.reason === 'network' ? strings.offline : f.reason === 'interrupted' ? strings.askAiInterrupted : strings.somethingWentWrong;

  const busy = answer?.state === 'streaming';
  return (
    <View style={styles.fill}>
      {crowded ? null : <TopBar title={strings.askAi} />}
      <KeyboardAware>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!answer ? (
            <View style={styles.intro}>
              <Glyph name="sparkle" size={32} color={palette.brandText} />
              <Txt tone="muted" style={styles.center}>
                {intro ?? strings.askAiHint}
              </Txt>
            </View>
          ) : (
            <>
              <View style={[styles.question, { backgroundColor: palette.brandTint }]}>
                <Txt style={{ color: palette.onBrandTint }}>{answer.question}</Txt>
              </View>
              <Card style={styles.answer}>
                {answer.text ? (
                  <Txt selectable accessibilityLiveRegion="polite">
                    {renderCited(answer.text, answer.sources, palette.brandText, (s) => openSource(s))}
                  </Txt>
                ) : null}
                {busy && !answer.text ? <ActivityIndicator color={palette.muted} /> : null}
                {answer.state === 'noAnswer' ? <Txt tone="muted">{strings.askAiNoAnswer}</Txt> : null}
                {answer.state === 'failed' && answer.failure ? <Txt tone="muted">{failureText(answer.failure)}</Txt> : null}
              </Card>
              {answer.sources.length > 0 && answer.state !== 'noAnswer' ? (
                <Section label={strings.sources}>
                  <Card>
                    {answer.sources.map((s, i) => (
                      <Row key={s.n} glyph="document" title={`${s.n}. ${s.title}`} subtitle={s.heading} onPress={() => openSource(s)} last={i === answer.sources.length - 1} />
                    ))}
                  </Card>
                </Section>
              ) : null}
              {answer.state === 'noAnswer' || answer.state === 'failed' ? (
                <PrimaryButton
                  label={strings.contactTeam}
                  glyph="chat"
                  onPress={() => {
                    void ui.client.help.trackContactClick();
                    ui.contactTeam();
                  }}
                />
              ) : null}
            </>
          )}
        </ScrollView>
        <View style={[styles.composer, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={strings.askAiHint}
            placeholderTextColor={palette.muted}
            maxLength={300}
            editable={!busy}
            onSubmitEditing={() => void ask(input)}
            returnKeyType="send"
            accessibilityLabel={strings.askAiHint}
            style={[styles.input, { color: palette.text }, ui.fontFamily ? { fontFamily: ui.fontFamily } : null]}
          />
          <Pressable
            onPress={() => void ask(input)}
            disabled={busy || input.trim().length < 3}
            accessibilityRole="button"
            accessibilityLabel={strings.askAi}
            style={[styles.send, { backgroundColor: palette.strong, opacity: busy || input.trim().length < 3 ? 0.35 : 1 }]}
          >
            <Glyph name="send" size={16} color={palette.onStrong} />
          </Pressable>
        </View>
      </KeyboardAware>
    </View>
  );

  function openSource(s: AskSource) {
    if (s.articleId) void ui.nav.push({ name: 'article', articleId: s.articleId, title: s.title, url: s.href });
    else ui.openLink(s.href);
  }

  function renderCited(text: string, sources: AskSource[], color: string, onPress: (s: AskSource) => void) {
    return text.split(/(\[\d+\])/g).map((part, i) => {
      const m = /^\[(\d+)\]$/.exec(part);
      const source = m ? sources.find((s) => s.n === Number(m[1])) : undefined;
      if (!source) return part;
      return (
        <Txt key={i} variant="small" style={{ color, fontWeight: '600' }} onPress={() => onPress(source)} accessibilityRole="link" accessibilityLabel={format.citation(strings, source.n, source.title)}>
          {` [${source.n}]`}
        </Txt>
      );
    });
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  intro: { alignItems: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 24 },
  center: { textAlign: 'center' },
  question: { alignSelf: 'flex-end', maxWidth: '84%', borderRadius: 18, borderBottomEndRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  answer: { padding: 14, gap: 10 },
  composer: { flexDirection: 'row', alignItems: 'center', margin: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingStart: 14, paddingEnd: 6, minHeight: 56 },
  input: { flex: 1, fontSize: 15, paddingVertical: 10 },
  send: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});

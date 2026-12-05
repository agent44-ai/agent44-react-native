import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import type { PickerChoice, PickerContent } from '../../models/content';
import { Txt } from '../common';
import { useAgent44Ui } from '../context';
import { Enter, motion, motionSwitch, PressScale } from '../motion';

export interface QuickRepliesProps {
  picker: PickerContent;
  /** Undefined while an answer is on its way: the chips can't be tapped. */
  onChoose?: (choice: PickerChoice) => void;
}

/**
 * A question's choices as chips over the message box (a picker with `style:
 * 'quick_replies'`): shown for the newest message only, until it's answered. A tap sends the
 * choice's label as the user's message; typing works too. While that answer is on its way the
 * tapped chip keeps its look and the others fade out (M9).
 */
export function QuickReplies({ picker, onChoose }: QuickRepliesProps) {
  const { palette } = useAgent44Ui();
  const [chosen, setChosen] = useState<string>();
  // The chips come back if the answer couldn't be sent.
  const enabled = onChoose !== undefined;
  useEffect(() => {
    if (enabled) setChosen(undefined);
  }, [enabled]);
  return (
    <View style={styles.row} accessibilityLabel={picker.text}>
      {/* The chips rise in one after another, 30 ms apart, and press in under the finger (M9). */}
      {picker.choices.map((choice, i) => {
        const isChosen = choice.value === chosen;
        const leaving = chosen !== undefined && !isChosen;
        return (
          <Enter key={choice.value} kind="chip" delay={i * motion.chipStagger}>
            <Leaving leaving={leaving}>
              <PressScale
                scale={0.97}
                onPress={
                  onChoose && chosen === undefined
                    ? () => {
                        setChosen(choice.value);
                        onChoose(choice);
                      }
                    : undefined
                }
                disabled={!onChoose || chosen !== undefined}
                accessibilityRole="button"
                accessibilityLabel={choice.label}
                accessibilityState={{ disabled: !onChoose || chosen !== undefined }}
                accessibilityElementsHidden={leaving}
                importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
                style={[styles.chip, { backgroundColor: palette.card, borderColor: palette.brandFill }]}
              >
                <Txt variant="bodyStrong" style={{ color: onChoose || isChosen ? palette.brandText : palette.muted }}>
                  {choice.icon ? `${choice.icon} ${choice.label}` : choice.label}
                </Txt>
              </PressScale>
            </Leaving>
          </Enter>
        );
      })}
    </View>
  );
}

/** Fades a chip that wasn't tapped out over `micro`. */
function Leaving({ leaving, children }: { leaving: boolean; children: ReactNode }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!motionSwitch.animate) {
      opacity.setValue(leaving ? 0 : 1);
      return;
    }
    const run = Animated.timing(opacity, {
      toValue: leaving ? 0 : 1,
      duration: motion.micro,
      easing: motion.leave,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [leaving, opacity]);
  return (
    <Animated.View style={{ opacity }} pointerEvents={leaving ? 'none' : 'auto'} testID={leaving ? 'a44-chip-leaving' : undefined}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  // 44 points to tap, whatever the label's size.
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
});

import { StyleSheet, View } from 'react-native';

import type { PickerChoice, PickerContent } from '../../models/content';
import { Txt } from '../common';
import { useAgent44Ui } from '../context';
import { Enter, motion, PressScale } from '../motion';

export interface QuickRepliesProps {
  picker: PickerContent;
  /** Undefined while an answer is on its way: the chips can't be tapped. */
  onChoose?: (choice: PickerChoice) => void;
}

/**
 * A question's choices as chips over the message box (a picker with `style:
 * 'quick_replies'`): shown for the newest message only, until it's answered. A tap sends the
 * choice's label as the user's message; typing works too.
 */
export function QuickReplies({ picker, onChoose }: QuickRepliesProps) {
  const { palette } = useAgent44Ui();
  return (
    <View style={styles.row} accessibilityLabel={picker.text}>
      {/* The chips rise in one after another, 30 ms apart, and press in under the finger (M9). */}
      {picker.choices.map((choice, i) => (
        <Enter key={choice.value} kind="chip" delay={i * motion.chipStagger}>
        <PressScale
          scale={0.97}
          onPress={onChoose ? () => onChoose(choice) : undefined}
          disabled={!onChoose}
          accessibilityRole="button"
          accessibilityLabel={choice.label}
          accessibilityState={{ disabled: !onChoose }}
          style={[styles.chip, { backgroundColor: palette.card, borderColor: palette.brandFill }]}
        >
          <Txt variant="bodyStrong" style={{ color: onChoose ? palette.brandText : palette.muted }}>
            {choice.icon ? `${choice.icon} ${choice.label}` : choice.label}
          </Txt>
        </PressScale>
        </Enter>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  // 44 points to tap, whatever the label's size.
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
});

import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { parseMessageContent, type PickerContent } from '../src/models/content';
import { makePalette } from '../src/theme/theme';
import { Agent44UiContext, type Agent44Ui } from '../src/ui/context';
import { QuickReplies } from '../src/ui/messenger/QuickReplies';
import { defaultStrings } from '../src/ui/strings';

import { Enter, motion, motionSwitch } from '../src/ui/motion';

// The motion contract (agent44-nextjs docs/sdk/motion.md): the same numbers as every client.
describe('motion', () => {
  it('uses the contract tokens', () => {
    expect([motion.micro, motion.short, motion.medium, motion.long, motion.exit]).toEqual([120, 200, 280, 340, 240]);
    expect([motion.typingLoop, motion.scanLoop, motion.blinkLoop, motion.skeletonLoop]).toEqual([1200, 1800, 5500, 1200]);
    expect([motion.chipStagger, motion.messageStagger, motion.maxStaggerSteps, motion.skeletonDelay]).toEqual([30, 40, 3, 300]);
  });

  it('springs back with stiffness 380 and damping ratio 0.8', () => {
    expect(motion.spring.stiffness).toBe(380);
    expect(motion.spring.damping / (2 * Math.sqrt(motion.spring.stiffness * motion.spring.mass))).toBeCloseTo(0.8);
  });

  it('draws what it brings in, and draws it in place when motion is off', () => {
    motionSwitch.animate = false;
    try {
      render(
        <Enter>
          <Text>Hello</Text>
        </Enter>,
      );
      expect(screen.getByText('Hello')).toBeTruthy();
    } finally {
      motionSwitch.animate = true;
    }
  });

  it('eases on the contract curves', () => {
    // easeOutCubic is past halfway at a quarter; easeInCubic barely started; easeInOutCubic is symmetric.
    expect(motion.enter(0.25)).toBeGreaterThan(0.5);
    expect(motion.leave(0.25)).toBeLessThan(0.1);
    expect(motion.move(0.5)).toBeCloseTo(0.5, 2);
  });

  it('keeps a tapped quick reply and fades the others out, until the answer is back', () => {
    const ui = { palette: makePalette('#2F6BFF', false), strings: defaultStrings } as unknown as Agent44Ui;
    const picker = parseMessageContent({
      type: 'picker',
      id: 'topic',
      text: 'Pick one',
      style: 'quick_replies',
      choices: [
        { value: 'a', label: 'A bug' },
        { value: 'b', label: 'A question' },
      ],
    }) as PickerContent;
    const choose = jest.fn();
    const view = (onChoose?: typeof choose) => (
      <Agent44UiContext.Provider value={ui}>
        <QuickReplies picker={picker} onChoose={onChoose} />
      </Agent44UiContext.Provider>
    );
    const { rerender } = render(view(choose));
    expect(screen.queryByTestId('a44-chip-leaving')).toBeNull();
    fireEvent.press(screen.getByLabelText('A bug'));
    expect(choose).toHaveBeenCalledTimes(1);
    rerender(view(undefined));
    expect(screen.getAllByTestId('a44-chip-leaving')).toHaveLength(1);
    expect(screen.getByLabelText('A bug')).toBeTruthy();
    // The answer couldn't be sent: every chip comes back.
    rerender(view(choose));
    expect(screen.queryByTestId('a44-chip-leaving')).toBeNull();
  });
});

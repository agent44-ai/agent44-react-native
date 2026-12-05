import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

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
});

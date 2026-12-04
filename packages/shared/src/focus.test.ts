import { describe, expect, it } from 'vitest';
import { focusAdvance, focusClock, focusMode, focusToggle, newFocus } from './focus';

describe('focus timer', () => {
  it('counts a pomodoro down and goes on to the break, then the next round', () => {
    let f = focusToggle(newFocus(), 0);
    expect(focusClock(f, 0)).toBe('25:00');
    expect(focusClock(f, 61)).toBe('23:59');
    let step = focusAdvance(f, 25 * 60 + 2);
    expect(step.ended).toBe(true);
    f = step.focus;
    expect([f.onBreak, f.rounds]).toEqual([true, 1]);
    expect(focusClock(f, 25 * 60 + 2)).toBe('04:58');
    step = focusAdvance(f, 30 * 60);
    expect([step.focus.onBreak, step.focus.started]).toEqual([false, 30 * 60]);
  });

  it('pauses, counts up on the stopwatch and stops a timer at its end', () => {
    let f = focusToggle(focusMode(newFocus(), 'chrono'), 10);
    f = focusToggle(f, 70);
    expect(focusClock(f, 500)).toBe('01:00');
    const timer = focusToggle({ ...focusMode(newFocus(), 'timer'), minutes: 1 }, 0);
    const step = focusAdvance(timer, 61);
    expect([step.ended, step.focus.started, focusClock(step.focus, 61)]).toEqual([true, null, '01:00']);
  });
});

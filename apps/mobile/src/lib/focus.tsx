/**
 * The focus timer, one for the whole app (as on the computer): it keeps counting while you move
 * between screens, and on the wall clock, so it also counts while the app is in the background.
 */
import { focusAdvance, newFocus, type Focus } from '@helix-study/shared';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { successFeedback } from '../components/motion';

const now = () => Date.now() / 1000;

const Context = createContext<{ focus: Focus; now: number; set: (change: (f: Focus, now: number) => Focus) => void } | null>(null);

export function FocusProvider({ children }: { children: ReactNode }) {
  const [focus, setFocus] = useState(newFocus);
  const [time, setTime] = useState(now);
  const running = focus.started !== null;
  // A tick a quarter of a second while it runs; nothing while it doesn't.
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      const t = now();
      setTime(t);
      setFocus((f) => {
        const step = focusAdvance(f, t);
        if (step.ended) successFeedback();
        return step.focus;
      });
    }, 250);
    return () => clearInterval(tick);
  }, [running]);
  const set = (change: (f: Focus, now: number) => Focus) => {
    const t = now();
    setTime(t);
    setFocus((f) => change(f, t));
  };
  return <Context.Provider value={{ focus, now: time, set }}>{children}</Context.Provider>;
}

export function useFocusTimer() {
  const value = useContext(Context);
  if (!value) throw new Error('useFocusTimer outside FocusProvider');
  return value;
}

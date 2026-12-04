/**
 * The focus timer over the pixel sunset, at the top of every section (as on the computer): a
 * pomodoro, a stopwatch or a timer. The time gone fills the card from below; while it runs,
 * rings leave the button (still when animations are off).
 */
import { focusClock, focusElapsed, focusLength, focusMode, focusReset, focusToggle, type FocusMode } from '@helix-study/shared';
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useApp } from '../lib/app';
import { useFocusTimer } from '../lib/focus';
import { brand, fonts, radius, space } from '../lib/theme';
import { PixelSunset } from './brand';
import { Txt } from './ui';

const MODES: FocusMode[] = ['pomodoro', 'chrono', 'timer'];

export function FocusCard({ height, style }: { height: number; style?: StyleProp<ViewStyle> }) {
  const { t, motion } = useApp();
  const { focus, now, set } = useFocusTimer();
  const running = focus.started !== null;
  const len = focusLength(focus);
  const fill = len === null ? 0 : Math.min(1, focusElapsed(focus, now) / len);
  const idleTimer = focus.mode === 'timer' && !running && focus.banked === 0;
  const undoable = running || focus.banked > 0 || focus.rounds > 0 || focus.onBreak;
  const phase =
    focus.mode === 'pomodoro'
      ? focus.onBreak
        ? t.focusPhase.break
        : `${t.focusPhase.work} · ${(focus.rounds % 4) + 1}/4`
      : focus.mode === 'chrono'
        ? t.focusPhase.spent
        : idleTimer
          ? t.focusPhase.set
          : t.focusPhase.left;

  return (
    <View style={[{ height, borderRadius: radius.lg, overflow: 'hidden' }, style]}>
      <PixelSunset height={height} horizon={0.72} sunR={0.32} style={{ position: 'absolute', left: 0, right: 0, top: 0 }} />
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.38)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${fill * 100}%`, backgroundColor: 'rgba(250,246,237,0.1)' }} />
      <View style={{ flex: 1, padding: space(2.5), justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: 'rgba(0,0,0,0.28)', borderRadius: radius.full, padding: 2 }}>
          {MODES.map((mode) => (
            <Pressable
              key={mode}
              accessibilityRole="tab"
              accessibilityState={{ selected: focus.mode === mode }}
              onPress={() => set((f) => focusMode(f, mode))}
              style={{ paddingHorizontal: space(2.5), paddingVertical: 3, borderRadius: radius.full, backgroundColor: focus.mode === mode ? 'rgba(250,246,237,0.18)' : 'transparent' }}
            >
              <Txt variant="caption" color={focus.mode === mode ? brand.amber : brand.amberMuted}>
                {t.focusModes[mode]}
              </Txt>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(2) }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1) }}>
              <Txt accessibilityLiveRegion="none" style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 32, color: brand.amber, fontVariant: ['tabular-nums'] }}>
                {focusClock(focus, now)}
              </Txt>
              {idleTimer && (
                <>
                  <Round icon={Minus} label={t.focusShorter} onPress={() => set((f) => ({ ...f, minutes: Math.max(1, f.minutes - 1) }))} />
                  <Round icon={Plus} label={t.focusLonger} onPress={() => set((f) => ({ ...f, minutes: Math.min(180, f.minutes + 1) }))} />
                </>
              )}
            </View>
            <Txt variant="caption" color={brand.amberMuted}>
              {phase}
            </Txt>
          </View>
          {undoable && <Round icon={RotateCcw} label={t.focusReset} onPress={() => set(focusReset)} />}
          <View>
            {running && motion && <Ripples />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={running ? t.focusPause : t.focusStart}
              onPress={() => set(focusToggle)}
              style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.amber, transform: [{ scale: pressed ? 0.92 : 1 }] })}
            >
              {running ? <Pause size={16} color={brand.ink} fill={brand.ink} /> : <Play size={16} color={brand.ink} fill={brand.ink} style={{ marginLeft: 2 }} />}
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

function Round({ icon: Icon, label, onPress }: { icon: typeof Play; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={{ padding: 6 }}>
      <Icon size={16} color={brand.amber} />
    </Pressable>
  );
}

/** Two rings leaving the button, again and again. */
function Ripples() {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withRepeat(withTiming(1, { duration: 1700, easing: Easing.linear }), -1));
    return () => cancelAnimation(p);
  }, [p]);
  const a = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - p.value), transform: [{ scale: 1 + 0.8 * p.value }] }));
  const b = useAnimatedStyle(() => {
    const s = (p.value + 0.5) % 1;
    return { opacity: 0.5 * (1 - s), transform: [{ scale: 1 + 0.8 * s }] };
  });
  const style = { position: 'absolute' as const, width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: brand.amber };
  return (
    <>
      <Animated.View pointerEvents="none" style={[style, a]} />
      <Animated.View pointerEvents="none" style={[style, b]} />
    </>
  );
}

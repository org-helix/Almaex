/**
 * Small, sober motion at the Dusk tempos (150 ms for states, 200 ms for panels): a check
 * that pops, and a burst of ink for the moments worth it (a session finished, a goal
 * reached). Reanimated follows the system's "reduce motion" setting by itself.
 */
import * as Haptics from 'expo-haptics';
import { Circle, CircleCheck, Square, SquareCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useApp } from '../../lib/app';
import { motion, space } from '../../lib/theme';

export const tapFeedback = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
export const successFeedback = () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

/** A checkbox (round for tasks, square in notes) that pops when ticked. */
export function AnimatedCheck({
  checked,
  onToggle,
  label,
  shape = 'circle',
  size = 22,
  disabled = false,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  shape?: 'circle' | 'square';
  size?: number;
  disabled?: boolean;
}) {
  const { colors, motion: animate } = useApp();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const On = shape === 'circle' ? CircleCheck : SquareCheck;
  const Off = shape === 'circle' ? Circle : Square;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        if (!checked && animate) {
          scale.set(
            withSequence(withTiming(0.6, { duration: 60 }), withTiming(1.15, { duration: motion.fast }), withTiming(1, { duration: 90 })),
          );
        }
        if (!checked) tapFeedback();
        onToggle();
      }}
      style={{ padding: space(1) }}
    >
      <Animated.View style={style}>{checked ? <On size={size} color={colors.accent} /> : <Off size={size} color={colors.muted} />}</Animated.View>
    </Pressable>
  );
}

const PARTICLES = 10;

function Particle({ index, color }: { index: number; color: string }) {
  const p = useSharedValue(0);
  const angle = (Math.PI * 2 * index) / PARTICLES + (index % 2 ? 0.2 : -0.1);
  const distance = 44 + (index % 3) * 14;
  useEffect(() => {
    p.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });
  }, [p]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - p.value,
    transform: [
      { translateX: Math.cos(angle) * distance * p.value },
      { translateY: Math.sin(angle) * distance * p.value },
      { scale: 1 - 0.5 * p.value },
    ],
  }));
  return <Animated.View style={[{ position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: color }, style]} />;
}

/**
 * A burst of ink from the middle of its parent, each time `fire` changes (and is not 0),
 * with the success vibration. Place it inside a relatively positioned view.
 */
export function Burst({ fire }: { fire: number }) {
  const { colors } = useApp();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!fire) return;
    successFeedback();
    const timer = setTimeout(() => setShown(0), 700);
    // The burst re-mounts its particles for each firing.
    requestAnimationFrame(() => setShown(fire));
    return () => clearTimeout(timer);
  }, [fire]);
  if (!shown) return null;
  const inks = [colors.ink.accent, colors.ink.blush, colors.ink.green, colors.ink.blue, colors.ink.text];
  return (
    <View key={shown} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: PARTICLES }, (_, i) => (
        <Particle key={i} index={i} color={inks[i % inks.length]!} />
      ))}
    </View>
  );
}

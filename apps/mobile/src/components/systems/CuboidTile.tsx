/** A system's block on the shelf: it lifts when touched, its shadow shrinking under it. */
import { Brain, CalendarCheck, GraduationCap, Lightbulb, NotebookPen, Repeat, Rocket, Timer, type LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useApp } from '../../lib/app';
import { motion, space } from '../../lib/theme';
import { Cuboid, CUBOID_BASE } from './Cuboid';

const icons: Record<string, LucideIcon> = {
  pomodoro: Timer,
  'active-recall': Brain,
  feynman: Lightbulb,
  'exam-prep': GraduationCap,
  cornell: NotebookPen,
  'weekly-review': CalendarCheck,
  'project-kickoff': Rocket,
};

/** A system's block, with its template's icon (a loop for one made from scratch). */
export function SystemCuboid({ template, size }: { template: string | null; size: number }) {
  return <Cuboid icon={(template && icons[template]) || Repeat} size={size} />;
}

/** A block with a label under it, lifted while pressed. */
export function CuboidTile({
  template,
  label,
  badge,
  onPress,
  accessibilityLabel,
}: {
  template: string | null;
  label: ReactNode;
  badge?: ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const { colors } = useApp();
  const { width } = useWindowDimensions();
  const lift = useSharedValue(0);
  const size = Math.min(170, Math.max(112, width / 7));

  const block = useAnimatedStyle(() => ({ transform: [{ translateY: -6 * lift.value }] }));
  const shadow = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 - 0.18 * lift.value }], opacity: 0.2 - 0.08 * lift.value }));
  const press = (to: number) => () => {
    lift.set(withTiming(to, { duration: motion.fast }));
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={press(1)}
      onPressOut={press(0)}
      style={{ alignItems: 'center', gap: space(2), paddingVertical: space(3) }}
    >
      <View style={{ alignItems: 'center', height: size * (CUBOID_BASE + 0.06) }}>
        <Animated.View
          style={[
            // Under the block's front corner.
            { position: 'absolute', top: size * (CUBOID_BASE - 0.06), width: size * 0.72, height: size * 0.08, borderRadius: size, backgroundColor: colors.shadow },
            shadow,
          ]}
        />
        <Animated.View style={block}>
          <SystemCuboid template={template} size={size} />
        </Animated.View>
      </View>
      {badge}
      {label}
    </Pressable>
  );
}

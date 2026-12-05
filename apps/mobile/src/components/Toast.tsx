import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';
import { Txt } from './ui';

export interface ToastMessage {
  text: string;
  action?: { label: string; run: () => void };
}

const DURATION = 5000;

/** A message at the bottom of the screen for a few seconds, with one action (Undo). */
export function Toast({ message, onHide }: { message: ToastMessage | null; onHide: () => void }) {
  const { colors, motion } = useApp();
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onHide, DURATION);
    return () => clearTimeout(timer);
  }, [message, onHide]);
  if (!message) return null;
  return (
    <Animated.View
      entering={motion ? FadeInDown.duration(200) : undefined}
      exiting={motion ? FadeOutDown.duration(150) : undefined}
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', left: space(4), right: space(4), bottom: space(4), alignItems: 'center' }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(4),
          maxWidth: 520,
          paddingLeft: space(4),
          paddingRight: space(2),
          minHeight: 52,
          borderRadius: radius.md,
          backgroundColor: colors.inverse,
        }}
      >
        <Txt color={colors.onInverse} style={{ flex: 1 }}>
          {message.text}
        </Txt>
        {message.action && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              message.action!.run();
              onHide();
            }}
            style={({ pressed }) => ({ paddingHorizontal: space(3), minHeight: 40, justifyContent: 'center', borderRadius: radius.sm, opacity: pressed ? 0.7 : 1 })}
          >
            <Txt variant="label" color={colors.inverseAccent}>
              {message.action.label}
            </Txt>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

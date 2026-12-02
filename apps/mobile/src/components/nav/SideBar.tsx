/**
 * The tab bar of wide screens: a floating panel on the left, off the edges, with the app's
 * name on top and Settings at the bottom. A red mark slides to the open section.
 */
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../lib/app';
import { motion, radius, space } from '../../lib/theme';
import { Txt } from '../ui';

const ITEM = 48;
const BOTTOM = ['settings'];

export function SideBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { colors, t } = useApp();
  const insets = useSafeAreaInsets();
  const [tops, setTops] = useState<Record<string, number>>({});
  // Settings sit in their own group at the bottom: its offset is added to their position.
  const [bottomTop, setBottomTop] = useState(0);
  const active = state.routes[state.index]!;
  const markTop = tops[active.key] === undefined ? undefined : tops[active.key]! + (BOTTOM.includes(active.name) ? bottomTop : 0);

  // The mark's position lives on the UI thread; it slides there when the section changes.
  const y = useSharedValue(-1);
  useEffect(() => {
    if (markTop === undefined) return;
    // First placement jumps; later ones slide.
    y.set(y.get() < 0 ? markTop : withTiming(markTop, { duration: motion.panel }));
  }, [markTop, y]);
  const mark = useAnimatedStyle(() => ({ opacity: y.value < 0 ? 0 : 1, transform: [{ translateY: Math.max(0, y.value) }] }));

  const item = (route: (typeof state.routes)[number]) => {
    const { options } = descriptors[route.key]!;
    const focused = route.key === active.key;
    const color = focused ? colors.text : colors.muted;
    const label = typeof options.title === 'string' ? options.title : route.name;
    const press = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigateToTab(route.key);
    };
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        onPress={press}
        onLayout={(e) => {
          const y = e.nativeEvent.layout.y;
          setTops((cur) => (cur[route.key] === y ? cur : { ...cur, [route.key]: y }));
        }}
        style={({ pressed }) => ({
          height: ITEM,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(3),
          paddingHorizontal: space(3),
          borderRadius: radius.md,
          backgroundColor: focused ? colors.selected : pressed ? colors.fill : 'transparent',
        })}
      >
        {options.tabBarIcon?.({ focused, color, size: 20 })}
        <Txt variant="label" color={color}>
          {label}
        </Txt>
      </Pressable>
    );
  };

  const main = state.routes.filter((r) => !BOTTOM.includes(r.name));
  const bottom = state.routes.filter((r) => BOTTOM.includes(r.name));

  return (
    <View
      style={{
        width: 232,
        margin: space(3),
        marginTop: insets.top + space(3),
        marginBottom: insets.bottom + space(3),
        padding: space(3),
        borderRadius: radius.lg,
        backgroundColor: colors.panel,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), padding: space(2), marginBottom: space(4) }}>
        <Image source={require('../../../assets/icon.png')} style={{ width: 32, height: 32 }} accessibilityIgnoresInvertColors />
        <Txt variant="titleS">{t.appName}</Txt>
      </View>
      {/* The tab list and its sliding mark share one positioned box. */}
      <View style={{ flex: 1 }}>
        <View style={{ gap: space(1) }}>{main.map(item)}</View>
        <View style={{ flex: 1 }} />
        <View style={{ gap: space(1) }} onLayout={(e) => setBottomTop(e.nativeEvent.layout.y)}>
          {bottom.map(item)}
        </View>
        {/* Drawn last, so it sits over the selected entry's background. */}
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', left: 0, top: 12, width: 3, height: ITEM - 24, borderRadius: 2, backgroundColor: colors.ink.accent, zIndex: 1 }, mark]}
        />
      </View>
    </View>
  );
}

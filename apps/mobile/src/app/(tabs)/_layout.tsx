import Feather from '@expo/vector-icons/Feather';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useApp } from '../../lib/app';

const icon =
  (name: ComponentProps<typeof Feather>['name']) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Feather name={name} color={color as string} size={size} />;
  };

export default function TabsLayout() {
  const { colors, t } = useApp();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.canvas },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        tabBarStyle: { backgroundColor: colors.panel, borderTopColor: colors.hairline },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Tabs.Screen name="notes" options={{ title: t.tabNotes, headerShown: false, tabBarIcon: icon('file-text') }} />
      <Tabs.Screen name="planning" options={{ title: t.tabPlanning, tabBarIcon: icon('calendar') }} />
      <Tabs.Screen name="systems" options={{ title: t.tabSystems, tabBarIcon: icon('repeat') }} />
      <Tabs.Screen name="settings" options={{ title: t.tabSettings, tabBarIcon: icon('settings') }} />
    </Tabs>
  );
}

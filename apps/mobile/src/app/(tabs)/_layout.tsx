import { router, Tabs } from 'expo-router';
import { CalendarDays, CalendarSync, FileText, Repeat, Settings, type LucideIcon } from 'lucide-react-native';
import { IconButton } from '../../components/ui';
import type { ColorValue } from 'react-native';
import { useApp } from '../../lib/app';
import { headerStyle } from '../../lib/nav';
import { fonts } from '../../lib/theme';

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon color={color as string} size={size} />;
  };

export default function TabsLayout() {
  const { colors, t } = useApp();
  return (
    <Tabs
      screenOptions={{
        ...headerStyle(colors, t.back),
        tabBarStyle: { backgroundColor: colors.panel, borderTopWidth: 0 },
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12 },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Tabs.Screen name="notes" options={{ title: t.tabNotes, headerShown: false, tabBarIcon: icon(FileText) }} />
      <Tabs.Screen
        name="planning"
        options={{
          title: t.tabPlanning,
          tabBarIcon: icon(CalendarDays),
          headerRight: () => <IconButton icon={CalendarSync} label={t.calendars} onPress={() => router.push('/calendars')} />,
        }}
      />
      <Tabs.Screen name="systems" options={{ title: t.tabSystems, tabBarIcon: icon(Repeat) }} />
      <Tabs.Screen name="settings" options={{ title: t.tabSettings, tabBarIcon: icon(Settings) }} />
    </Tabs>
  );
}

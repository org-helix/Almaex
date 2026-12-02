import { Stack } from 'expo-router';
import { useApp } from '../../../lib/app';

export default function NotesLayout() {
  const { colors, t } = useApp();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.canvas },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerBackTitle: t.back,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    />
  );
}

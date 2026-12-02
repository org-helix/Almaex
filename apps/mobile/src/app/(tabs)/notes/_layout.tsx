import { Stack } from 'expo-router';
import { useApp } from '../../../lib/app';
import { headerStyle } from '../../../lib/nav';

export default function NotesLayout() {
  const { colors, t } = useApp();
  return <Stack screenOptions={{ ...headerStyle(colors, t.back), contentStyle: { backgroundColor: colors.canvas } }} />;
}

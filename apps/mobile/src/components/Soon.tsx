import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { useApp } from '../lib/app';
import { space } from '../lib/theme';
import { Body, Heading } from './ui';

/** Placeholder for a module that is not built yet. */
export function Soon({ icon, text }: { icon: ComponentProps<typeof Feather>['name']; text: string }) {
  const { colors, t } = useApp();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(8), gap: space(3), backgroundColor: colors.canvas }}>
      <Feather name={icon} size={40} color={colors.accent} />
      <Heading>{t.soon}</Heading>
      <Body muted>{text}</Body>
    </View>
  );
}

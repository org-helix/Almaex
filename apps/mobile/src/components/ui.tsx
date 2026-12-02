/** The few building blocks every screen uses, in the Helix look. */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';

/** A scrolling page that stays above the keyboard. */
export function Screen({ children, edges = ['top', 'bottom'] }: { children: ReactNode; edges?: ('top' | 'bottom')[] }) {
  const { colors } = useApp();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={edges}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={{ padding: space(5), gap: space(4), flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const { colors } = useApp();
  return (
    <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 28, fontWeight: '700' }}>
      {children}
    </Text>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  const { colors } = useApp();
  return (
    <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 17, fontWeight: '600' }}>
      {children}
    </Text>
  );
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  const { colors } = useApp();
  return <Text style={{ color: muted ? colors.muted : colors.body, fontSize: 15, lineHeight: 22 }}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const { colors } = useApp();
  if (!children) return null;
  return (
    <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 14 }}>
      {children}
    </Text>
  );
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'danger';
  busy?: boolean;
  disabled?: boolean;
}) {
  const { colors } = useApp();
  const primary = kind === 'primary';
  const fg = primary ? colors.onAccent : kind === 'danger' ? colors.danger : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        paddingHorizontal: space(4),
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: primary ? colors.accent : colors.tile,
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: 16, fontWeight: '600' }}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, hint, ...input }: TextInputProps & { label: string; hint?: string }) {
  const { colors } = useApp();
  return (
    <View style={{ gap: space(1.5) }}>
      <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={{
          minHeight: 48,
          paddingHorizontal: space(3),
          borderRadius: radius.md,
          backgroundColor: colors.panel,
          borderWidth: 1,
          borderColor: colors.hairline,
          color: colors.text,
          fontSize: 16,
        }}
        {...input}
      />
      {hint ? <Text style={{ color: colors.muted, fontSize: 13 }}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useApp();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        minHeight: 40,
        paddingHorizontal: space(3.5),
        borderRadius: 999,
        justifyContent: 'center',
        backgroundColor: selected ? colors.accent : colors.panel,
        borderWidth: 1,
        borderColor: selected ? colors.accent : colors.hairline,
      }}
    >
      <Text style={{ color: selected ? colors.onAccent : colors.text, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>{children}</View>;
}

export function Card({ children }: { children: ReactNode }) {
  const { colors } = useApp();
  return <View style={{ backgroundColor: colors.panel, borderRadius: radius.lg, padding: space(4), gap: space(3) }}>{children}</View>;
}

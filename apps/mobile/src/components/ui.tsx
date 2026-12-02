/**
 * The building blocks every screen uses, in the Helix look (lib/theme.ts): Bricolage titles,
 * Geist text, translucent fills instead of borders, one red accent for actions.
 */
import type { LucideIcon } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../lib/app';
import { motion, radius, space, type } from '../lib/theme';

type Variant = keyof typeof type;

/** Text in one of the Dusk styles; the colour follows the style unless given. */
export function Txt({
  variant = 'body',
  color,
  style,
  ...props
}: TextProps & { variant?: Variant; color?: string; style?: StyleProp<TextStyle> }) {
  const { colors } = useApp();
  const fallback =
    variant === 'display' || variant === 'title' || variant === 'titleS' || variant === 'label' || variant === 'button'
      ? colors.text
      : variant === 'caption' || variant === 'eyebrow' || variant === 'labelS'
        ? colors.muted
        : colors.body;
  return <Text {...props} style={[type[variant], { color: color ?? fallback }, style]} />;
}

export const Title = ({ children }: { children: ReactNode }) => (
  <Txt variant="title" accessibilityRole="header">
    {children}
  </Txt>
);
export const Heading = ({ children }: { children: ReactNode }) => (
  <Txt variant="titleS" accessibilityRole="header">
    {children}
  </Txt>
);
export const Body = ({ children, muted }: { children: ReactNode; muted?: boolean }) => {
  const { colors } = useApp();
  return <Txt color={muted ? colors.muted : undefined}>{children}</Txt>;
};
export const Eyebrow = ({ children }: { children: ReactNode }) => <Txt variant="eyebrow">{children}</Txt>;

/** A scrolling page that stays above the keyboard. */
export function Screen({
  children,
  edges = ['top', 'bottom'],
  padded = true,
  wide = false,
}: {
  children: ReactNode;
  edges?: ('top' | 'bottom')[];
  padded?: boolean;
  /** Use the whole width of a tablet (galleries), instead of a reading column. */
  wide?: boolean;
}) {
  const { colors } = useApp();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }} edges={edges}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[
            { gap: space(4), flexGrow: 1, width: '100%', maxWidth: wide ? 1440 : 720, alignSelf: 'center' },
            padded && { padding: space(5) },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const { colors } = useApp();
  if (!children) return null;
  return (
    <Txt variant="bodyS" color={colors.danger} accessibilityRole="alert">
      {children}
    </Txt>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon: Icon,
  busy,
  disabled,
  compact,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { colors } = useApp();
  const fg = kind === 'primary' ? colors.onAccent : kind === 'danger' ? colors.danger : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: compact ? 40 : 48,
        paddingHorizontal: space(compact ? 3 : 4),
        borderRadius: radius.md,
        flexDirection: 'row',
        gap: space(2),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor:
          kind === 'primary'
            ? pressed
              ? colors.accentPressed
              : colors.accent
            : kind === 'ghost'
              ? pressed
                ? colors.fill
                : 'transparent'
              : pressed
                ? colors.fillHover
                : colors.fill,
        opacity: disabled ? 0.45 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {Icon && <Icon size={18} color={fg} />}
          <Txt variant={compact ? 'label' : 'button'} color={fg}>
            {label}
          </Txt>
        </>
      )}
    </Pressable>
  );
}

/** A square button holding one icon (headers, rows). */
export function IconButton({
  icon: Icon,
  label,
  onPress,
  color,
  size = 22,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
}) {
  const { colors } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: radius.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.fill : 'transparent',
      })}
    >
      <Icon size={size} color={color ?? colors.text} />
    </Pressable>
  );
}

/** A text field on a translucent fill, with the focus ring of the theme. */
export function Field({ label, hint, style, ...input }: TextInputProps & { label?: string; hint?: string }) {
  const { colors } = useApp();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: space(1.5) }}>
      {label ? <Txt variant="label">{label}</Txt> : null}
      <TextInput
        accessibilityLabel={label ?? input.placeholder}
        placeholderTextColor={colors.muted}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[
          type.body,
          {
            minHeight: 48,
            paddingHorizontal: space(3),
            paddingVertical: space(3),
            borderRadius: radius.md,
            backgroundColor: colors.fill,
            borderWidth: 2,
            borderColor: focused ? colors.ring : 'transparent',
            color: colors.text,
          },
          style,
        ]}
      />
      {hint ? <Txt variant="caption">{hint}</Txt> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, icon: Icon }: { label: string; selected: boolean; onPress: () => void; icon?: LucideIcon }) {
  const { colors } = useApp();
  const fg = selected ? colors.onAccent : colors.text;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 40,
        paddingHorizontal: space(3.5),
        borderRadius: radius.full,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(1.5),
        backgroundColor: selected ? colors.accent : pressed ? colors.fillHover : colors.fill,
      })}
    >
      {Icon && <Icon size={16} color={fg} />}
      <Txt variant="label" color={fg}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Two to four options, one selected (views of a screen). The selection slides between them. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors } = useApp();
  const [width, setWidth] = useState(0);
  const cell = width / options.length;
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: withTiming(index * cell, { duration: motion.panel }) }] }));
  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width - space(2))}
      style={{ flexDirection: 'row', backgroundColor: colors.fill, borderRadius: radius.md, padding: space(1) }}
    >
      {width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', top: space(1), bottom: space(1), left: space(1), width: cell, borderRadius: radius.sm, backgroundColor: colors.panel }, pill]}
        />
      )}
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={{ flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center' }}
          >
            <Txt variant="label" color={on ? colors.text : colors.muted}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Children in rows of `columns` equal cells (the last row is padded so cells keep their width). */
export function Grid({ columns, gap = space(3), children }: { columns: number; gap?: number; children: ReactNode[] }) {
  const rows: ReactNode[][] = [];
  children.forEach((child, i) => {
    if (i % columns === 0) rows.push([]);
    rows[rows.length - 1]!.push(child);
  });
  return (
    <View style={{ gap }}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap }}>
          {row.map((cell, c) => (
            <View key={c} style={{ flex: 1 }}>
              {cell}
            </View>
          ))}
          {Array.from({ length: columns - row.length }, (_, k) => (
            <View key={`pad${k}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useApp();
  return <View style={[{ backgroundColor: colors.panel, borderRadius: radius.lg, padding: space(4), gap: space(3) }, style]}>{children}</View>;
}

/** A tappable line of a list: icon, text, and whatever goes on the right. */
export function ListRow({
  icon: Icon,
  iconColor,
  title,
  subtitle,
  right,
  onPress,
  onLongPress,
  strike,
}: {
  icon?: LucideIcon;
  iconColor?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  strike?: boolean;
}) {
  const { colors } = useApp();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(3),
        minHeight: 52,
        paddingHorizontal: space(3),
        paddingVertical: space(2),
        borderRadius: radius.md,
        backgroundColor: pressed && onPress ? colors.fillHover : colors.fill,
      })}
    >
      {Icon && <Icon size={20} color={iconColor ?? colors.muted} />}
      <View style={{ flex: 1 }}>
        <Txt
          numberOfLines={2}
          color={strike ? colors.muted : colors.text}
          style={strike ? { textDecorationLine: 'line-through' } : undefined}
        >
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Progress({ value }: { value: number }) {
  const { colors } = useApp();
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const width = useSharedValue(pct);
  useEffect(() => {
    width.value = withTiming(pct, { duration: motion.panel });
  }, [pct, width]);
  const bar = useAnimatedStyle(() => ({ width: `${width.value}%` }));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={{ height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: 'hidden' }}
    >
      <Animated.View style={[{ height: '100%', backgroundColor: colors.accent }, bar]} />
    </View>
  );
}

/** Icon, title and a line of text, for an empty list or a screen still to come. */
export function Empty({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text: string; action?: ReactNode }) {
  const { colors } = useApp();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space(10), paddingHorizontal: space(6), gap: space(3) }}>
      <View style={{ width: 64, height: 64, borderRadius: radius.lg, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={28} color={colors.accent} />
      </View>
      <Txt variant="titleS" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      <Txt color={colors.muted} style={{ textAlign: 'center' }}>
        {text}
      </Txt>
      {action}
    </View>
  );
}

/** A panel that slides up from the bottom, for creating and editing one thing. */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { colors, t } = useApp();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable accessibilityLabel={t.cancel} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} />
        <View
          style={{
            backgroundColor: colors.panel,
            borderTopLeftRadius: radius.lg,
            borderTopRightRadius: radius.lg,
            maxHeight: '88%',
            width: '100%',
            maxWidth: 720,
            alignSelf: 'center',
            paddingBottom: insets.bottom + space(4),
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: space(2) }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: colors.hairline }} />
          </View>
          <View style={{ paddingHorizontal: space(5), paddingTop: space(3), paddingBottom: space(2) }}>
            <Txt variant="titleS" accessibilityRole="header">
              {title}
            </Txt>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space(5), gap: space(4), paddingBottom: space(4) }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingHorizontal: space(5), gap: space(2) }}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

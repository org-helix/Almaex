/**
 * A date or a time, picked with the system's own picker: a dialog on Android, the inline
 * picker on iOS.
 */
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { CalendarDays, Clock } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';
import { Txt } from './ui';

export function PickerField({
  label,
  value,
  mode,
  onChange,
  text,
}: {
  label: string;
  value: Date;
  mode: 'date' | 'time';
  onChange: (date: Date) => void;
  /** What to show, when not the default formatting. */
  text?: string;
}) {
  const { colors, lang } = useApp();
  const [open, setOpen] = useState(false);
  const shown =
    text ??
    (mode === 'time'
      ? value.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
      : value.toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'long' }));
  const Icon = mode === 'time' ? Clock : CalendarDays;

  const press = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode,
        is24Hour: lang === 'fr',
        onChange: (event, date) => event.type === 'set' && date && onChange(date),
      });
    } else setOpen((o) => !o);
  };

  return (
    <View style={{ gap: space(1.5), flex: 1 }}>
      {label ? <Txt variant="label">{label}</Txt> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ? `${label}: ${shown}` : shown}
        onPress={press}
        style={({ pressed }) => ({
          minHeight: 48,
          borderRadius: radius.md,
          paddingHorizontal: space(3),
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(2),
          backgroundColor: pressed ? colors.fillHover : colors.fill,
        })}
      >
        <Icon size={18} color={colors.muted} />
        <Txt color={colors.text}>{shown}</Txt>
      </Pressable>
      {open && Platform.OS === 'ios' && (
        <DateTimePicker
          value={value}
          mode={mode}
          display={mode === 'time' ? 'spinner' : 'inline'}
          locale={lang}
          minuteInterval={5}
          accentColor={colors.accent}
          themeVariant={colors.dark ? 'dark' : 'light'}
          onChange={(_e, date) => date && onChange(date)}
        />
      )}
    </View>
  );
}

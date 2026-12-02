import type { CalendarSub } from '@helix-study/shared';
import { useFocusEffect } from 'expo-router';
import { CalendarDays, Link, RefreshCw, Share as ShareIcon, Trash } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { Button, Card, ErrorText, Eyebrow, Field, IconButton, ListRow, Screen, Txt } from '../components/ui';
import { errorText, useApp } from '../lib/app';
import { space } from '../lib/theme';

/** Outside calendars to show in the planning, and the link that shows the planning in them. */
export default function Calendars() {
  const { api, t, colors } = useApp();
  const [subs, setSubs] = useState<CalendarSub[]>([]);
  const [feed, setFeed] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([api<CalendarSub[]>('/api/calendars'), api<{ url: string }>('/api/calendars/feed')]);
      setSubs(s);
      setFeed(f.url);
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await load();
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(false);
  };

  const add = () =>
    run(async () => {
      await api('/api/calendars', 'POST', { name: name.trim(), url: url.trim() });
      setName('');
      setUrl('');
    });

  return (
    <Screen edges={['bottom']}>
      <Card>
        <Eyebrow>{t.importTitle}</Eyebrow>
        <Txt variant="bodyS">{t.importHelp}</Txt>
        {subs.map((s) => (
          <ListRow
            key={s.id}
            icon={CalendarDays}
            iconColor={colors.link}
            title={s.name}
            subtitle={s.url.replace(/^https?:\/\//, '').slice(0, 48)}
            right={
              <IconButton
                icon={Trash}
                label={t.delete}
                color={colors.muted}
                size={18}
                onPress={() =>
                  Alert.alert(t.removeCalendarConfirm(s.name), undefined, [
                    { text: t.cancel, style: 'cancel' },
                    { text: t.delete, style: 'destructive', onPress: () => run(() => api(`/api/calendars/${s.id}`, 'DELETE')) },
                  ])
                }
              />
            }
          />
        ))}
        <Field label={t.calendarName} value={name} onChangeText={setName} placeholder={t.calendarNamePlaceholder} maxLength={100} />
        <Field
          label={t.calendarUrl}
          value={url}
          onChangeText={setUrl}
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Button label={t.addCalendar} onPress={add} busy={busy} disabled={!name.trim() || !url.trim()} />
      </Card>

      <ErrorText>{error}</ErrorText>

      <Card>
        <Eyebrow>{t.exportTitle}</Eyebrow>
        <Txt variant="bodyS">{t.exportHelp}</Txt>
        {feed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Link size={16} color={colors.muted} />
            <Txt variant="mono" color={colors.muted} numberOfLines={1} selectable style={{ flex: 1 }}>
              {feed}
            </Txt>
          </View>
        ) : null}
        <Button label={t.shareLink} icon={ShareIcon} kind="secondary" disabled={!feed} onPress={() => Share.share({ message: feed })} />
        <Button
          label={t.newLink}
          icon={RefreshCw}
          kind="ghost"
          disabled={busy || !feed}
          onPress={() =>
            Alert.alert(t.newLink, t.newLinkConfirm, [
              { text: t.cancel, style: 'cancel' },
              { text: t.ok, onPress: () => run(() => api('/api/calendars/feed', 'POST', {})) },
            ])
          }
        />
      </Card>
    </Screen>
  );
}

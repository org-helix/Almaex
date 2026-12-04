import { router } from 'expo-router';
import { CalendarSync, ChevronRight, LogOut, ShieldCheck, UserRound } from 'lucide-react-native';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { HorizonPanel, PanelText, SectionHero } from '../../components/brand';
import { brand } from '../../lib/theme';
import { Button, Card, Chip, ErrorText, Eyebrow, Field, ListRow, Row, Screen, Txt } from '../../components/ui';
import { ApiError, errorText, useApp } from '../../lib/app';
import { useWide } from '../../lib/layout';

export default function Settings() {
  const { t, user, server, lang, setLang, colors, setDark, signOut, motion, setMotion, menuRight, setMenuRight } = useApp();
  const wide = useWide();
  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Txt>{label}</Txt>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.accent, false: colors.fillHover }}
        thumbColor={colors.onAccent}
      />
    </View>
  );
  const chevron = <ChevronRight size={18} color={colors.muted} />;
  return (
    <Screen edges={[]}>
      <SectionHero eyebrow={t.heroSettings[0]} lead={t.heroSettings[1]} accent={t.heroSettings[2]} />
      <Card>
        <Eyebrow>{t.account}</Eyebrow>
        <Txt variant="titleS">{user?.name}</Txt>
        <Txt color={colors.muted}>{user?.email}</Txt>
        <Txt variant="caption">
          {t.server} : {server}
        </Txt>
      </Card>
      <View style={{ gap: 4 }}>
        <ListRow icon={UserRound} title={t.editProfile} right={chevron} onPress={() => router.push('/profile')} />
        <ListRow icon={CalendarSync} title={t.calendars} right={chevron} onPress={() => router.push('/calendars')} />
        {user?.isAdmin && <ListRow icon={ShieldCheck} title={t.admin} right={chevron} onPress={() => router.push('/admin')} />}
      </View>
      <PasswordCard />
      <Card>
        <Eyebrow>{t.appearance}</Eyebrow>
        {toggle(t.darkMode, colors.dark, setDark)}
        {toggle(t.animations, motion, setMotion)}
        <Txt variant="caption" color={colors.muted}>
          {t.animationsHint}
        </Txt>
        {wide && toggle(t.menuRight, menuRight, setMenuRight)}
        <Eyebrow>{t.language}</Eyebrow>
        <Row>
          <Chip label="Français" selected={lang === 'fr'} onPress={() => setLang('fr')} />
          <Chip label="English" selected={lang === 'en'} onPress={() => setLang('en')} />
        </Row>
      </Card>
      <HorizonPanel>
        <PanelText variant="eyebrow" muted>
          {t.principles}
        </PanelText>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <PanelText variant="display">0</PanelText>
          <View style={{ flex: 1, paddingBottom: 6 }}>
            <PanelText>{t.principlesZero}</PanelText>
          </View>
        </View>
        {t.principlesItems.map(([title, text]) => (
          <View key={title} style={{ gap: 2, paddingTop: 12, borderTopWidth: 1, borderTopColor: brand.amberLine }}>
            <PanelText variant="label">{title}</PanelText>
            <PanelText variant="bodyS" muted>
              {text}
            </PanelText>
          </View>
        ))}
      </HorizonPanel>
      <Button
        label={t.signOut}
        icon={LogOut}
        kind="danger"
        onPress={async () => {
          await signOut();
          router.replace('/welcome');
        }}
      />
    </Screen>
  );
}

/** Changing the password: the current one first. */
function PasswordCard() {
  const { api, t, colors } = useApp();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/api/me/password', 'POST', { current, next });
      setCurrent('');
      setNext('');
      setMessage(t.passwordChanged);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 403 ? t.wrongPassword : errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Eyebrow>{t.changePassword}</Eyebrow>
      <Field label={t.currentPassword} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
      <Field label={t.newPassword} hint={t.passwordHint} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
      <Button label={t.save} kind="secondary" onPress={submit} busy={busy} disabled={!current || next.length < 8} />
      {!!message && <Txt color={colors.muted}>{message}</Txt>}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

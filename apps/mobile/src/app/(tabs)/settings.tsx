import { router } from 'expo-router';
import { CalendarSync, ChevronRight, LogOut, UserRound } from 'lucide-react-native';
import { Switch, View } from 'react-native';
import { Button, Card, Chip, Eyebrow, ListRow, Row, Screen, Txt } from '../../components/ui';
import { useApp } from '../../lib/app';

export default function Settings() {
  const { t, user, server, lang, setLang, colors, setDark, signOut } = useApp();
  const chevron = <ChevronRight size={18} color={colors.muted} />;
  return (
    <Screen edges={[]}>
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
      </View>
      <Card>
        <Eyebrow>{t.appearance}</Eyebrow>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Txt>{t.darkMode}</Txt>
          <Switch
            accessibilityLabel={t.darkMode}
            value={colors.dark}
            onValueChange={setDark}
            trackColor={{ true: colors.accent, false: colors.fillHover }}
            thumbColor={colors.onAccent}
          />
        </View>
        <Eyebrow>{t.language}</Eyebrow>
        <Row>
          <Chip label="Français" selected={lang === 'fr'} onPress={() => setLang('fr')} />
          <Chip label="English" selected={lang === 'en'} onPress={() => setLang('en')} />
        </Row>
      </Card>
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

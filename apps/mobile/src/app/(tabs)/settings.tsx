import { router } from 'expo-router';
import { Switch, View } from 'react-native';
import { Body, Button, Card, Chip, Heading, Row, Screen } from '../../components/ui';
import { useApp } from '../../lib/app';

export default function Settings() {
  const { t, user, server, lang, setLang, colors, setDark, signOut } = useApp();
  return (
    <Screen edges={[]}>
      <Card>
        <Heading>{t.account}</Heading>
        <Body>
          {user?.name} · {user?.email}
        </Body>
        <Body muted>
          {t.server} : {server}
        </Body>
        <Button label={t.editProfile} kind="ghost" onPress={() => router.push('/profile')} />
      </Card>
      <Card>
        <Heading>{t.appearance}</Heading>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Body>{t.darkMode}</Body>
          <Switch
            accessibilityLabel={t.darkMode}
            value={colors.dark}
            onValueChange={setDark}
            trackColor={{ true: colors.accent, false: colors.tile }}
          />
        </View>
        <Body>{t.language}</Body>
        <Row>
          <Chip label="Français" selected={lang === 'fr'} onPress={() => setLang('fr')} />
          <Chip label="English" selected={lang === 'en'} onPress={() => setLang('en')} />
        </Row>
      </Card>
      <Button
        label={t.signOut}
        kind="danger"
        onPress={async () => {
          await signOut();
          router.replace('/welcome');
        }}
      />
    </Screen>
  );
}

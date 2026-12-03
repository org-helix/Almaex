import { router } from 'expo-router';
import { CalendarSync, ChevronRight, LogOut, UserRound } from 'lucide-react-native';
import { Switch, View } from 'react-native';
import { HorizonPanel, PanelText, SectionHero } from '../../components/brand';
import { brand } from '../../lib/theme';
import { Button, Card, Chip, Eyebrow, ListRow, Row, Screen, Txt } from '../../components/ui';
import { useApp } from '../../lib/app';

export default function Settings() {
  const { t, user, server, lang, setLang, colors, setDark, signOut } = useApp();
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

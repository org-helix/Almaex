import { router } from 'expo-router';
import { View } from 'react-native';
import { Body, Button, Screen, Title } from '../components/ui';
import { useApp } from '../lib/app';
import { space } from '../lib/theme';

export default function Welcome() {
  const { t, colors } = useApp();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: space(3) }}>
        <Body muted>{t.appName}</Body>
        <Title>{t.welcomeTitle}</Title>
        <Body>{t.welcomeBody}</Body>
      </View>
      <View style={{ gap: space(3) }}>
        <Button label={t.installServer} onPress={() => router.push('/install')} />
        <Body muted>{t.installHint}</Body>
        <View style={{ height: 1, backgroundColor: colors.hairline, marginVertical: space(1) }} />
        <Button label={t.haveServer} kind="ghost" onPress={() => router.push('/connect')} />
      </View>
    </Screen>
  );
}

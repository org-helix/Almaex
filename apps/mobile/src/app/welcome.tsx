import { router } from 'expo-router';
import { Server, Sparkles } from 'lucide-react-native';
import { Image, View } from 'react-native';
import { Button, Screen, Txt } from '../components/ui';
import { useApp } from '../lib/app';
import { space } from '../lib/theme';

export default function Welcome() {
  const { t, colors } = useApp();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: space(4) }}>
        <Image source={require('../../assets/icon.png')} style={{ width: 72, height: 72 }} accessibilityIgnoresInvertColors />
        <Txt variant="eyebrow">{t.appName}</Txt>
        <Txt variant="display" accessibilityRole="header">
          {t.welcomeTitle}
        </Txt>
        <Txt variant="bodyL">{t.welcomeBody}</Txt>
      </View>
      <View style={{ gap: space(3) }}>
        <Button label={t.installServer} icon={Sparkles} onPress={() => router.push('/install')} />
        <Txt variant="caption" style={{ textAlign: 'center' }}>
          {t.installHint}
        </Txt>
        <View style={{ height: 1, backgroundColor: colors.hairline, marginVertical: space(1) }} />
        <Button label={t.haveServer} icon={Server} kind="secondary" onPress={() => router.push('/connect')} />
      </View>
    </Screen>
  );
}

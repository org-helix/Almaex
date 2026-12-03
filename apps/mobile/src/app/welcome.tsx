import { router } from 'expo-router';
import { Server, Sparkles } from 'lucide-react-native';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { PixelSunset, TwoTone } from '../components/brand';
import { Button, Screen, Txt } from '../components/ui';
import { useApp } from '../lib/app';
import { space } from '../lib/theme';

export default function Welcome() {
  const { t, colors } = useApp();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: space(4) }}>
        <PixelSunset height={240} />
        <Animated.View entering={FadeInDown.duration(500).delay(150)} style={{ gap: space(3) }}>
          <Txt variant="eyebrow">{t.welcomeEyebrow}</Txt>
          <TwoTone size="display" lead={t.welcomeLead} accent={t.welcomeAccent} />
          <Txt variant="bodyL">{t.welcomeBody}</Txt>
        </Animated.View>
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

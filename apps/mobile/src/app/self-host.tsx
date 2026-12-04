import { router } from 'expo-router';
import { Server, Sparkles } from 'lucide-react-native';
import { Body, Button, Screen, Title, Txt } from '../components/ui';
import { useApp } from '../lib/app';

/** Hosting one's own server: install one, or connect to one already deployed. */
export default function SelfHost() {
  const { t } = useApp();
  return (
    <Screen edges={['bottom']}>
      <Title>{t.selfHostTitle}</Title>
      <Body muted>{t.selfHostBody}</Body>
      <Button label={t.installServer} icon={Sparkles} onPress={() => router.push('/install')} />
      <Txt variant="caption" style={{ textAlign: 'center' }}>
        {t.installHint}
      </Txt>
      <Button label={t.haveServer} icon={Server} kind="secondary" onPress={() => router.push('/connect')} />
    </Screen>
  );
}

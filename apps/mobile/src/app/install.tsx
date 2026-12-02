import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { Text, View } from 'react-native';
import { Body, Button, Card, Screen, Title } from '../components/ui';
import { useApp } from '../lib/app';
import { space } from '../lib/theme';

/**
 * Vercel's "clone" flow: copies the repository to the user's GitHub, adds a Neon Postgres
 * (the `products` entry) and deploys apps/server. Migrations run during that build.
 */
const DEPLOY_URL =
  'https://vercel.com/new/clone?' +
  Object.entries({
    'repository-url': 'https://github.com/org-helix/helix-study',
    'root-directory': 'apps/server',
    'project-name': 'helix-study',
    'repository-name': 'helix-study',
    products: JSON.stringify([{ type: 'integration', protocol: 'storage', productSlug: 'neon', integrationSlug: 'neon' }]),
  })
    // Not URLSearchParams: React Native's is incomplete.
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

/** The step-by-step guide to get a server without touching a terminal. */
export default function Install() {
  const { t, colors } = useApp();
  return (
    <Screen edges={['bottom']}>
      <Title>{t.installTitle}</Title>
      <Body>{t.installIntro}</Body>
      <Card>
        {t.installSteps.map((step, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space(3) }}>
            <Text
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                textAlign: 'center',
                lineHeight: 28,
                backgroundColor: colors.accent,
                color: colors.onAccent,
                fontWeight: '700',
                overflow: 'hidden',
              }}
            >
              {i + 1}
            </Text>
            <View style={{ flex: 1 }}>
              <Body>{step}</Body>
            </View>
          </View>
        ))}
      </Card>
      <Button label={t.deploy} onPress={() => Linking.openURL(DEPLOY_URL)} />
      <Button label={t.deployed} kind="ghost" onPress={() => router.push('/connect')} />
    </Screen>
  );
}

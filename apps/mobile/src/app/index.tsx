import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { Body, Button, Screen, Title } from '../components/ui';
import { useApp } from '../lib/app';

/** Sends the user where they belong: setup, profile questions, or their notes. */
export default function Index() {
  const { status, user, colors, t, reload, signOut } = useApp();

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.canvas }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (status === 'offline') {
    return (
      <Screen>
        <Title>{t.offlineTitle}</Title>
        <Body>{t.unreachable}</Body>
        <Button label={t.retry} onPress={reload} />
        <Button label={t.signOut} kind="ghost" onPress={signOut} />
      </Screen>
    );
  }
  if (status === 'signedOut' || !user) return <Redirect href="/welcome" />;
  if (!user.profile) return <Redirect href="/profile" />;
  return <Redirect href="/notes" />;
}

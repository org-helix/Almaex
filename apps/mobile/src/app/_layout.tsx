import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppProvider, useApp } from '../lib/app';
import { FocusProvider } from '../lib/focus';
import { headerStyle } from '../lib/nav';
import { fonts } from '../lib/theme';

// The splash screen stays until the Helix fonts are loaded, so no text flashes in another font.
SplashScreen.preventAutoHideAsync().catch(() => {});

function Root() {
  const { colors, t } = useApp();
  return (
    <>
      <StatusBar style={colors.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ ...headerStyle(colors, t.back), contentStyle: { backgroundColor: colors.canvas } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
        <Stack.Screen name="join" options={{ title: '' }} />
        <Stack.Screen name="self-host" options={{ title: '' }} />
        <Stack.Screen name="admin" options={{ title: t.admin }} />
        <Stack.Screen name="install" options={{ title: '' }} />
        <Stack.Screen name="connect" options={{ title: '' }} />
        <Stack.Screen name="profile" options={{ title: '' }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="note/[id]" options={{ title: '' }} />
        <Stack.Screen name="calendars" options={{ title: t.calendars }} />
        <Stack.Screen name="trash" options={{ title: t.trash }} />
        <Stack.Screen name="method/[id]" options={{ title: t.tabSystems }} />
        <Stack.Screen name="system/[id]" options={{ title: '' }} />
        <Stack.Screen name="system/edit" options={{ title: '', presentation: 'modal' }} />
        <Stack.Screen name="run/[id]" options={{ title: '', gestureEnabled: false }} />
      </Stack>
    </>
  );
}

export default function Layout() {
  const [loaded, error] = useFonts({
    [fonts.display]: require('../../assets/fonts/BricolageGrotesqueDisplay-SemiBold.ttf'),
    [fonts.regular]: require('../../assets/fonts/Geist-Regular.ttf'),
    [fonts.medium]: require('../../assets/fonts/Geist-Medium.ttf'),
    [fonts.semibold]: require('../../assets/fonts/Geist-SemiBold.ttf'),
    [fonts.mono]: require('../../assets/fonts/GeistMono-Regular.ttf'),
  });
  const ready = loaded || !!error;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <FocusProvider>
          <Root />
        </FocusProvider>
      </AppProvider>
    </GestureHandlerRootView>
  );
}

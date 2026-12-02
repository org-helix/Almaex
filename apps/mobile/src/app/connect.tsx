import type { Session } from '@helix-study/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Body, Button, ErrorText, Field, Heading, Screen, Title } from '../components/ui';
import { checkServer, errorText, normalizeServer, request, useApp } from '../lib/app';

/**
 * Step 1: the server's address. Step 2: create the owner's account on a new server, or
 * sign in to one already set up.
 */
export default function Connect() {
  const app = useApp();
  const { t } = app;
  const [address, setAddress] = useState(app.server ?? '');
  const [mode, setMode] = useState<'address' | 'setup' | 'login'>('address');
  const [server, setServer] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      const url = normalizeServer(address);
      const health = await checkServer(url);
      setServer(url);
      setMode(health.needsSetup ? 'setup' : 'login');
    });

  const submit = () =>
    run(async () => {
      const session =
        mode === 'setup'
          ? await request<Session>(server, '/api/setup', 'POST', { name, email, password })
          : await request<Session>(server, '/api/auth/login', 'POST', { email, password });
      await app.signIn(server, session.token, session.user);
      router.replace('/');
    });

  return (
    <Screen edges={['bottom']}>
      <Title>{t.connectTitle}</Title>
      <Field
        label={t.serverAddress}
        value={address}
        onChangeText={(v) => {
          setAddress(v);
          setMode('address');
        }}
        placeholder={t.serverPlaceholder}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="next"
        onSubmitEditing={check}
      />
      {mode === 'address' ? (
        <Button label={t.continue} onPress={check} busy={busy} disabled={!address.trim()} />
      ) : (
        <>
          <Heading>{mode === 'setup' ? t.setupTitle : t.loginTitle}</Heading>
          {mode === 'setup' && (
            <>
              <Body muted>{t.setupBody}</Body>
              <Field label={t.name} value={name} onChangeText={setName} autoComplete="given-name" />
            </>
          )}
          <Field
            label={t.email}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
          />
          <Field
            label={t.password}
            hint={mode === 'setup' ? t.passwordHint : undefined}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
            onSubmitEditing={submit}
          />
          <Button
            label={mode === 'setup' ? t.createAccount : t.signIn}
            onPress={submit}
            busy={busy}
            disabled={!email || (mode === 'setup' ? password.length < 8 || !name.trim() : !password)}
          />
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

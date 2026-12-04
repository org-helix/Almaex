import type { Session } from '@helix-study/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Body, Button, ErrorText, Field, Heading, Screen, Title, Txt } from '../components/ui';
import { errorText, globalServer, request, useApp } from '../lib/app';

/**
 * Joining the shared server: an invite code, then the account. Or signing in to an
 * account already there. The address is built in: nothing to type.
 */
export default function Join() {
  const app = useApp();
  const { t } = app;
  const [mode, setMode] = useState<'code' | 'register' | 'login'>('code');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!globalServer) {
    return (
      <Screen edges={['bottom']}>
        <Title>{t.joinTitle}</Title>
        <Body>{t.globalUnavailable}</Body>
        <Button label={t.selfHost} onPress={() => router.replace('/self-host')} />
      </Screen>
    );
  }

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

  const checkCode = () =>
    run(async () => {
      await request(globalServer, '/api/invites/check', 'POST', { code });
      setMode('register');
    });

  const submit = () =>
    run(async () => {
      const session =
        mode === 'register'
          ? await request<Session>(globalServer, '/api/auth/register', 'POST', { code, name, email, password })
          : await request<Session>(globalServer, '/api/auth/login', 'POST', { email, password });
      await app.signIn(globalServer, session.token, session.user);
      router.replace('/');
    });

  const switchTo = (next: typeof mode) => {
    setError('');
    setMode(next);
  };

  return (
    <Screen edges={['bottom']}>
      <Title>{t.joinTitle}</Title>
      {mode === 'code' && (
        <>
          <Body muted>{t.joinBody}</Body>
          <Field
            label={t.inviteCode}
            value={code}
            onChangeText={setCode}
            placeholder={t.invitePlaceholder}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
            returnKeyType="next"
            onSubmitEditing={checkCode}
          />
          <Button label={t.continue} onPress={checkCode} busy={busy} disabled={!code.trim()} />
        </>
      )}
      {mode !== 'code' && (
        <>
          <Heading>{mode === 'register' ? t.setupTitle : t.loginTitle}</Heading>
          {mode === 'register' && <Field label={t.name} value={name} onChangeText={setName} autoComplete="given-name" />}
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
            hint={mode === 'register' ? t.passwordHint : undefined}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            onSubmitEditing={submit}
          />
          {mode === 'register' && <Txt variant="caption">{t.joinPrivacy}</Txt>}
          <Button
            label={mode === 'register' ? t.createAccount : t.signIn}
            onPress={submit}
            busy={busy}
            disabled={!email || (mode === 'register' ? password.length < 8 || !name.trim() : !password)}
          />
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <Button
        label={mode === 'login' ? t.needAccount : t.haveAccount}
        kind="ghost"
        onPress={() => switchTo(mode === 'login' ? 'code' : 'login')}
      />
    </Screen>
  );
}

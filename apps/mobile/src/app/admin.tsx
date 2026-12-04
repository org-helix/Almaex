import type { AdminUser, AdminUsers, Invite } from '@helix-study/shared';
import { useFocusEffect } from 'expo-router';
import { Share2, Ticket, UserRound } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { Button, Card, ErrorText, Eyebrow, ListRow, Screen, Txt } from '../components/ui';
import { errorText, useApp } from '../lib/app';
import { timeLabel } from '../lib/dates';


/** For the server's owner: invite codes and the accounts. */
export default function Admin() {
  const { api, t, lang, colors } = useApp();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [data, setData] = useState<AdminUsers | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} ${lang === 'fr' ? 'Mo' : 'MB'}`;

  const load = useCallback(() => {
    api<AdminUsers>('/api/admin/users').then(setData, (e) => setError(errorText(e, t)));
  }, [api, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      setInvite(await api<Invite>('/api/admin/invites', 'POST', {}));
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const act = (task: () => Promise<void>) => task().catch((e) => setError(errorText(e, t)));

  const manage = (u: AdminUser) =>
    Alert.alert(u.name, u.email, [
      {
        text: t.tempPassword,
        onPress: () =>
          Alert.alert(t.tempPassword, t.tempPasswordConfirm(u.name), [
            { text: t.cancel, style: 'cancel' },
            {
              text: t.ok,
              onPress: () =>
                act(async () => {
                  const { password } = await api<{ password: string }>(`/api/admin/users/${u.id}/password`, 'POST', {});
                  Alert.alert(t.tempPassword, t.tempPasswordShow(password));
                }),
            },
          ]),
      },
      {
        text: t.delete,
        style: 'destructive',
        onPress: () =>
          Alert.alert(t.deleteAccountConfirm(u.name), t.cannotUndo, [
            { text: t.cancel, style: 'cancel' },
            { text: t.delete, style: 'destructive', onPress: () => act(async () => void (await api(`/api/admin/users/${u.id}`, 'DELETE'), load())) },
          ]),
      },
      { text: t.cancel, style: 'cancel' },
    ]);

  return (
    <Screen edges={['bottom']}>
      <Card>
        <Button label={t.newInvite} icon={Ticket} onPress={create} busy={busy} />
        {invite && (
          <>
            <Txt variant="title" selectable style={{ textAlign: 'center', letterSpacing: 2 }}>
              {invite.code}
            </Txt>
            <Txt variant="caption" style={{ textAlign: 'center' }}>
              {t.inviteValidUntil(timeLabel(new Date(invite.expiresAt), lang))}
            </Txt>
            <Button
              label={t.shareCode}
              icon={Share2}
              kind="secondary"
              onPress={() => Share.share({ message: t.shareInvite(invite.code) })}
            />
          </>
        )}
      </Card>
      <ErrorText>{error}</ErrorText>
      {data && (
        <View style={{ gap: 4 }}>
          <Eyebrow>{t.accounts(data.users.length, data.maxUsers)}</Eyebrow>
          {data.users.map((u) => (
            <ListRow
              key={u.id}
              icon={UserRound}
              iconColor={u.isAdmin ? colors.accent : undefined}
              title={u.name}
              subtitle={`${u.email} · ${u.isAdmin ? t.adminBadge : t.imagesUsed(mb(u.imageBytes), mb(data.imageQuotaBytes))}`}
              onPress={u.isAdmin ? undefined : () => manage(u)}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

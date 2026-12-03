import { dayKey, runScore, streak, type Run, type SystemDetail } from '@helix-study/shared';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CheckSquare, PenLine, Pencil, Play, Star, Timer, Trash } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { SystemCuboid } from '../../components/systems/CuboidTile';
import { Button, Card, ErrorText, Eyebrow, IconButton, ListRow, Screen, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { startOfDay, todayKey } from '../../lib/dates';
import { radius, space } from '../../lib/theme';

const kindIcon = { check: CheckSquare, timer: Timer, note: PenLine, rating: Star };

const minutesBetween = (run: Run) =>
  run.finishedAt ? Math.max(1, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 60_000)) : null;

/** One system: its results over time, its steps, and its history of sessions. */
export default function SystemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, t, colors, lang } = useApp();
  const [system, setSystem] = useState<SystemDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setSystem(await api<SystemDetail>(`/api/systems/${id}`));
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, id, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  if (!system) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.canvas, padding: space(5) }}>
        {error ? <ErrorText>{error}</ErrorText> : <ActivityIndicator color={colors.accent} />}
      </View>
    );
  }

  const finished = system.history.filter((r) => r.finishedAt);
  const open = system.history.find((r) => !r.finishedAt);
  const monday = startOfDay(new Date());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const thisWeek = finished.filter((r) => Date.parse(r.finishedAt!) >= monday.getTime()).length;
  const days = streak(
    finished.map((r) => dayKey(new Date(r.finishedAt!))),
    todayKey(),
  );
  // Ratings of the last 12 sessions, oldest first.
  const scores = finished
    .slice(0, 12)
    .reverse()
    .map((r) => ({ run: r, score: runScore(system, r) }))
    .filter((s): s is { run: Run; score: number } => s.score !== null);
  const average = scores.length ? scores.reduce((a, s) => a + s.score, 0) / scores.length : null;
  const fmt = (n: number) => n.toLocaleString(lang, { maximumFractionDigits: 1 });

  const start = async () => {
    setBusy(true);
    try {
      const run = open ?? (await api<Run>(`/api/systems/${system.id}/runs`, 'POST', {}));
      router.push(`/run/${run.id}?system=${system.id}`);
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(false);
  };

  const stats: [string, string][] = [
    [t.sessions, String(finished.length)],
    [t.thisWeek, String(thisWeek)],
    [t.streak, String(days)],
    [t.average, average === null ? '—' : `${fmt(average)}/5`],
  ];

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen
        options={{
          title: system.title,
          headerRight: () => <IconButton icon={Pencil} label={t.edit} onPress={() => router.push(`/system/edit?id=${system.id}`)} />,
        }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        <SystemCuboid template={system.template} size={112} />
        {system.description ? (
          <Txt color={colors.muted} style={{ flex: 1 }}>
            {system.description}
          </Txt>
        ) : null}
      </View>
      <Button label={open ? t.resume : t.launch} icon={Play} busy={busy} onPress={start} />
      <ErrorText>{error}</ErrorText>

      <Card>
        <Eyebrow>{t.results}</Eyebrow>
        {finished.length === 0 ? (
          <Txt color={colors.muted}>{t.noRuns}</Txt>
        ) : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {stats.map(([label, value]) => (
                <View key={label} style={{ flexGrow: 1, flexBasis: '45%', padding: space(3), borderRadius: radius.md, backgroundColor: colors.fill }}>
                  <Txt variant="display">{value}</Txt>
                  <Txt variant="caption">{label}</Txt>
                </View>
              ))}
            </View>
            {scores.length > 1 && <ScoreBars scores={scores.map((s) => s.score)} />}
          </>
        )}
      </Card>

      <Eyebrow>{t.steps}</Eyebrow>
      <View style={{ gap: space(1) }}>
        {system.steps.map((step, i) => (
          <ListRow
            key={step.id}
            icon={kindIcon[step.kind]}
            title={`${i + 1}. ${step.title}`}
            subtitle={step.kind === 'timer' ? `${step.minutes} min` : t.stepKinds[step.kind]}
          />
        ))}
      </View>

      {system.history.length > 0 && <Eyebrow>{t.history}</Eyebrow>}
      <View style={{ gap: space(1) }}>
        {system.history.map((run) => {
          const score = runScore(system, run);
          const minutes = minutesBetween(run);
          return (
            <ListRow
              key={run.id}
              title={new Date(run.startedAt).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })}
              subtitle={run.finishedAt ? [minutes ? `${minutes} min` : '', score === null ? '' : `${fmt(score)}/5`].filter(Boolean).join(' · ') : t.unfinished}
              onPress={() => router.push(`/run/${run.id}?system=${system.id}`)}
              onLongPress={() =>
                Alert.alert(t.deleteRunConfirm, undefined, [
                  { text: t.cancel, style: 'cancel' },
                  { text: t.delete, style: 'destructive', onPress: () => api(`/api/runs/${run.id}`, 'DELETE').then(load) },
                ])
              }
            />
          );
        })}
      </View>

      <Button
        label={t.delete}
        icon={Trash}
        kind="danger"
        onPress={() =>
          Alert.alert(t.deleteSystemConfirm(system.title), t.cannotUndo, [
            { text: t.cancel, style: 'cancel' },
            { text: t.delete, style: 'destructive', onPress: () => api(`/api/systems/${system.id}`, 'DELETE').then(() => router.back()) },
          ])
        }
      />
    </Screen>
  );
}

/** Ratings of the last sessions, one bar each, oldest left; the newest one is labelled. */
function ScoreBars({ scores }: { scores: number[] }) {
  const { t, colors, lang } = useApp();
  const HEIGHT = 72;
  const last = scores[scores.length - 1]!;
  return (
    <View
      accessible
      accessibilityLabel={`${t.lastScores}: ${scores.map((s) => s.toLocaleString(lang, { maximumFractionDigits: 1 })).join(', ')}`}
      style={{ gap: space(2) }}
    >
      <Txt variant="label">{t.lastScores}</Txt>
      <View style={{ height: HEIGHT + 18, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
        {scores.map((score, i) => (
          <View key={i} style={{ flex: 1, maxWidth: 28, alignItems: 'center', gap: 2 }}>
            {i === scores.length - 1 && (
              <Txt variant="caption" color={colors.text}>
                {last.toLocaleString(lang, { maximumFractionDigits: 1 })}
              </Txt>
            )}
            <View
              style={{
                width: '100%',
                height: Math.max(4, (score / 5) * HEIGHT),
                borderTopLeftRadius: 4,
                borderTopRightRadius: 4,
                backgroundColor: colors.ink.accent,
              }}
            />
          </View>
        ))}
      </View>
      <View style={{ height: 1, backgroundColor: colors.hairline }} />
    </View>
  );
}

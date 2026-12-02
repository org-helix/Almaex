import { runScore, type Answer, type Run, type Step, type SystemDetail } from '@helix-study/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Check, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Vibration, View } from 'react-native';
import { Burst, tapFeedback } from '../../components/motion';
import { Button, Card, ErrorText, Eyebrow, Field, Progress, Screen, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { radius, space, type } from '../../lib/theme';

type Answers = Record<string, Answer>;

/** A session of a system: one step at a time, answers saved as they come, a summary at the end. */
export default function RunScreen() {
  const { id, system: systemId } = useLocalSearchParams<{ id: string; system: string }>();
  const { api, t, colors } = useApp();
  const [system, setSystem] = useState<SystemDetail | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);

  useEffect(() => {
    api<SystemDetail>(`/api/systems/${systemId}`)
      .then((s) => {
        const r = s.history.find((h) => h.id === id);
        if (!r) throw new Error('Not found');
        setSystem(s);
        setRun(r);
        setAnswers(r.answers);
        // Resume at the first step not answered yet.
        const next = s.steps.findIndex((step) => !answered(step, r.answers[step.id]));
        setIndex(next < 0 ? s.steps.length - 1 : next);
      })
      .catch((e) => setError(errorText(e, t)));
  }, [api, id, systemId, t]);

  const save = useCallback(
    (next: Answers) =>
      api(`/api/runs/${id}`, 'PATCH', { answers: next }).catch((e) => setError(errorText(e, t))),
    [api, id, t],
  );

  // An updater, not the answers of this render: the timer reports its time when it unmounts.
  const answer = (stepId: string, changes: Answer) => {
    dirty.current = true;
    setAnswers((current) => ({ ...current, [stepId]: { ...current[stepId], ...changes } }));
  };

  // Saved shortly after each change, and right away when leaving the screen.
  const pending = useRef<Answers | null>(null);
  useEffect(() => {
    if (!dirty.current) return;
    pending.current = answers;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      pending.current = null;
      save(answers);
    }, 600);
  }, [answers, save]);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(
    () => () => {
      clearTimeout(saveTimer.current);
      if (pending.current) saveRef.current(pending.current);
    },
    [],
  );

  const finish = async () => {
    setBusy(true);
    clearTimeout(saveTimer.current);
    pending.current = null;
    try {
      setRun(await api<Run>(`/api/runs/${id}`, 'PATCH', { answers, finished: true }));
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(false);
  };

  if (!system || !run) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: space(5), backgroundColor: colors.canvas }}>
        {error ? <ErrorText>{error}</ErrorText> : <ActivityIndicator color={colors.accent} />}
      </View>
    );
  }

  if (run.finishedAt) return <Summary system={system} run={{ ...run, answers }} />;

  const step = system.steps[index]!;
  const last = index === system.steps.length - 1;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: system.title }} />
      <View style={{ gap: space(2) }}>
        <Txt variant="label" color={colors.muted}>
          {t.stepOf(index + 1, system.steps.length)}
        </Txt>
        <Progress value={(index + 1) / system.steps.length} />
      </View>
      <Txt variant="display" accessibilityRole="header">
        {step.title}
      </Txt>
      {step.detail ? <Txt variant="bodyL">{step.detail}</Txt> : null}

      <StepInput key={step.id} step={step} value={answers[step.id] ?? {}} onChange={(a) => answer(step.id, a)} />

      <ErrorText>{error}</ErrorText>
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        {index > 0 && (
          <View style={{ flex: 1 }}>
            <Button label={t.previous} icon={ChevronLeft} kind="secondary" onPress={() => setIndex((i) => i - 1)} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          {last ? (
            <Button label={t.finish} icon={Check} busy={busy} onPress={finish} />
          ) : (
            <Button label={t.next} icon={ChevronRight} onPress={() => setIndex((i) => i + 1)} />
          )}
        </View>
      </View>
    </Screen>
  );
}

function answered(step: Step, a: Answer | undefined): boolean {
  if (!a) return false;
  if (step.kind === 'check') return !!a.done;
  if (step.kind === 'rating') return a.value !== undefined;
  if (step.kind === 'note') return !!a.note?.trim();
  return (a.seconds ?? 0) >= (step.minutes ?? 0) * 60;
}

function StepInput({ step, value, onChange }: { step: Step; value: Answer; onChange: (a: Answer) => void }) {
  const { t, colors } = useApp();
  if (step.kind === 'note') {
    return (
      <Field
        label={t.yourAnswer}
        value={value.note ?? ''}
        onChangeText={(note) => onChange({ note })}
        multiline
        maxLength={20_000}
        style={{ minHeight: 160, textAlignVertical: 'top' }}
      />
    );
  }
  if (step.kind === 'rating') {
    return (
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: space(2) }}>
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value.value === n;
          return (
            <Pressable
              key={n}
              accessibilityRole="radio"
              accessibilityLabel={`${n}/5`}
              accessibilityState={{ selected: on }}
              onPress={() => onChange({ value: n })}
              style={{ flex: 1, aspectRatio: 1, maxHeight: 72, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.accent : colors.fill }}
            >
              <Txt variant="title" color={on ? colors.onAccent : colors.text}>
                {n}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    );
  }
  if (step.kind === 'check') {
    return (
      <Button
        label={t.stepDone}
        icon={Check}
        kind={value.done ? 'primary' : 'secondary'}
        onPress={() => {
          if (!value.done) tapFeedback();
          onChange({ done: !value.done });
        }}
      />
    );
  }
  return <StepTimer minutes={step.minutes ?? 25} seconds={value.seconds ?? 0} onChange={(seconds) => onChange({ seconds })} />;
}

/** A countdown that keeps counting in the background: it reads the clock, not a tick count. */
function StepTimer({ minutes, seconds, onChange }: { minutes: number; seconds: number; onChange: (seconds: number) => void }) {
  const { t, colors } = useApp();
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const total = minutes * 60;
  const elapsed = Math.min(total, seconds + (since === null ? 0 : Math.floor((now - since) / 1000)));
  const left = total - elapsed;
  const buzzed = useRef(seconds >= total);
  const [cheer, setCheer] = useState(0);

  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [since]);

  useEffect(() => {
    if (left > 0 || buzzed.current || since === null) return;
    buzzed.current = true;
    Vibration.vibrate([0, 400, 200, 400]);
    setCheer((n) => n + 1);
    onChange(total);
  }, [left, since, total, onChange]);

  // Leaving the step keeps the time already spent.
  const latest = useRef({ elapsed, running: since !== null });
  useEffect(() => {
    latest.current = { elapsed, running: since !== null };
  });
  useEffect(
    () => () => {
      if (latest.current.running) onChange(latest.current.elapsed);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const toggle = () => {
    if (since === null) {
      setNow(Date.now());
      setSince(Date.now());
    } else {
      setSince(null);
      onChange(elapsed);
    }
  };
  const clock = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;

  return (
    <Card style={{ alignItems: 'center', gap: space(4), paddingVertical: space(8) }}>
      <Burst fire={cheer} />
      <Txt
        accessibilityRole="timer"
        accessibilityLiveRegion="polite"
        style={[type.display, { fontSize: 72, lineHeight: 80, letterSpacing: -2, color: left === 0 ? colors.accent : colors.text }]}
      >
        {clock}
      </Txt>
      {left === 0 && <Txt variant="label" color={colors.accent}>{t.timeUp}</Txt>}
      <Progress value={elapsed / total} />
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        {left > 0 && (
          <Button label={since === null ? t.startTimer : t.pauseTimer} icon={since === null ? Play : Pause} onPress={toggle} />
        )}
        {elapsed > 0 && (
          <Button
            label={t.resetTimer}
            icon={RotateCcw}
            kind="secondary"
            onPress={() => {
              setSince(null);
              buzzed.current = false;
              onChange(0);
            }}
          />
        )}
      </View>
    </Card>
  );
}

function Summary({ system, run }: { system: SystemDetail; run: Run }) {
  const { t, colors, lang } = useApp();
  const minutes = Math.max(1, Math.round((Date.parse(run.finishedAt!) - Date.parse(run.startedAt)) / 60_000));
  const score = runScore(system, run);
  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: system.title }} />
      <View style={{ alignItems: 'center', paddingVertical: space(6) }}>
        <Burst fire={1} />
        <Txt variant="display" accessibilityRole="header" style={{ textAlign: 'center' }}>
          {t.runDone}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: space(2) }}>
        <Card style={{ flex: 1 }}>
          <Txt variant="title">{minutes} min</Txt>
          <Txt variant="caption">{t.duration}</Txt>
        </Card>
        {score !== null && (
          <Card style={{ flex: 1 }}>
            <Txt variant="title">{score.toLocaleString(lang, { maximumFractionDigits: 1 })}/5</Txt>
            <Txt variant="caption">{t.score}</Txt>
          </Card>
        )}
      </View>
      {system.steps.map((step) => {
        const a = run.answers[step.id];
        const text =
          step.kind === 'note'
            ? a?.note
            : step.kind === 'rating'
              ? a?.value && `${a.value}/5`
              : step.kind === 'timer'
                ? a?.seconds && `${Math.round(a.seconds / 60)} min`
                : a?.done && '✓';
        if (!text) return null;
        return (
          <View key={step.id} style={{ gap: space(1) }}>
            <Eyebrow>{step.title}</Eyebrow>
            <Txt color={colors.text}>{text}</Txt>
          </View>
        );
      })}
      <Button label={t.backToSystem} kind="secondary" onPress={() => router.back()} />
    </Screen>
  );
}

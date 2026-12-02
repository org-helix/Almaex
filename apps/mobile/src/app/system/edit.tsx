import { newId, stepKinds, type Step, type System, type SystemDetail } from '@helix-study/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, ErrorText, Eyebrow, Field, IconButton, Row, Screen, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';

const blankStep = (): Step => ({ id: newId(), title: '', detail: '', kind: 'check' });

/** Creates a system from scratch, or edits one (`?id=`). */
export default function EditSystem() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { api, t, colors } = useApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState<Step[]>([blankStep()]);
  const [loaded, setLoaded] = useState(!id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    api<SystemDetail>(`/api/systems/${id}`)
      .then((s) => {
        setTitle(s.title);
        setDescription(s.description);
        setSteps(s.steps);
        setLoaded(true);
      })
      .catch((e) => setError(errorText(e, t)));
  }, [api, id, t]);

  const update = (i: number, changes: Partial<Step>) => setSteps((list) => list.map((s, k) => (k === i ? { ...s, ...changes } : s)));
  const move = (i: number, by: number) =>
    setSteps((list) => {
      const next = list.slice();
      const [step] = next.splice(i, 1);
      next.splice(i + by, 0, step!);
      return next;
    });

  const ready = title.trim() && steps.length > 0 && steps.every((s) => s.title.trim());

  const save = async () => {
    setBusy(true);
    setError('');
    const body = {
      title: title.trim(),
      description,
      steps: steps.map((s) => ({ ...s, title: s.title.trim(), minutes: s.kind === 'timer' ? (s.minutes ?? 25) : undefined })),
    };
    try {
      if (id) await api(`/api/systems/${id}`, 'PATCH', body);
      else {
        const created = await api<System>('/api/systems', 'POST', body);
        router.replace(`/system/${created.id}`);
        return;
      }
      router.back();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: id ? t.edit : t.newSystem }} />
      {!loaded ? (
        <ErrorText>{error}</ErrorText>
      ) : (
        <>
          <Field label={t.systemName} value={title} onChangeText={setTitle} maxLength={100} autoFocus={!id} />
          <Field label={t.description} value={description} onChangeText={setDescription} multiline maxLength={1000} style={{ minHeight: 72, textAlignVertical: 'top' }} />
          <Eyebrow>{t.steps}</Eyebrow>
          {steps.map((step, i) => (
            <Card key={step.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Txt variant="label" style={{ flex: 1 }}>
                  {t.stepOf(i + 1, steps.length)}
                </Txt>
                {i > 0 && <IconButton icon={ArrowUp} label={t.moveUp} size={18} onPress={() => move(i, -1)} />}
                {i < steps.length - 1 && <IconButton icon={ArrowDown} label={t.moveDown} size={18} onPress={() => move(i, 1)} />}
                {steps.length > 1 && (
                  <IconButton icon={X} label={t.removeStep} size={18} color={colors.muted} onPress={() => setSteps((l) => l.filter((_, k) => k !== i))} />
                )}
              </View>
              <Field placeholder={t.stepTitle} value={step.title} onChangeText={(v) => update(i, { title: v })} maxLength={200} />
              <Row>
                {stepKinds.map((kind) => (
                  <Chip key={kind} label={t.stepKinds[kind]} selected={step.kind === kind} onPress={() => update(i, { kind })} />
                ))}
              </Row>
              {step.kind === 'timer' && (
                <Field
                  label={t.minutes}
                  value={String(step.minutes ?? 25)}
                  keyboardType="number-pad"
                  maxLength={3}
                  onChangeText={(v) => update(i, { minutes: Math.min(240, Math.max(1, parseInt(v, 10) || 1)) })}
                />
              )}
              <Field placeholder={t.stepDetail} value={step.detail} onChangeText={(v) => update(i, { detail: v })} multiline maxLength={2000} />
            </Card>
          ))}
          <Button label={t.addStep} icon={Plus} kind="secondary" disabled={steps.length >= 50} onPress={() => setSteps((l) => [...l, blankStep()])} />
          <ErrorText>{error}</ErrorText>
          <Button label={t.save} busy={busy} disabled={!ready} onPress={save} />
        </>
      )}
    </Screen>
  );
}

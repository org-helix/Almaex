import { dayKey, type Goal, type Task } from '@helix-study/shared';
import { CalendarPlus, Trash } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { errorText, useApp } from '../../lib/app';
import { addDays, fromKey, nextHour, timeLabel, todayKey } from '../../lib/dates';
import { space } from '../../lib/theme';
import { PickerField } from '../PickerField';
import { Button, Chip, ErrorText, Field, Row, Sheet, Txt } from '../ui';

/** Edits a task: title, due date, goal; or plans it in a block today. */
export function TaskSheet({ task, goals, onClose, onSaved }: { task: Task | null; goals: Goal[]; onClose: () => void; onSaved: () => void }) {
  return (
    <Sheet visible={!!task} title={useApp().t.task} onClose={onClose}>
      {task && <Form key={task.id} task={task} goals={goals} onSaved={onSaved} />}
    </Sheet>
  );
}

function Form({ task, goals, onSaved }: { task: Task; goals: Goal[]; onSaved: () => void }) {
  const { api, t, lang } = useApp();
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(task.due);
  const [goalId, setGoalId] = useState(task.goalId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      onSaved();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  const today = todayKey();
  const tomorrow = dayKey(addDays(new Date(), 1));

  const planToday = () =>
    run(async () => {
      const start = nextHour();
      await api('/api/timeblocks', 'POST', {
        title: title.trim(),
        start: start.toISOString(),
        end: new Date(start.getTime() + 3600_000).toISOString(),
        taskId: task.id,
      });
      Alert.alert(t.planned(timeLabel(start, lang)));
    });

  return (
    <View style={{ gap: space(4) }}>
      <Field label={t.task} value={title} onChangeText={setTitle} maxLength={300} />
      <View style={{ gap: space(2) }}>
        <Txt variant="label">{t.due}</Txt>
        <Row>
          <Chip label={t.today} selected={due === today} onPress={() => setDue(today)} />
          <Chip label={t.tomorrow} selected={due === tomorrow} onPress={() => setDue(tomorrow)} />
          <Chip label={t.noDate} selected={due === null} onPress={() => setDue(null)} />
        </Row>
        <PickerField label="" mode="date" value={due ? fromKey(due) : new Date()} onChange={(d) => setDue(dayKey(d))} text={due ? undefined : '—'} />
      </View>
      {goals.length > 0 && (
        <View style={{ gap: space(2) }}>
          <Txt variant="label">{t.goal}</Txt>
          <Row>
            <Chip label={t.none} selected={goalId === null} onPress={() => setGoalId(null)} />
            {goals
              .filter((g) => !g.done || g.id === goalId)
              .map((g) => (
                <Chip key={g.id} label={g.title} selected={goalId === g.id} onPress={() => setGoalId(g.id)} />
              ))}
          </Row>
        </View>
      )}
      <ErrorText>{error}</ErrorText>
      <Button label={t.save} busy={busy} disabled={!title.trim()} onPress={() => run(() => api(`/api/tasks/${task.id}`, 'PATCH', { title: title.trim(), due, goalId }))} />
      {!task.done && <Button label={t.planToday} icon={CalendarPlus} kind="secondary" disabled={busy || !title.trim()} onPress={planToday} />}
      <Button
        label={t.delete}
        icon={Trash}
        kind="danger"
        disabled={busy}
        onPress={() =>
          Alert.alert(t.deleteTaskConfirm(task.title), undefined, [
            { text: t.cancel, style: 'cancel' },
            { text: t.delete, style: 'destructive', onPress: () => run(() => api(`/api/tasks/${task.id}`, 'DELETE')) },
          ])
        }
      />
    </View>
  );
}

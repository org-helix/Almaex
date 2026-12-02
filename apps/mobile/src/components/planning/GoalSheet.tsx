import { dayKey, type Goal, type Task } from '@helix-study/shared';
import { RotateCcw, Trash, Trophy } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { errorText, useApp } from '../../lib/app';
import { fromKey } from '../../lib/dates';
import { space } from '../../lib/theme';
import { Burst } from '../motion';
import { PickerField } from '../PickerField';
import { Button, Chip, ErrorText, Eyebrow, Field, Row, Sheet } from '../ui';
import { TaskRow } from './TasksView';

/** Creates a goal, or edits one with its tasks. */
export function GoalSheet({
  goal,
  tasks,
  onClose,
  onChanged,
  onSaved,
}: {
  goal: Goal | 'new' | null;
  tasks: Task[];
  onClose: () => void;
  /** Something changed but the sheet stays open (a task added or ticked). */
  onChanged: () => void;
  onSaved: () => void;
}) {
  const { t } = useApp();
  return (
    <Sheet visible={!!goal} title={goal === 'new' ? t.newGoal : t.goal} onClose={onClose}>
      {goal && (
        <Form key={goal === 'new' ? 'new' : goal.id} goal={goal === 'new' ? null : goal} tasks={tasks} onChanged={onChanged} onSaved={onSaved} />
      )}
    </Sheet>
  );
}

function Form({ goal, tasks, onChanged, onSaved }: { goal: Goal | null; tasks: Task[]; onChanged: () => void; onSaved: () => void }) {
  const { api, t } = useApp();
  const [title, setTitle] = useState(goal?.title ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? null);
  const [newTask, setNewTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cheer, setCheer] = useState(0);

  const run = async (work: () => Promise<unknown>, close = true) => {
    setBusy(true);
    setError('');
    try {
      await work();
      if (close) onSaved();
      else onChanged();
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(false);
  };

  const fields = { title: title.trim(), description, targetDate };
  const save = () => run(() => (goal ? api(`/api/goals/${goal.id}`, 'PATCH', fields) : api('/api/goals', 'POST', fields)));
  const mine = goal ? tasks.filter((task) => task.goalId === goal.id) : [];

  return (
    <View style={{ gap: space(4) }}>
      <Field label={t.goal} value={title} onChangeText={setTitle} placeholder={t.goalTitlePlaceholder} maxLength={300} autoFocus={!goal} />
      <Field label={t.why} value={description} onChangeText={setDescription} multiline maxLength={2000} style={{ minHeight: 88, textAlignVertical: 'top' }} />
      <View style={{ gap: space(2) }}>
        <PickerField
          label={t.targetDate}
          mode="date"
          value={targetDate ? fromKey(targetDate) : new Date()}
          onChange={(d) => setTargetDate(dayKey(d))}
          text={targetDate ? undefined : '—'}
        />
        {targetDate && (
          <Row>
            <Chip label={t.noDate} selected={false} onPress={() => setTargetDate(null)} />
          </Row>
        )}
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label={t.save} busy={busy} disabled={!title.trim()} onPress={save} />

      {goal && (
        <>
          <View style={{ gap: space(1) }}>
            <Eyebrow>{t.goalTasks}</Eyebrow>
            {mine.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onToggle={() => run(() => api(`/api/tasks/${task.id}`, 'PATCH', { done: !task.done }), false)}
              />
            ))}
            <Field
              placeholder={t.addTask}
              value={newTask}
              onChangeText={setNewTask}
              submitBehavior="submit"
              onSubmitEditing={() => {
                const value = newTask.trim();
                if (!value) return;
                setNewTask('');
                run(() => api('/api/tasks', 'POST', { title: value, goalId: goal.id }), false);
              }}
            />
          </View>
          <Button
            label={goal.done ? t.reopen : t.markReached}
            icon={goal.done ? RotateCcw : Trophy}
            kind="secondary"
            disabled={busy}
            onPress={() =>
              run(async () => {
                await api(`/api/goals/${goal.id}`, 'PATCH', { done: !goal.done });
                // Reaching a goal is worth a moment before the sheet closes.
                if (!goal.done) {
                  setCheer((n) => n + 1);
                  await new Promise((r) => setTimeout(r, 650));
                }
              })
            }
          />
          <View pointerEvents="none" style={{ height: 0, alignItems: 'center', justifyContent: 'center', marginTop: -space(20) }}>
            <Burst fire={cheer} />
          </View>
          <Button
            label={t.delete}
            icon={Trash}
            kind="danger"
            disabled={busy}
            onPress={() =>
              Alert.alert(t.deleteGoalConfirm(goal.title), undefined, [
                { text: t.cancel, style: 'cancel' },
                { text: t.delete, style: 'destructive', onPress: () => run(() => api(`/api/goals/${goal.id}`, 'DELETE')) },
              ])
            }
          />
        </>
      )}
    </View>
  );
}

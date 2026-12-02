import type { Task } from '@helix-study/shared';
import { Trash } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { errorText, useApp } from '../../lib/app';
import { space } from '../../lib/theme';
import { PickerField } from '../PickerField';
import { Button, Chip, ErrorText, Field, Row, Sheet, Txt } from '../ui';

export interface BlockDraft {
  id?: string;
  title: string;
  start: Date;
  end: Date;
  taskId: string | null;
}

/** Creates or edits a time block. */
export function BlockSheet({
  draft,
  tasks,
  onClose,
  onSaved,
}: {
  draft: BlockDraft | null;
  tasks: Task[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Sheet visible={!!draft} title={useApp().t.block} onClose={onClose}>
      {draft && <Form key={draft.id ?? draft.start.toISOString()} draft={draft} tasks={tasks} onSaved={onSaved} />}
    </Sheet>
  );
}

function Form({ draft, tasks, onSaved }: { draft: BlockDraft; tasks: Task[]; onSaved: () => void }) {
  const { api, t } = useApp();
  const [title, setTitle] = useState(draft.title);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);
  const [taskId, setTaskId] = useState(draft.taskId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The picked time, kept on the block's day.
  const atTime = (base: Date, time: Date) => {
    const d = new Date(base);
    d.setHours(time.getHours(), time.getMinutes(), 0, 0);
    return d;
  };
  const changeStart = (time: Date) => {
    const next = atTime(start, time);
    // Moving the start keeps the duration.
    setEnd(new Date(next.getTime() + (end.getTime() - start.getTime())));
    setStart(next);
  };

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await task();
      onSaved();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  const save = () =>
    run(() => {
      const body = { title: title.trim(), start: start.toISOString(), end: end.toISOString(), taskId };
      return draft.id ? api(`/api/timeblocks/${draft.id}`, 'PATCH', body) : api('/api/timeblocks', 'POST', body);
    });

  const open = tasks.filter((task) => !task.done || task.id === taskId);

  return (
    <View style={{ gap: space(4) }}>
      <Field label={t.blockTitle} value={title} onChangeText={setTitle} placeholder={t.blockTitlePlaceholder} maxLength={200} autoFocus={!draft.id} />
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <PickerField label={t.start} mode="time" value={start} onChange={changeStart} />
        <PickerField label={t.end} mode="time" value={end} onChange={(time) => setEnd(atTime(start, time))} />
      </View>
      {open.length > 0 && (
        <View style={{ gap: space(2) }}>
          <Txt variant="label">{t.linkTask}</Txt>
          <Row>
            {open.slice(0, 12).map((task) => (
              <Chip
                key={task.id}
                label={task.title}
                selected={taskId === task.id}
                onPress={() => {
                  setTaskId(taskId === task.id ? null : task.id);
                  if (!title.trim()) setTitle(task.title);
                }}
              />
            ))}
          </Row>
        </View>
      )}
      <ErrorText>{error}</ErrorText>
      <Button label={t.save} onPress={save} busy={busy} disabled={!title.trim() || end <= start} />
      {draft.id && (
        <Button
          label={t.delete}
          icon={Trash}
          kind="danger"
          disabled={busy}
          onPress={() =>
            Alert.alert(title, undefined, [
              { text: t.cancel, style: 'cancel' },
              { text: t.delete, style: 'destructive', onPress: () => run(() => api(`/api/timeblocks/${draft.id}`, 'DELETE')) },
            ])
          }
        />
      )}
    </View>
  );
}

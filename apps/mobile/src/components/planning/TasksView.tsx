import { taskSection, type Goal, type Task } from '@helix-study/shared';
import { ChevronDown, ChevronRight, ListTodo, Plus } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { Toast, type ToastMessage } from '../Toast';
import { AnimatedCheck } from '../motion';
import { errorText, useApp } from '../../lib/app';
import { dueLabel, todayKey } from '../../lib/dates';
import { radius, space } from '../../lib/theme';
import { Button, Empty, ErrorText, Eyebrow, Field, Txt } from '../ui';
import { TaskSheet } from './TaskSheet';

const ORDER = ['late', 'today', 'upcoming', 'someday'] as const;

/** A task's line: tick it off, or open it. */
export function TaskRow({ task, goal, onToggle, onOpen, checked = task.done, pending = false }: {
  task: Task;
  goal?: Goal;
  onToggle: () => void;
  onOpen?: () => void;
  checked?: boolean;
  pending?: boolean;
}) {
  const { colors, lang, t } = useApp();
  const late = !checked && !!task.due && task.due < todayKey();
  const details = [task.due ? dueLabel(task.due, lang, t) : '', goal?.title ?? ''].filter(Boolean).join(' · ');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingLeft: space(2), borderRadius: radius.md, backgroundColor: colors.fill }}>
      <AnimatedCheck checked={checked} disabled={pending} onToggle={onToggle} label={task.title} />
      <Pressable
        accessibilityRole={onOpen ? 'button' : undefined}
        disabled={!onOpen}
        onPress={onOpen}
        style={({ pressed }) => ({
          flex: 1, minHeight: 56, padding: space(2), justifyContent: 'center',
          borderRadius: radius.md, backgroundColor: pressed ? colors.fillHover : undefined,
        })}
      >
        <Txt color={checked ? colors.muted : colors.text} style={checked && { textDecorationLine: 'line-through' }}>
          {task.title}
        </Txt>
        {details && <Txt variant="caption" color={late ? colors.danger : colors.muted}>{details}</Txt>}
      </Pressable>
    </View>
  );
}

export function TasksView({ tasks, goals, reload }: { tasks: Task[]; goals: Goal[]; reload: () => Promise<unknown> }) {
  const { api, t, motion } = useApp();
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState<Task | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState('');

  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const inFlight = useRef(new Set<string>());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const add = async () => {
    const value = title.trim();
    if (!value || inFlight.current.has('new')) return;
    inFlight.current.add('new');
    setAdding(true);
    setError('');
    try {
      await api('/api/tasks', 'POST', { title: value });
      setTitle((draft) => draft.trim() === value ? '' : draft);
      await reload();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      inFlight.current.delete('new');
      setAdding(false);
    }
  };

  const toggle = async (task: Task, checked: boolean) => {
    if (inFlight.current.has(task.id)) return;
    inFlight.current.add(task.id);
    setPending((previous) => ({ ...previous, [task.id]: checked }));
    setError('');
    try {
      const request = api(`/api/tasks/${task.id}`, 'PATCH', { done: checked });
      await Promise.all([request, checked && motion ? new Promise((resolve) => setTimeout(resolve, 220)) : undefined]);
      void reload();
      if (checked) setToast({ text: t.taskCompleted, action: { label: t.undo, run: () => void toggle(task, false) } });
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      inFlight.current.delete(task.id);
      setPending(({ [task.id]: _, ...rest }) => rest);
    }
  };

  const today = todayKey();
  const goalOf = (task: Task) => goals.find((g) => g.id === task.goalId);
  const done = tasks.filter((task) => task.done);
  // A ticked task fades out of its section and into Done.
  const row = (task: Task) => (
    <Animated.View key={task.id} entering={motion ? FadeIn.duration(200) : undefined} exiting={motion ? FadeOut.duration(150) : undefined} layout={motion ? LinearTransition.duration(200) : undefined}>
      <TaskRow
        task={task}
        goal={goalOf(task)}
        onOpen={() => setOpen(task)}
        checked={pending[task.id] ?? task.done}
        pending={pending[task.id] !== undefined}
        onToggle={() => void toggle(task, !task.done)}
      />
    </Animated.View>
  );

  return (
    <View style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space(4), gap: space(4), paddingBottom: space(22), width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(2) }}>
          <View style={{ flex: 1 }}>
            <Field placeholder={t.addTask} value={title} onChangeText={setTitle} onSubmitEditing={add} returnKeyType="done" submitBehavior="submit" maxLength={300} />
          </View>
          <Button label={t.add} icon={Plus} onPress={add} busy={adding} disabled={!title.trim()} />
        </View>
        <ErrorText>{error}</ErrorText>
        {tasks.length === 0 && <Empty icon={ListTodo} title={t.tasksEmptyTitle} text={t.tasksEmpty} />}
        {ORDER.map((section) => {
          const list = tasks.filter((task) => taskSection(task, today) === section);
          if (!list.length) return null;
          return (
            <Animated.View key={section} layout={motion ? LinearTransition.duration(200) : undefined} exiting={motion ? FadeOut.duration(150) : undefined} style={{ gap: space(1) }}>
              <Eyebrow>{t.sections[section]} · {list.length}</Eyebrow>
              {list.map(row)}
            </Animated.View>
          );
        })}
        {done.length > 0 && (
          <View style={{ gap: space(1) }}>
            <Button kind="secondary" compact icon={showDone ? ChevronDown : ChevronRight} label={showDone ? t.hideDone : t.showDone(done.length)} onPress={() => setShowDone((s) => !s)} />
            {showDone && done.map(row)}
          </View>
        )}
        <TaskSheet
          task={open}
          goals={goals}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            void reload();
          }}
        />
      </ScrollView>
      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

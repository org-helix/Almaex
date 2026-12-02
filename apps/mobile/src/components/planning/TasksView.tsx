import { taskSection, type Goal, type Task } from '@helix-study/shared';
import { ListTodo } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { AnimatedCheck } from '../motion';
import { errorText, useApp } from '../../lib/app';
import { dueLabel, todayKey } from '../../lib/dates';
import { radius, space } from '../../lib/theme';
import { Button, Empty, ErrorText, Eyebrow, Field, Txt } from '../ui';
import { TaskSheet } from './TaskSheet';

const ORDER = ['late', 'today', 'upcoming', 'someday'] as const;

/** A task's line: tick it off, or open it. */
export function TaskRow({ task, goal, onToggle, onOpen }: { task: Task; goal?: Goal; onToggle: () => void; onOpen?: () => void }) {
  const { colors, lang, t } = useApp();
  const late = !task.done && !!task.due && task.due < todayKey();
  const details = [task.due ? dueLabel(task.due, lang, t) : '', goal?.title ?? ''].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(3),
        minHeight: 52,
        paddingHorizontal: space(2),
        borderRadius: radius.md,
        backgroundColor: pressed && onOpen ? colors.fillHover : colors.fill,
      })}
    >
      <AnimatedCheck checked={task.done} onToggle={onToggle} label={task.title} />
      <View style={{ flex: 1, paddingVertical: space(2) }}>
        <Txt color={task.done ? colors.muted : colors.text} style={task.done && { textDecorationLine: 'line-through' }}>
          {task.title}
        </Txt>
        {details ? (
          <Txt variant="caption" color={late ? colors.danger : colors.muted}>
            {details}
          </Txt>
        ) : null}
      </View>
    </Pressable>
  );
}

export function TasksView({ tasks, goals, reload }: { tasks: Task[]; goals: Goal[]; reload: () => void }) {
  const { api, t } = useApp();
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState<Task | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState('');

  const act = async (task: () => Promise<unknown>) => {
    try {
      await task();
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    }
    reload();
  };

  const add = () => {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    act(() => api('/api/tasks', 'POST', { title: value }));
  };

  const today = todayKey();
  const goalOf = (task: Task) => goals.find((g) => g.id === task.goalId);
  const done = tasks.filter((task) => task.done);
  // A ticked task fades out of its section and into Done.
  const row = (task: Task) => (
    <Animated.View key={task.id} entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} layout={LinearTransition.duration(200)}>
      <TaskRow
        task={task}
        goal={goalOf(task)}
        onOpen={() => setOpen(task)}
        onToggle={() => act(() => api(`/api/tasks/${task.id}`, 'PATCH', { done: !task.done }))}
      />
    </Animated.View>
  );

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space(4), gap: space(4), width: '100%', maxWidth: 720, alignSelf: 'center' }}>
      <Field placeholder={t.addTask} value={title} onChangeText={setTitle} onSubmitEditing={add} returnKeyType="done" submitBehavior="submit" maxLength={300} />
      <ErrorText>{error}</ErrorText>
      {tasks.length === 0 && <Empty icon={ListTodo} title={t.tasksEmptyTitle} text={t.tasksEmpty} />}
      {ORDER.map((section) => {
        const list = tasks.filter((task) => taskSection(task, today) === section);
        if (!list.length) return null;
        return (
          <View key={section} style={{ gap: space(1) }}>
            <Eyebrow>{t.sections[section]}</Eyebrow>
            {list.map(row)}
          </View>
        );
      })}
      {done.length > 0 && (
        <View style={{ gap: space(1) }}>
          <Button kind="ghost" compact label={showDone ? t.hideDone : t.showDone(done.length)} onPress={() => setShowDone((s) => !s)} />
          {showDone && done.map(row)}
        </View>
      )}
      <TaskSheet task={open} goals={goals} onClose={() => setOpen(null)} onSaved={() => {
          setOpen(null);
          reload();
        }} />
    </ScrollView>
  );
}

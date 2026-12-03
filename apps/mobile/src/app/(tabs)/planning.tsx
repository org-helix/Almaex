import type { Goal, Task } from '@helix-study/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { SectionHero } from '../../components/brand';
import { DayView } from '../../components/planning/DayView';
import { GoalsView } from '../../components/planning/GoalsView';
import { TasksView } from '../../components/planning/TasksView';
import { ErrorText, Segmented } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { space } from '../../lib/theme';

type View_ = 'day' | 'tasks' | 'goals';

/** Planning: the day in time blocks, the task list, and the goals the tasks serve. */
export default function Planning() {
  const { api, t, colors } = useApp();
  const [view, setView] = useState<View_>('day');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const [tk, gl] = await Promise.all([api<Task[]>('/api/tasks'), api<Goal[]>('/api/goals')]);
      setTasks(tk);
      setGoals(gl);
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, t]);
  useFocusEffect(useCallback(() => void reload(), [reload]));

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <View style={{ paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(2), width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <SectionHero eyebrow={t.heroPlanning[0]} lead={t.heroPlanning[1]} accent={t.heroPlanning[2]} />
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'day', label: t.viewDay },
            { value: 'tasks', label: t.viewTasks },
            { value: 'goals', label: t.viewGoals },
          ]}
        />
        <ErrorText>{error}</ErrorText>
      </View>
      {view === 'day' && <DayView tasks={tasks} onChanged={reload} />}
      {view === 'tasks' && <TasksView tasks={tasks} goals={goals} reload={reload} />}
      {view === 'goals' && <GoalsView goals={goals} tasks={tasks} reload={reload} />}
    </View>
  );
}


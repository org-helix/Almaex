import type { Goal, Task } from '@helix-study/shared';
import { Flag, Plus, Trophy } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useApp } from '../../lib/app';
import { shortDay } from '../../lib/dates';
import { radius, space } from '../../lib/theme';
import { Button, Empty, Progress, Txt } from '../ui';
import { GoalSheet } from './GoalSheet';

export function GoalsView({ goals, tasks, reload }: { goals: Goal[]; tasks: Task[]; reload: () => void }) {
  const { t, colors, lang } = useApp();
  // null: closed, 'new': creating, or the goal being edited.
  const [open, setOpen] = useState<Goal | 'new' | null>(null);

  return (
    <ScrollView contentContainerStyle={{ padding: space(4), gap: space(3), width: '100%', maxWidth: 720, alignSelf: 'center' }}>
      <Button label={t.newGoal} icon={Plus} kind="secondary" onPress={() => setOpen('new')} />
      {goals.length === 0 && <Empty icon={Flag} title={t.goalsEmptyTitle} text={t.goalsEmpty} />}
      {goals.map((goal) => (
        <Pressable
          key={goal.id}
          accessibilityRole="button"
          onPress={() => setOpen(goal)}
          style={({ pressed }) => ({
            borderRadius: radius.lg,
            padding: space(4),
            gap: space(2),
            backgroundColor: pressed ? colors.fillHover : colors.panel,
            opacity: goal.done ? 0.7 : 1,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            {goal.done ? <Trophy size={18} color={colors.accent} /> : <Flag size={18} color={colors.accent} />}
            <Txt variant="titleS" style={{ flex: 1 }}>
              {goal.title}
            </Txt>
            {goal.done && <Txt variant="labelS" color={colors.accent}>{t.goalReached}</Txt>}
          </View>
          {goal.description ? (
            <Txt variant="bodyS" numberOfLines={2}>
              {goal.description}
            </Txt>
          ) : null}
          {goal.tasksTotal > 0 && <Progress value={goal.tasksDone / goal.tasksTotal} />}
          <Txt variant="caption">
            {[goal.tasksTotal ? t.progress(goal.tasksDone, goal.tasksTotal) : '', goal.targetDate ? shortDay(goal.targetDate, lang) : '']
              .filter(Boolean)
              .join(' · ')}
          </Txt>
        </Pressable>
      ))}
      <GoalSheet
        goal={open}
        tasks={tasks}
        onClose={() => setOpen(null)}
        onChanged={reload}
        onSaved={() => {
          setOpen(null);
          reload();
        }}
      />
    </ScrollView>
  );
}

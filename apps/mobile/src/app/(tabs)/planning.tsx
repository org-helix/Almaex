import type { Task } from '@helix-study/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { SectionHero } from '../../components/brand';
import { DayView } from '../../components/planning/DayView';
import { PeriodView } from '../../components/planning/PeriodView';
import { startOfDay } from '../../lib/dates';
import { ErrorText, Segmented } from '../../components/ui';
import { useApp } from '../../lib/app';
import { useCachedApi } from '../../lib/useCachedApi';
import { space } from '../../lib/theme';

type View_ = 'day' | 'week' | 'month';

/** Planning: the day, week and month in time blocks. */
export default function Planning() {
  const { t, colors } = useApp();
  const [view, setView] = useState<View_>('day');
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const { data, error, reload } = useCachedApi<Task[]>('/api/tasks');
  const tasks = data ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <View style={{ paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(2), width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <SectionHero eyebrow={t.heroPlanning[0]} lead={t.heroPlanning[1]} accent={t.heroPlanning[2]} />
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'day', label: t.viewDay },
            { value: 'week', label: t.viewWeek },
            { value: 'month', label: t.viewMonth },
          ]}
        />
        <ErrorText>{error}</ErrorText>
      </View>
      {view === 'day' && <DayView tasks={tasks} onChanged={reload} day={day} setDay={(change) => setDay(change)} />}
      {(view === 'week' || view === 'month') && (
        <PeriodView
          mode={view}
          day={day}
          setDay={setDay}
          tasks={tasks}
          openDay={(d) => {
            setDay(d);
            setView('day');
          }}
        />
      )}
    </View>
  );
}


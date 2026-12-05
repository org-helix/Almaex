/**
 * One day, hour by hour: the user's time blocks and the events of their outside calendars,
 * side by side where they overlap. Tapping an hour plans a block there.
 */
import { dayKey, layoutDay, type CalendarEvents, type CalendarSub, type Task, type Timeblock } from '@helix-study/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useApp } from '../../lib/app';
import { addDays, dayLabel, startOfDay, timeLabel } from '../../lib/dates';
import { radius, space } from '../../lib/theme';
import { useCachedApi } from '../../lib/useCachedApi';
import { Chip, ErrorText, IconButton, Txt } from '../ui';
import { BlockSheet, type BlockDraft } from './BlockSheet';

const HOUR = 60; // px per hour
const GUTTER = 52;

type Item =
  | { kind: 'block'; start: string; end: string; block: Timeblock }
  | { kind: 'event'; start: string; end: string; title: string; calendar: string };

/** `day` and `setDay` belong to the planning, so the week and the month can open a day here. */
export function DayView({ tasks, onChanged, day, setDay }: { tasks: Task[]; onChanged: () => void; day: Date; setDay: (change: (d: Date) => Date) => void }) {
  const { t, colors, lang } = useApp();
  const [draft, setDraft] = useState<BlockDraft | null>(null);
  const [now, setNow] = useState(() => new Date());
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const range = `from=${encodeURIComponent(day.toISOString())}&to=${encodeURIComponent(addDays(day, 1).toISOString())}`;
  const blockQuery = useCachedApi<Timeblock[]>(`/api/timeblocks?${range}`);
  const eventQuery = useCachedApi<CalendarEvents>(`/api/calendars/events?${range}`);
  const calendarQuery = useCachedApi<CalendarSub[]>('/api/calendars');
  const blocks = blockQuery.data ?? [];
  const events = eventQuery.data ?? { events: [], failed: [] };
  const subs = calendarQuery.data ?? [];

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Open on the morning, or a little before now when it's today.
  const isToday = dayKey(day) === dayKey(now);
  useEffect(() => {
    const hour = isToday ? Math.max(0, new Date().getHours() - 1) : 7;
    requestAnimationFrame(() => scroll.current?.scrollTo({ y: hour * HOUR, animated: false }));
  }, [day, isToday]);

  const dayStart = day.getTime();
  const minutes = (iso: string) => (Date.parse(iso) - dayStart) / 60_000;
  const calendarName = (id: string) => subs.find((s) => s.id === id)?.name ?? '';

  const items: Item[] = [
    ...blocks.map((block) => ({ kind: 'block' as const, start: block.start, end: block.end, block })),
    ...events.events
      .filter((e) => !e.allDay)
      .map((e) => ({ kind: 'event' as const, start: e.start, end: e.end, title: e.title, calendar: calendarName(e.calendarId) })),
  ];
  const allDay = events.events.filter((e) => e.allDay);

  const plan = (hour: number) => {
    const start = new Date(day);
    start.setHours(hour);
    setDraft({ title: '', start, end: new Date(start.getTime() + 3600_000), taskId: null });
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(2), gap: space(1) }}>
        <IconButton icon={ChevronLeft} label={t.previousDay} onPress={() => setDay((d) => addDays(d, -1))} />
        <Txt variant="titleS" style={{ flex: 1, textAlign: 'center', textTransform: 'capitalize' }}>
          {dayLabel(day, lang)}
        </Txt>
        <IconButton icon={ChevronRight} label={t.nextDay} onPress={() => setDay((d) => addDays(d, 1))} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2), paddingHorizontal: space(4), paddingVertical: space(2) }}>
        {!isToday && <Chip label={t.today} selected={false} onPress={() => setDay(() => startOfDay(new Date()))} />}
        {allDay.map((e, i) => (
          <View key={i} style={{ paddingHorizontal: space(3), paddingVertical: space(2), borderRadius: radius.full, backgroundColor: colors.selected }}>
            <Txt variant="labelS" color={colors.text}>
              {e.title}
            </Txt>
          </View>
        ))}
      </View>
      <View style={{ paddingHorizontal: space(4) }}>
        <ErrorText>{blockQuery.error || eventQuery.error || calendarQuery.error}</ErrorText>
        {events.failed.map((f) => (
          <ErrorText key={f.calendarId}>{t.calendarFailed(calendarName(f.calendarId))}</ErrorText>
        ))}
      </View>

      <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: space(10) }}>
        <View style={{ height: 24 * HOUR, marginHorizontal: space(2) }}>
          {Array.from({ length: 24 }, (_, h) => (
            <Pressable
              key={h}
              accessibilityRole="button"
              accessibilityLabel={`${t.newBlock}, ${String(h).padStart(2, '0')}:00`}
              onPress={() => plan(h)}
              style={({ pressed }) => ({
                position: 'absolute',
                top: h * HOUR,
                left: 0,
                right: 0,
                height: HOUR,
                flexDirection: 'row',
                backgroundColor: pressed ? colors.fill : 'transparent',
              })}
            >
              <Txt variant="caption" style={{ width: GUTTER, marginTop: -8, textAlign: 'right', paddingRight: space(2) }}>
                {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
              </Txt>
              <View style={{ flex: 1, borderTopWidth: 1, borderTopColor: colors.hairline }} />
            </Pressable>
          ))}

          <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, bottom: 0, left: GUTTER, right: 0 }}>
            {layoutDay(items).map(({ item, column, columns }, i) => {
              const top = Math.max(0, minutes(item.start)) * (HOUR / 60);
              const bottom = Math.min(24 * 60, minutes(item.end)) * (HOUR / 60);
              const height = Math.max(bottom - top, 22);
              const block = item.kind === 'block';
              return (
                <Pressable
                  key={i}
                  accessibilityRole={block ? 'button' : 'text'}
                  disabled={!block}
                  onPress={() =>
                    block &&
                    setDraft({
                      id: item.block.id,
                      title: item.block.title,
                      start: new Date(item.block.start),
                      end: new Date(item.block.end),
                      taskId: item.block.taskId,
                    })
                  }
                  style={{
                    position: 'absolute',
                    top: top + 1,
                    height: height - 2,
                    left: `${(column / columns) * 100}%`,
                    width: `${100 / columns}%`,
                    paddingRight: 2,
                  }}
                >
                  <View
                    style={{
                      flex: 1,
                      borderRadius: radius.sm,
                      backgroundColor: block ? colors.accentSoft : colors.fill,
                      borderLeftWidth: 3,
                      borderLeftColor: block ? colors.accent : colors.link,
                      paddingHorizontal: space(2),
                      paddingVertical: space(1),
                      overflow: 'hidden',
                    }}
                  >
                    <Txt variant="labelS" color={colors.text} numberOfLines={height > 40 ? 2 : 1}>
                      {block ? item.block.title : item.title}
                    </Txt>
                    {height > 40 && (
                      <Txt variant="caption" numberOfLines={1}>
                        {timeLabel(new Date(item.start), lang)}–{timeLabel(new Date(item.end), lang)}
                        {block ? '' : ` · ${item.calendar}`}
                      </Txt>
                    )}
                  </View>
                </Pressable>
              );
            })}
            {isToday && (
              <View
                pointerEvents="none"
                style={{ position: 'absolute', left: -6, right: 0, top: ((now.getTime() - dayStart) / 60_000) * (HOUR / 60) - 1, flexDirection: 'row', alignItems: 'center' }}
              >
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} />
                <View style={{ flex: 1, height: 2, backgroundColor: colors.accent }} />
              </View>
            )}
          </View>
        </View>
        <Txt variant="caption" style={{ textAlign: 'center', marginTop: space(3) }}>
          {t.dayHint}
        </Txt>
      </ScrollView>

      <BlockSheet
        draft={draft}
        tasks={tasks}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null);
          void blockQuery.reload();
          onChanged();
        }}
      />
    </View>
  );
}

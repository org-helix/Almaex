/**
 * The week (each day as a list: its blocks, events and tasks due) and the month (a 6 × 7 grid,
 * a line per entry when there is room, dots on a phone). Tapping a day opens it in the day view.
 */
import { dayKey, type CalendarEvents, type Task, type Timeblock } from '@helix-study/shared';
import { useFocusEffect } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { errorText, useApp } from '../../lib/app';
import { addDays, addMonths, monthGrid, startOfDay, timeLabel, weekStart } from '../../lib/dates';
import { useWide } from '../../lib/layout';
import { radius, space } from '../../lib/theme';
import { ErrorText, IconButton, Txt } from '../ui';

type Entry = { time: string; title: string; kind: 'block' | 'event' | 'task' };

export function PeriodView({
  mode,
  day,
  setDay,
  tasks,
  openDay,
}: {
  mode: 'week' | 'month';
  day: Date;
  setDay: (d: Date) => void;
  tasks: Task[];
  openDay: (d: Date) => void;
}) {
  const { api, t, colors, lang } = useApp();
  const wide = useWide();
  const [blocks, setBlocks] = useState<Timeblock[]>([]);
  const [events, setEvents] = useState<CalendarEvents>({ events: [], failed: [] });
  const [error, setError] = useState('');

  const days = mode === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i)) : monthGrid(day);
  const from = days[0]!;
  const range = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(addDays(from, days.length).toISOString())}`;

  const load = useCallback(async () => {
    try {
      const [b, e] = await Promise.all([api<Timeblock[]>(`/api/timeblocks?${range}`), api<CalendarEvents>(`/api/calendars/events?${range}`)]);
      setBlocks(b);
      setEvents(e);
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, t, range]);
  useFocusEffect(useCallback(() => void load(), [load]));

  /** What happens on `d`, by start time; tasks due that day last. */
  const entriesOf = (d: Date): Entry[] => {
    const [a, b] = [d.getTime(), addDays(d, 1).getTime()];
    const on = (s: string, e: string) => Date.parse(s) < b && Date.parse(e) > a;
    return [
      ...blocks.filter((x) => on(x.start, x.end)).map((x) => ({ start: x.start, title: x.title, kind: 'block' as const })),
      ...events.events.filter((x) => on(x.start, x.end) || (x.allDay && dayKey(new Date(x.start)) === dayKey(d))).map((x) => ({ start: x.allDay ? '' : x.start, title: x.title, kind: 'event' as const })),
    ]
      .sort((p, q) => p.start.localeCompare(q.start))
      .map((x): Entry => ({ time: x.start ? timeLabel(new Date(x.start), lang) : '', title: x.title, kind: x.kind }))
      .concat(tasks.filter((x) => !x.done && x.due === dayKey(d)).map((x) => ({ time: '', title: `☐ ${x.title}`, kind: 'task' as const })));
  };
  const dot = (kind: Entry['kind']) => (kind === 'block' ? colors.accent : kind === 'event' ? colors.link : colors.muted);
  const today = dayKey(new Date());

  const label =
    mode === 'week'
      ? t.weekLabel(from, days[6]!, lang)
      : new Date(day.getFullYear(), day.getMonth(), 1).toLocaleDateString(lang, { month: 'long', year: 'numeric' });
  const move = (n: number) => setDay(mode === 'week' ? addDays(day, 7 * n) : addMonths(day, n));

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(2), gap: space(1) }}>
        <IconButton icon={ChevronLeft} label={t.previousPeriod} onPress={() => move(-1)} />
        <Txt variant="titleS" style={{ flex: 1, textAlign: 'center', textTransform: 'capitalize' }}>
          {label}
        </Txt>
        <IconButton icon={ChevronRight} label={t.nextPeriod} onPress={() => move(1)} />
      </View>
      <View style={{ paddingHorizontal: space(4) }}>
        <ErrorText>{error}</ErrorText>
      </View>
      <ScrollView contentContainerStyle={{ padding: space(3), paddingBottom: space(10), gap: space(2), width: '100%', maxWidth: 1100, alignSelf: 'center' }}>
        {mode === 'week' &&
          days.map((d) => {
            const entries = entriesOf(d);
            const isToday = dayKey(d) === today;
            return (
              <Pressable
                key={d.getTime()}
                accessibilityRole="button"
                onPress={() => openDay(d)}
                style={({ pressed }) => ({ borderRadius: radius.md, padding: space(3), gap: space(1), backgroundColor: pressed ? colors.fillHover : colors.panel })}
              >
                <Txt variant="label" color={isToday ? colors.accent : colors.text} style={{ textTransform: 'capitalize' }}>
                  {d.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'short' })}
                </Txt>
                {entries.length === 0 && (
                  <Txt variant="caption" color={colors.muted}>
                    {t.nothingPlanned}
                  </Txt>
                )}
                {entries.map((e, i) => (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dot(e.kind) }} />
                    <Txt variant="caption" style={{ width: 44 }}>
                      {e.time}
                    </Txt>
                    <Txt variant="bodyS" color={colors.body} numberOfLines={1} style={{ flex: 1 }}>
                      {e.title}
                    </Txt>
                  </View>
                ))}
              </Pressable>
            );
          })}
        {mode === 'month' && (
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {days.slice(0, 7).map((d) => (
                <Txt key={d.getTime()} variant="caption" style={{ flex: 1, textAlign: 'center' }}>
                  {d.toLocaleDateString(lang, { weekday: 'short' })}
                </Txt>
              ))}
            </View>
            {Array.from({ length: 6 }, (_, w) => (
              <View key={w} style={{ flexDirection: 'row', gap: 4 }}>
                {days.slice(w * 7, w * 7 + 7).map((d) => {
                  const inMonth = d.getMonth() === day.getMonth();
                  const isToday = dayKey(d) === today;
                  const entries = entriesOf(d);
                  const shown = wide ? 3 : 0;
                  return (
                    <Pressable
                      key={d.getTime()}
                      accessibilityRole="button"
                      accessibilityLabel={d.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })}
                      onPress={() => openDay(startOfDay(d))}
                      style={({ pressed }) => ({
                        flex: 1,
                        minHeight: wide ? 92 : 54,
                        borderRadius: radius.sm,
                        padding: space(1),
                        gap: 2,
                        opacity: inMonth ? 1 : 0.35,
                        backgroundColor: pressed ? colors.fillHover : colors.panel,
                      })}
                    >
                      <View style={{ alignSelf: 'flex-start', minWidth: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: isToday ? colors.accent : 'transparent' }}>
                        <Txt variant="labelS" color={isToday ? colors.onAccent : colors.text} style={{ textAlign: 'center' }}>
                          {d.getDate()}
                        </Txt>
                      </View>
                      {entries.slice(0, shown).map((e, i) => (
                        <Txt key={i} variant="caption" color={colors.body} numberOfLines={1}>
                          {e.time ? `${e.time} ` : ''}
                          {e.title}
                        </Txt>
                      ))}
                      {wide && entries.length > shown && <Txt variant="caption">{t.more(entries.length - shown)}</Txt>}
                      {!wide && entries.length > 0 && (
                        <View style={{ flexDirection: 'row', gap: 2, flexWrap: 'wrap' }}>
                          {entries.slice(0, 4).map((e, i) => (
                            <View key={i} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: dot(e.kind) }} />
                          ))}
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

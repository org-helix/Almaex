import type { CalendarEvents, CalendarSub, Goal, Run, System, SystemDetail, Task, Timeblock } from '@helix-study/shared';
import { fromTemplate, templates } from '@helix-study/shared';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as calendar from './app/api/calendars/[id]/route';
import * as calendars from './app/api/calendars/route';
import * as events from './app/api/calendars/events/route';
import * as feedUrl from './app/api/calendars/feed/route';
import * as feed from './app/api/feed/[token]/route';
import * as goal from './app/api/goals/[id]/route';
import * as goals from './app/api/goals/route';
import * as run from './app/api/runs/[id]/route';
import * as system from './app/api/systems/[id]/route';
import * as systemRuns from './app/api/systems/[id]/runs/route';
import * as systems from './app/api/systems/route';
import * as task from './app/api/tasks/[id]/route';
import * as tasks from './app/api/tasks/route';
import * as templateList from './app/api/templates/route';
import * as block from './app/api/timeblocks/[id]/route';
import * as blocks from './app/api/timeblocks/route';
import { readEvents } from './lib/ical';
import { call, freshDb, newUser } from './test/api';

let token = '';
let eve = '';

beforeAll(async () => {
  const db = await freshDb();
  token = await newUser(db, 'Ada');
  eve = await newUser(db, 'Eve');
});

describe('goals and tasks', () => {
  it('counts the done tasks of each goal', async () => {
    const exam = await call<Goal>(goals.POST, { token, body: { title: 'Réussir le partiel', targetDate: '2027-01-15' } });
    expect(exam.data).toMatchObject({ tasksTotal: 0, targetDate: '2027-01-15' });
    const a = await call<Task>(tasks.POST, { token, body: { title: 'Chapitre 1', goalId: exam.data.id, due: '2026-12-01' } });
    await call<Task>(tasks.POST, { token, body: { title: 'Chapitre 2', goalId: exam.data.id } });
    await call<Task>(tasks.POST, { token, body: { title: 'Sans objectif' } });

    const done = await call<Task>(task.PATCH, { token, params: { id: a.data.id }, body: { done: true } });
    expect(done.data.done).toBe(true);
    expect(done.data.doneAt).not.toBeNull();

    const list = await call<Goal[]>(goals.GET, { token });
    expect(list.data).toMatchObject([{ title: 'Réussir le partiel', tasksTotal: 2, tasksDone: 1 }]);
    // Open tasks first, dated before undated.
    expect((await call<Task[]>(tasks.GET, { token })).data.map((t) => t.title)).toEqual(['Chapitre 2', 'Sans objectif', 'Chapitre 1']);

    // Deleting the goal keeps its tasks.
    await call(goal.DELETE, { token, params: { id: exam.data.id } });
    const after = await call<Task[]>(tasks.GET, { token });
    expect(after.data).toHaveLength(3);
    expect(after.data.every((t) => t.goalId === null)).toBe(true);
  });

  it('keeps goals private', async () => {
    const mine = await call<Goal>(goals.POST, { token, body: { title: 'Privé' } });
    expect((await call(tasks.POST, { token: eve, body: { title: 'x', goalId: mine.data.id } })).status).toBe(404);
    expect((await call(goal.PATCH, { token: eve, params: { id: mine.data.id }, body: { done: true } })).status).toBe(404);
    expect((await call<Goal[]>(goals.GET, { token: eve })).data).toEqual([]);
  });
});

describe('time blocks', () => {
  it('lists the blocks of a range and checks their times', async () => {
    const make = (title: string, start: string, end: string) => call<Timeblock>(blocks.POST, { token, body: { title, start, end } });
    const maths = await make('Maths', '2026-12-01T08:00:00Z', '2026-12-01T10:00:00Z');
    await make('Demain', '2026-12-02T08:00:00Z', '2026-12-02T09:00:00Z');
    expect((await make('À l’envers', '2026-12-01T10:00:00Z', '2026-12-01T09:00:00Z')).status).toBe(400);

    const day = await call<Timeblock[]>(blocks.GET, { token, query: { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' } });
    expect(day.data.map((b) => b.title)).toEqual(['Maths']);
    expect((await call(blocks.GET, { token, query: { from: 'yesterday' } })).status).toBe(400);

    // Moving the start past the stored end is refused.
    const bad = await call(block.PATCH, { token, params: { id: maths.data.id }, body: { start: '2026-12-01T11:00:00Z' } });
    expect(bad.status).toBe(400);
    const moved = await call<Timeblock>(block.PATCH, {
      token,
      params: { id: maths.data.id },
      body: { start: '2026-12-01T09:00:00Z', end: '2026-12-01T11:00:00Z' },
    });
    expect(moved.data.start).toBe('2026-12-01T09:00:00.000Z');
  });

  it('are published as an iCal feed', async () => {
    const { data } = await call<{ url: string }>(feedUrl.GET, { token });
    expect(data.url).toMatch(/^http:\/\/test\/api\/feed\/[\w-]+\.ics$/);
    const tokenPart = data.url.split('/').pop()!;
    const ics = await call<string>(feed.GET, { params: { token: tokenPart } });
    expect(ics.status).toBe(200);
    const read = readEvents(ics.data, 'x', new Date('2026-11-01'), new Date('2027-01-01'));
    expect(read.map((e) => [e.title, e.start])).toEqual([
      ['Maths', '2026-12-01T09:00:00.000Z'],
      ['Demain', '2026-12-02T08:00:00.000Z'],
    ]);

    // A new address retires the old one.
    await call(feedUrl.POST, { token, body: {} });
    expect((await call(feed.GET, { params: { token: tokenPart } })).status).toBe(404);
  });
});

const PARIS = `BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;

/** A school timetable as Google Calendar exports it: a weekly class, one moved, an exam day. */
const TIMETABLE = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Google Inc//Google Calendar 70.9054//EN
${PARIS}
BEGIN:VEVENT
UID:maths@test
DTSTART;TZID=Europe/Paris:20260907T090000
DTEND;TZID=Europe/Paris:20260907T110000
RRULE:FREQ=WEEKLY;BYDAY=MO
SUMMARY:Maths
END:VEVENT
BEGIN:VEVENT
UID:maths@test
RECURRENCE-ID;TZID=Europe/Paris:20261130T090000
DTSTART;TZID=Europe/Paris:20261130T140000
DTEND;TZID=Europe/Paris:20261130T160000
SUMMARY:Maths (salle B12)
END:VEVENT
BEGIN:VEVENT
UID:exam@test
DTSTART;VALUE=DATE:20261202
DTEND;VALUE=DATE:20261203
SUMMARY:Partiel
END:VEVENT
END:VCALENDAR`.replace(/\n/g, '\r\n');

describe('outside calendars', () => {
  it('expands recurring events, with their exceptions and time zone', () => {
    const week = readEvents(TIMETABLE, 'c', new Date('2026-11-30T00:00:00Z'), new Date('2026-12-07T00:00:00Z'));
    expect(week).toEqual([
      { calendarId: 'c', title: 'Maths (salle B12)', allDay: false, start: '2026-11-30T13:00:00.000Z', end: '2026-11-30T15:00:00.000Z' },
      { calendarId: 'c', title: 'Partiel', allDay: true, start: '2026-12-02', end: '2026-12-03' },
    ]);
    // In summer time, the same class is at 7:00 UTC.
    const september = readEvents(TIMETABLE, 'c', new Date('2026-09-14T00:00:00Z'), new Date('2026-09-15T00:00:00Z'));
    expect(september.map((e) => e.start)).toEqual(['2026-09-14T07:00:00.000Z']);
  });

  it('are subscribed to, read together, and a broken one is reported', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('broken') ? new Response('nope', { status: 500 }) : new Response(TIMETABLE),
    );
    const sub = await call<CalendarSub>(calendars.POST, { token, body: { name: 'Fac', url: 'webcal://school.example/t.ics' } });
    expect(sub.data.url).toBe('https://school.example/t.ics');
    expect((await call(calendars.POST, { token, body: { name: 'x', url: 'https://broken.example/a.ics' } })).status).toBe(422);

    const week = { from: '2026-11-30T00:00:00Z', to: '2026-12-07T00:00:00Z' };
    const got = await call<CalendarEvents>(events.GET, { token, query: week });
    expect(got.data.events.map((e) => e.title)).toEqual(['Maths (salle B12)', 'Partiel']);
    expect(got.data.failed).toEqual([]);
    expect((await call<CalendarEvents>(events.GET, { token: eve, query: week })).data.events).toEqual([]);

    await call(calendar.DELETE, { token, params: { id: sub.data.id } });
    expect((await call<CalendarSub[]>(calendars.GET, { token })).data).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('systems', () => {
  it('runs a system from a template and keeps its history', async () => {
    const created = await call<System>(systems.POST, { token, body: fromTemplate(templates[0]!, 'fr') });
    expect(created.status).toBe(200);
    const id = created.data.id;

    const started = await call<Run>(systemRuns.POST, { token, params: { id } });
    const runId = started.data.id;
    const answers = { s1: { note: 'Chapitre 3' }, s2: { done: true, seconds: 1500 }, s6: { value: 4 } };
    await call(run.PATCH, { token, params: { id: runId }, body: { answers } });
    const finished = await call<Run>(run.PATCH, { token, params: { id: runId }, body: { finished: true } });
    expect(finished.data.finishedAt).not.toBeNull();
    expect(finished.data.answers).toEqual(answers);

    // An unfinished run doesn't count.
    await call(systemRuns.POST, { token, params: { id } });
    const list = await call<System[]>(systems.GET, { token });
    expect(list.data).toMatchObject([{ id, runs: 1 }]);
    expect(list.data[0]!.lastRunAt).toMatch(/Z$/);

    const detail = await call<SystemDetail>(system.GET, { token, params: { id } });
    expect(detail.data.history).toHaveLength(2);

    expect((await call(run.PATCH, { token: eve, params: { id: runId }, body: { finished: false } })).status).toBe(404);
    expect((await call(systemRuns.POST, { token: eve, params: { id } })).status).toBe(404);
    expect((await call(run.PATCH, { token, params: { id: runId }, body: { answers: { s6: { value: 9 } } } })).status).toBe(400);

    await call(system.DELETE, { token, params: { id } });
    expect((await call(system.GET, { token, params: { id } })).status).toBe(404);
  });

  it('serves the templates to clients that don’t bundle them', async () => {
    const { data } = await call<{ id: string; title: { fr: string; en: string } }[]>(templateList.GET);
    expect(data.map((t) => t.id)).toEqual(templates.map((t) => t.id));
    expect(data[0]!.title.fr).toBe('Session Pomodoro');
  });

  it('refuses a system without steps', async () => {
    expect((await call(systems.POST, { token, body: { title: 'Vide', steps: [] } })).status).toBe(400);
  });
});

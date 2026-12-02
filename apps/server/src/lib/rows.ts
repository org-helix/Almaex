/** Columns the API returns for each kind of row, and their conversion to the shared types. */
import type { Run, System, Task, Timeblock } from '@helix-study/shared';
import { schema } from '../db';
import { iso } from './owner';

const { goals, tasks, timeblocks, systems, runs } = schema;

export const goalColumns = {
  id: goals.id,
  title: goals.title,
  description: goals.description,
  targetDate: goals.targetDate,
  done: goals.done,
};

export const taskColumns = {
  id: tasks.id,
  title: tasks.title,
  due: tasks.due,
  goalId: tasks.goalId,
  done: tasks.done,
  doneAt: tasks.doneAt,
};
export const toTask = (row: Omit<Task, 'doneAt'> & { doneAt: Date | null }): Task => ({ ...row, doneAt: iso(row.doneAt) });

export const blockColumns = {
  id: timeblocks.id,
  title: timeblocks.title,
  start: timeblocks.start,
  end: timeblocks.end,
  taskId: timeblocks.taskId,
};
export const toBlock = (row: Omit<Timeblock, 'start' | 'end'> & { start: Date; end: Date }): Timeblock => ({
  ...row,
  start: row.start.toISOString(),
  end: row.end.toISOString(),
});

export const systemColumns = {
  id: systems.id,
  title: systems.title,
  description: systems.description,
  steps: systems.steps,
  template: systems.template,
};
export type SystemRow = Omit<System, 'runs' | 'lastRunAt'>;

export const runColumns = {
  id: runs.id,
  systemId: runs.systemId,
  startedAt: runs.startedAt,
  finishedAt: runs.finishedAt,
  answers: runs.answers,
};
export const toRun = (row: Omit<Run, 'startedAt' | 'finishedAt'> & { startedAt: Date; finishedAt: Date | null }): Run => ({
  ...row,
  startedAt: row.startedAt.toISOString(),
  finishedAt: iso(row.finishedAt),
});

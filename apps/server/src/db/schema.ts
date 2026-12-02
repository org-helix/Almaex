import type { Answer, Block, Profile, Step } from '@helix-study/shared';
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** One row once the instance is set up: inserting it is the lock that makes setup run once. */
export const instance = pgTable('instance', {
  id: integer('id').primaryKey(),
  createdAt: createdAt(),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  profile: jsonb('profile').$type<Profile>(),
  /** Secret part of the address of the user's iCal feed (time blocks), null until asked for. */
  calendarToken: text('calendar_token').unique(),
  createdAt: createdAt(),
});

/** Bearer tokens of the apps; only their SHA-256 is stored. */
export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

/** Failed logins, to slow down password guessing. */
export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('login_attempts_email_at').on(t.email, t.at)],
);

export const folders = pgTable(
  'folders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => folders.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('folders_user_parent').on(t.userId, t.parentId)],
);

export const notes = pgTable(
  'notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    folderId: uuid('folder_id').references(() => folders.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    blocks: jsonb('blocks').$type<Block[]>().notNull().default([]),
    /** The start of the text (notePreview), kept to list notes without reading their blocks. */
    preview: text('preview').notNull().default(''),
    pinned: boolean('pinned').notNull().default(false),
    /** Set when the note is in the trash; it is deleted for good 30 days later. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notes_user_folder').on(t.userId, t.folderId)],
);

const owner = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

// ── Planning ────────────────────────────────────────────────────────────────

export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: owner(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    targetDate: date('target_date'),
    done: boolean('done').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('goals_user').on(t.userId)],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: owner(),
    // A deleted goal leaves its tasks, without a goal.
    goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    due: date('due'),
    done: boolean('done').notNull().default(false),
    doneAt: timestamp('done_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('tasks_user').on(t.userId)],
);

export const timeblocks = pgTable(
  'timeblocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: owner(),
    taskId: uuid('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    start: timestamp('start', { withTimezone: true }).notNull(),
    end: timestamp('end', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('timeblocks_user_start').on(t.userId, t.start)],
);

/** Outside calendars, read from their iCal address. */
export const calendars = pgTable('calendars', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: owner(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  createdAt: createdAt(),
});

// ── Systems ─────────────────────────────────────────────────────────────────

export const systems = pgTable(
  'systems',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: owner(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    steps: jsonb('steps').$type<Step[]>().notNull(),
    template: text('template'),
    createdAt: createdAt(),
  },
  (t) => [index('systems_user').on(t.userId)],
);

export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: owner(),
    systemId: uuid('system_id')
      .notNull()
      .references(() => systems.id, { onDelete: 'cascade' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    answers: jsonb('answers').$type<Record<string, Answer>>().notNull().default({}),
  },
  (t) => [index('runs_system_started').on(t.systemId, t.startedAt)],
);

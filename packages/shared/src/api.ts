/** What the mobile app and the server exchange. The server validates every body with these. */
import { z } from 'zod';
import { blockTypes, type Block } from './blocks';

// ── Profile (asked once, after the account is created) ───────────────────────

export const studyLevels = ['highschool', 'bachelor', 'master', 'phd', 'other'] as const;
export const studyGoals = ['organize', 'revise', 'notes', 'focus', 'projects'] as const;
export type StudyGoal = (typeof studyGoals)[number];

export const profileSchema = z.object({
  level: z.enum(studyLevels),
  field: z.string().trim().max(100),
  subjects: z.array(z.string().trim().min(1).max(60)).max(20),
  goals: z.array(z.enum(studyGoals)).max(studyGoals.length),
});
export type Profile = z.infer<typeof profileSchema>;

// ── Accounts ────────────────────────────────────────────────────────────────

const email = z.string().trim().toLowerCase().max(200).pipe(z.email());

export const setupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email,
  password: z.string().min(8).max(200),
});
export const loginSchema = z.object({ email, password: z.string().min(1).max(200) });

// ── Notes ───────────────────────────────────────────────────────────────────

const id = z.uuid();
const blockSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(blockTypes),
  // Drawings keep their strokes in the text, as JSON.
  text: z.string().max(500_000),
  checked: z.boolean().optional(),
});
const blocks = z.array(blockSchema).max(5_000);

export const folderCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  parentId: id.nullable().default(null),
});
// Moving folders is not offered yet (it needs a check against moving one into itself).
export const folderPatchSchema = z.object({ name: z.string().trim().min(1).max(100) });
export const noteCreateSchema = z.object({
  folderId: id.nullable().default(null),
  title: z.string().max(200).default(''),
  blocks: blocks.default([]),
});
export const notePatchSchema = z.object({
  folderId: id.nullable().optional(),
  pinned: z.boolean().optional(),
  title: z.string().max(200).optional(),
  blocks: blocks.optional(),
});

// ── Responses ───────────────────────────────────────────────────────────────

export interface Health {
  app: 'helix-study';
  version: string;
  /** True until the first account is created. */
  needsSetup: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  profile: Profile | null;
}

export interface Session {
  token: string;
  user: User;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
}

export interface NoteSummary {
  id: string;
  title: string;
  folderId: string | null;
  updatedAt: string;
  pinned: boolean;
  /** The start of the text, for cards. */
  preview: string;
  /** In the Recent list, which folder the note is in. */
  folderName?: string | null;
}

/** A note in the trash, kept 30 days. */
export interface TrashedNote {
  id: string;
  title: string;
  preview: string;
  deletedAt: string;
}

/** How long the trash keeps a note. */
export const TRASH_DAYS = 30;

export interface Note extends NoteSummary {
  blocks: Block[];
}

/** An image put in a note; its bytes are at /api/attachments/{id}. */
export interface Attachment {
  id: string;
  noteId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

/** The image types a note accepts, and the largest file (Vercel takes request bodies up to 4.5 MB). */
export const imageTypes = ['image/png', 'image/jpeg', 'image/svg+xml'] as const;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Note `sourceId` mentions note `targetId` with [[its title]]. */
export interface NoteLink {
  sourceId: string;
  targetId: string;
}

/** Content of one folder: its subfolders and notes. `folderId` null is the root. */
export interface FolderContent {
  folder: Folder | null;
  folders: Folder[];
  notes: NoteSummary[];
}

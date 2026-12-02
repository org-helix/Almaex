/**
 * Systems: methods you run again and again (a revision method, a weekly review…), step by
 * step, to get a result: each run keeps what you did, wrote and rated, and the system shows
 * how it goes over time. They start from templates, or from scratch.
 */
import { z } from 'zod';
import type { StudyGoal } from './api';

export const stepKinds = ['check', 'timer', 'note', 'rating'] as const;
export type StepKind = (typeof stepKinds)[number];

const stepSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().trim().min(1).max(200),
  detail: z.string().max(2_000).default(''),
  kind: z.enum(stepKinds),
  /** Timer steps only. */
  minutes: z.number().int().min(1).max(240).optional(),
});
export type Step = z.infer<typeof stepSchema>;

export const systemCreateSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().max(1_000).default(''),
  steps: z.array(stepSchema).min(1).max(50),
  template: z.string().max(40).nullable().default(null),
});
export const systemPatchSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  description: z.string().max(1_000).optional(),
  steps: z.array(stepSchema).min(1).max(50).optional(),
});

const answerSchema = z.object({
  done: z.boolean().optional(),
  value: z.number().int().min(1).max(5).optional(),
  note: z.string().max(20_000).optional(),
  /** Seconds the timer ran. */
  seconds: z.number().int().min(0).max(86_400).optional(),
});
export type Answer = z.infer<typeof answerSchema>;

export const runPatchSchema = z.object({
  answers: z.record(z.string().max(40), answerSchema).optional(),
  finished: z.boolean().optional(),
});

export interface System {
  id: string;
  title: string;
  description: string;
  steps: Step[];
  template: string | null;
  runs: number;
  lastRunAt: string | null;
}

export interface Run {
  id: string;
  systemId: string;
  startedAt: string;
  finishedAt: string | null;
  answers: Record<string, Answer>;
}

export interface SystemDetail extends System {
  history: Run[];
}

// ── Results ─────────────────────────────────────────────────────────────────

/** The average of a run's ratings, or null when it has none. */
export function runScore(system: Pick<System, 'steps'>, run: Pick<Run, 'answers'>): number | null {
  const values = system.steps
    .filter((s) => s.kind === 'rating')
    .map((s) => run.answers[s.id]?.value)
    .filter((v): v is number => v !== undefined);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** Days in a row, up to `today` (`YYYY-MM-DD` keys), with at least one finished run. */
export function streak(runDays: string[], today: string): number {
  const days = new Set(runDays);
  const d = new Date(`${today}T12:00:00Z`);
  // A streak still counts when today's run isn't done yet.
  if (!days.has(today)) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  while (days.has(d.toISOString().slice(0, 10))) {
    n++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}

// ── Templates ───────────────────────────────────────────────────────────────

type Text = { fr: string; en: string };
interface TemplateStep {
  title: Text;
  detail?: Text;
  kind: StepKind;
  minutes?: number;
}
export interface Template {
  id: string;
  title: Text;
  description: Text;
  /** Profile goals it serves: templates for the user's goals are suggested first. */
  goals: StudyGoal[];
  steps: TemplateStep[];
}

const t = (fr: string, en: string): Text => ({ fr, en });
const rating = (fr: string, en: string): TemplateStep => ({ title: t(fr, en), kind: 'rating' });

export const templates: Template[] = [
  {
    id: 'pomodoro',
    title: t('Session Pomodoro', 'Pomodoro session'),
    description: t('Deux blocs de 25 minutes de concentration, avec des pauses courtes.', 'Two 25-minute focus blocks, with short breaks.'),
    goals: ['focus', 'organize'],
    steps: [
      { title: t('Choisir une seule tâche', 'Pick one task'), detail: t('Écris-la : c’est la seule chose sur laquelle tu travailles.', 'Write it down: it is the only thing you work on.'), kind: 'note' },
      { title: t('Concentration', 'Focus'), detail: t('Téléphone retourné, notifications coupées.', 'Phone face down, notifications off.'), kind: 'timer', minutes: 25 },
      { title: t('Pause', 'Break'), detail: t('Lève-toi, bois de l’eau, loin de l’écran.', 'Stand up, drink water, away from screens.'), kind: 'timer', minutes: 5 },
      { title: t('Concentration', 'Focus'), kind: 'timer', minutes: 25 },
      { title: t('Ce que tu as fait', 'What you did'), kind: 'note' },
      rating('Ta concentration', 'Your focus'),
    ],
  },
  {
    id: 'active-recall',
    title: t('Rappel actif', 'Active recall'),
    description: t('Relire, fermer le cours, tout réécrire de mémoire, puis corriger.', 'Read, close the course, write everything from memory, then correct.'),
    goals: ['revise'],
    steps: [
      { title: t('Le chapitre du jour', 'Today’s chapter'), kind: 'note' },
      { title: t('Relire attentivement', 'Read it carefully'), kind: 'timer', minutes: 10 },
      { title: t('Cours fermé : écris tout ce que tu retiens', 'Course closed: write all you remember'), detail: t('Définitions, schémas, exemples. Sans regarder.', 'Definitions, diagrams, examples. No peeking.'), kind: 'note' },
      { title: t('Compare avec le cours et corrige', 'Compare with the course and correct'), detail: t('Note ce que tu avais oublié : c’est ce qu’il faut revoir.', 'Note what you had forgotten: that is what to review.'), kind: 'check' },
      rating('Ta maîtrise du chapitre', 'How well you know it'),
    ],
  },
  {
    id: 'feynman',
    title: t('Méthode Feynman', 'Feynman technique'),
    description: t('Expliquer un concept simplement pour voir ce que tu n’as pas compris.', 'Explain a concept simply to find what you haven’t understood.'),
    goals: ['revise', 'notes'],
    steps: [
      { title: t('Le concept', 'The concept'), kind: 'note' },
      { title: t('Explique-le comme à un enfant de 12 ans', 'Explain it to a 12-year-old'), kind: 'note' },
      { title: t('Où as-tu bloqué ?', 'Where did you get stuck?'), kind: 'note' },
      { title: t('Retourne aux sources sur ces points', 'Go back to the sources on those points'), kind: 'timer', minutes: 15 },
      { title: t('Réexplique, plus simplement', 'Explain it again, more simply'), kind: 'note' },
      rating('Clarté de ton explication', 'How clear your explanation is'),
    ],
  },
  {
    id: 'exam-prep',
    title: t('Préparation d’examen', 'Exam preparation'),
    description: t('Une séance quotidienne : révision, annales, erreurs à retenir.', 'A daily session: revision, past papers, mistakes to remember.'),
    goals: ['revise', 'organize'],
    steps: [
      { title: t('Chapitres qui restent', 'Chapters left'), kind: 'note' },
      { title: t('Révision', 'Revision'), kind: 'timer', minutes: 45 },
      { title: t('Exercices ou annales', 'Exercises or past papers'), kind: 'timer', minutes: 30 },
      { title: t('Erreurs à retenir', 'Mistakes to remember'), kind: 'note' },
      rating('Ta confiance pour l’examen', 'Your confidence for the exam'),
    ],
  },
  {
    id: 'cornell',
    title: t('Révision Cornell', 'Cornell review'),
    description: t('Transformer la note d’un cours en questions et en résumé.', 'Turn a lecture’s notes into questions and a summary.'),
    goals: ['notes', 'revise'],
    steps: [
      { title: t('Relis tes notes du cours', 'Read your lecture notes'), kind: 'timer', minutes: 5 },
      { title: t('Les questions-clés', 'The key questions'), detail: t('Une question par idée importante.', 'One question per important idea.'), kind: 'note' },
      { title: t('Résumé en trois phrases', 'Summary in three sentences'), kind: 'note' },
      { title: t('Teste-toi sur les questions, notes cachées', 'Test yourself on the questions, notes hidden'), kind: 'check' },
      rating('Ta compréhension', 'Your understanding'),
    ],
  },
  {
    id: 'weekly-review',
    title: t('Revue de la semaine', 'Weekly review'),
    description: t('Vider sa tête, faire le point et choisir les priorités de la semaine.', 'Empty your head, take stock and choose the week’s priorities.'),
    goals: ['organize', 'projects'],
    steps: [
      { title: t('Vide ta tête', 'Empty your head'), detail: t('Tout ce qui te trotte dans la tête, en vrac.', 'Everything on your mind, in any order.'), kind: 'note' },
      { title: t('Revois la semaine passée et celle qui vient', 'Review last week and the next one'), kind: 'check' },
      { title: t('Mets à jour tes tâches', 'Update your tasks'), kind: 'check' },
      { title: t('Trois priorités pour la semaine', 'Three priorities for the week'), kind: 'note' },
      rating('Ta semaine', 'Your week'),
    ],
  },
  {
    id: 'project-kickoff',
    title: t('Lancer un projet', 'Start a project'),
    description: t('De l’idée à la première étape planifiée.', 'From the idea to the first planned step.'),
    goals: ['projects'],
    steps: [
      { title: t('L’objectif en une phrase', 'The goal in one sentence'), kind: 'note' },
      { title: t('À quoi ressemble « fini » ?', 'What does “done” look like?'), kind: 'note' },
      { title: t('Les grandes étapes', 'The main steps'), kind: 'note' },
      { title: t('Planifie la première étape', 'Plan the first step'), detail: t('Ajoute-la dans Planning, avec une date.', 'Add it in Planning, with a date.'), kind: 'check' },
      rating('Ta motivation', 'Your motivation'),
    ],
  },
];

/** A template, in one language, ready to create a system from. */
export function fromTemplate(template: Template, lang: 'fr' | 'en'): z.input<typeof systemCreateSchema> {
  return {
    title: template.title[lang],
    description: template.description[lang],
    template: template.id,
    steps: template.steps.map((s, i) => ({
      id: `s${i + 1}`,
      title: s.title[lang],
      detail: s.detail?.[lang] ?? '',
      kind: s.kind,
      ...(s.minutes ? { minutes: s.minutes } : {}),
    })),
  };
}

/** Templates for the user's goals first, the others after. */
export function suggestedTemplates(goals: StudyGoal[]): { template: Template; suggested: boolean }[] {
  const scored = templates.map((template) => ({ template, suggested: template.goals.some((g) => goals.includes(g)) }));
  return [...scored.filter((s) => s.suggested), ...scored.filter((s) => !s.suggested)];
}

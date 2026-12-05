import guides from './study-methods.json';
import type { StudyGoal } from './api';

type Text = Record<'fr' | 'en', string>;

export interface StudyMethod {
  id: string;
  cover: string;
  goals: string[];
  title: Text;
  summary: Text;
  benefit: Text;
  steps: Text[];
  combinations: { method: string; text: Text }[];
  resources: { title: Text; url: string }[];
}

export const studyMethods: readonly StudyMethod[] = guides;

export function methodsForGoals(goals: readonly StudyGoal[]) {
  const relevant = (method: StudyMethod) => method.goals.some((goal) => goals.some((wanted) => wanted === goal));
  return [...studyMethods].sort((a, b) => Number(relevant(b)) - Number(relevant(a)));
}

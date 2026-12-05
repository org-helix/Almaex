import { expect, it } from 'vitest';
import { methodsForGoals, studyMethods } from './study-methods';

it('links each bilingual guide to existing methods and HTTPS resources', () => {
  const ids = new Set(studyMethods.map(({ id }) => id));
  expect(ids.size).toBe(studyMethods.length);
  for (const guide of studyMethods) {
    for (const lang of ['fr', 'en'] as const) {
      expect(guide.title[lang]).toBeTruthy();
      expect(guide.benefit[lang]).toBeTruthy();
      expect(guide.steps.length).toBeGreaterThan(0);
      expect(guide.steps.every((step) => !!step[lang])).toBe(true);
    }
    for (const combo of guide.combinations) {
      expect(ids.has(combo.method)).toBe(true);
      expect(combo.method).not.toBe(guide.id);
    }
    expect(guide.resources.length).toBeGreaterThan(0);
    for (const resource of guide.resources) {
      expect(new URL(resource.url).protocol).toBe('https:');
    }
  }
  expect(methodsForGoals(['focus'])[0]?.id).toBe('pomodoro');
});

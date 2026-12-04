import { describe, expect, it } from 'vitest';
import { completeLink, linkQuery, suggestTitles } from './links';

describe('links being written', () => {
  it('finds the link at the cursor, on its line and still open', () => {
    expect(linkQuery('Voir [[Ch', 9)).toEqual({ from: 7, typed: 'Ch' });
    expect(linkQuery('[[Fin]] et', 10)).toBeNull();
    expect(linkQuery('[[a\nb', 5)).toBeNull();
  });

  it('offers titles best first, each once', () => {
    const titles = ['Physique', 'Chapitre 2', 'Révisions chapitre', 'chapitre 2', 'Maths'];
    expect(suggestTitles(titles, 'chap')).toEqual(['Chapitre 2', 'Révisions chapitre']);
    expect(suggestTitles(titles, 'pq')).toEqual(['Physique']);
  });

  it('completes the title and closes the link once', () => {
    expect(completeLink('Voir [[Ch', 7, 9, 'Chapitre 2')).toEqual({ text: 'Voir [[Chapitre 2]]', cursor: 19 });
    expect(completeLink('[[Ch]] ok', 2, 4, 'Chapitre 2')).toEqual({ text: '[[Chapitre 2]] ok', cursor: 14 });
  });
});

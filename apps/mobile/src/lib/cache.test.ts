import AsyncStorage from '@react-native-async-storage/async-storage';
import { DataCache } from './cache';
import type { User } from '@helix-study/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return {
    default: {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => void values.set(key, value),
      removeItem: async (key: string) => void values.delete(key),
      clear: async () => values.clear(),
    },
  };
});

const user = (id: string): User => ({ id, name: id, email: `${id}@example.test`, profile: null, isAdmin: false });

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('DataCache', () => {
  it('isolates accounts and servers, including after reopening', async () => {
    const alice = user('alice');
    const a = new DataCache();
    const b = new DataCache();
    await a.configure('example.test/', alice);
    await b.configure('other.test', alice);
    expect(a.commit(a.ticket('/api/tasks'), '/api/tasks', ['alice'])).toBe(true);
    expect(b.commit(b.ticket('/api/tasks'), '/api/tasks', ['other'])).toBe(true);
    await a.flush();

    const reopened = new DataCache();
    await reopened.configure('https://example.test', alice);
    expect(reopened.peek('/api/tasks')).toEqual(['alice']);
    expect(reopened.peek('/api/folders/root')).toBeNull();
  });

  it('rejects reads older than another read or a mutation', async () => {
    const cache = new DataCache();
    await cache.configure('example.test', user('alice'));
    const old = cache.ticket('/api/tasks');
    const fresh = cache.ticket('/api/tasks');
    expect(cache.commit(fresh, '/api/tasks', ['fresh'])).toBe(true);
    expect(cache.commit(old, '/api/tasks', ['old'])).toBe(false);
    const beforeDelete = cache.ticket('/api/tasks');
    cache.mutated('DELETE', '/api/tasks/t1', null);
    expect(cache.commit(beforeDelete, '/api/tasks', ['stale'])).toBe(false);
  });

  it('removes a deleted note everywhere and never restores it', async () => {
    const cache = new DataCache();
    await cache.configure('example.test', user('alice'));
    const note = { id: 'n1', title: 'gone', folderId: null, blocks: [] };
    const kept = { id: 'n2', title: 'kept', folderId: null, blocks: [] };
    for (const [path, value] of [
      ['/api/notes/n1', note],
      ['/api/trash', [{ id: 'another' }]],
      ['/api/notes/recent', [note, kept]],
      ['/api/folders/root', { folder: null, notes: [note, kept] }],
    ] as const) expect(cache.commit(cache.ticket(path), path, value)).toBe(true);

    cache.mutated('DELETE', '/api/notes/n1', null);
    expect(cache.peek('/api/notes/n1')).toBeNull();
    expect(cache.peek('/api/trash')).toBeNull();
    expect(cache.peek('/api/notes/recent')).toEqual([kept]);
    expect(cache.peek('/api/folders/root')).toEqual({ folder: null, notes: [kept] });
    await cache.flush();

    const reopened = new DataCache();
    await reopened.configure('example.test', user('alice'));
    expect(reopened.peek('/api/notes/recent')).toEqual([kept]);
    expect(reopened.peek('/api/trash')).toBeNull();
  });

  it('writes ordered note summaries when a note is moved and edited', async () => {
    const cache = new DataCache();
    await cache.configure('example.test', user('alice'));
    const pinned = { id: 'pinned', pinned: true, updatedAt: '2026-12-01T00:00:00.000Z' };
    const later = { id: 'later', pinned: false, updatedAt: '2026-12-04T00:00:00.000Z' };
    const note = {
      id: 'n1', title: 'Edited', folderId: 'f1', pinned: false,
      updatedAt: '2026-12-03T00:00:00.000Z', blocks: [{ id: 'b1', type: 'paragraph', text: '**New** text' }],
    };
    const folder = { id: 'f1', name: 'Study', parentId: null };
    for (const [path, value] of [
      ['/api/folders/root', { folder: null, notes: [{ id: 'n1' }] }],
      ['/api/folders/f1', { folder, notes: [pinned, later] }],
      ['/api/notes/recent', [pinned, later, { id: 'n1' }]],
    ] as const) expect(cache.commit(cache.ticket(path), path, value)).toBe(true);

    cache.mutated('PATCH', '/api/notes/n1', note);
    const { blocks, ...fields } = note;
    const summary = { ...fields, preview: 'New text' };
    expect(cache.peek('/api/notes/n1')).toEqual({ ...summary, blocks });
    expect(cache.peek('/api/folders/root')).toEqual({ folder: null, notes: [] });
    expect(cache.peek('/api/folders/f1')).toEqual({ folder, notes: [pinned, later, summary] });
    expect(cache.peek('/api/notes/recent')).toEqual([pinned, later, { ...summary, folderName: 'Study' }]);

    cache.mutated('PATCH', '/api/notes/n1', { ...note, pinned: true, preview: 'Server preview' });
    expect(cache.peek('/api/folders/f1')).toEqual({
      folder, notes: [{ ...summary, pinned: true, preview: 'Server preview' }, pinned, later],
    });
  });

  it('clears memory, disk and the last account on sign-out', async () => {
    const cache = new DataCache();
    await cache.configure('example.test', user('alice'));
    expect(cache.commit(cache.ticket('/api/systems'), '/api/systems', ['system'])).toBe(true);
    expect(await cache.restoreUser('example.test')).toMatchObject({ id: 'alice' });
    await cache.clear();
    expect(cache.peek('/api/systems')).toBeNull();
    expect(await cache.restoreUser('example.test')).toBeNull();
    const reopened = new DataCache();
    await reopened.configure('example.test', user('alice'));
    expect(reopened.peek('/api/systems')).toBeNull();
  });
});

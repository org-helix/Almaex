import { notePreview, type Folder, type FolderContent, type Note, type NoteSummary, type User } from '@helix-study/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';

const VERSION = 1;
const LAST_USER_KEY = 'almaex.cache.last-user';

type Snapshot = {
  version: number;
  server: string;
  userId: string;
  entries: Record<string, unknown>;
};

export type CacheTicket = { revision: number; read: number };
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

const normalize = (server: string) => {
  const value = server.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
};

const keyFor = (server: string, userId: string) => `almaex.cache.${encodeURIComponent(server)}.${userId}`;

/** Last-read JSON, scoped to one account on one server. Tokens stay in SecureStore. */
export class DataCache {
  private server = '';
  private userId = '';
  private key = '';
  private entries = new Map<string, unknown>();
  private reads = new Map<string, number>();
  private session = 0;
  private revision = 0;
  private writes: Promise<unknown> = Promise.resolve();

  get sessionId(): number {
    return this.session;
  }

  async configure(server: string, user: User): Promise<void> {
    const session = ++this.session;
    this.revision += 1;
    this.server = normalize(server);
    this.userId = user.id;
    this.key = keyFor(this.server, user.id);
    this.entries.clear();
    this.reads.clear();
    try {
      const raw = await AsyncStorage.getItem(this.key);
      const saved = raw ? JSON.parse(raw) as Snapshot : null;
      if (session === this.session && saved?.version === VERSION && saved.server === this.server && saved.userId === this.userId && saved.entries && typeof saved.entries === 'object') {
        this.entries = new Map(Object.entries(saved.entries));
      }
    } catch {
      // A broken or old cache is simply ignored; the network remains the source of truth.
    }
    if (session === this.session) await this.rememberUser(user);
  }

  async restoreUser(server: string): Promise<User | null> {
    try {
      const raw = await AsyncStorage.getItem(LAST_USER_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as { version: number; server: string; user: User };
      return saved.version === VERSION && saved.server === normalize(server) && saved.user.id ? saved.user : null;
    } catch {
      return null;
    }
  }

  async rememberUser(user: User): Promise<void> {
    if (user.id !== this.userId) return;
    this.entries.set('/api/me', user);
    this.persist();
    const value = JSON.stringify({ version: VERSION, server: this.server, user });
    this.writes = this.writes.then(() => AsyncStorage.setItem(LAST_USER_KEY, value)).catch(() => {});
    await this.flush();
  }

  flush(): Promise<unknown> {
    return this.writes;
  }

  peek<T>(path: string): T | null {
    return this.entries.has(path) ? (this.entries.get(path) as T) : null;
  }

  ticket(path: string): CacheTicket {
    const read = (this.reads.get(path) ?? 0) + 1;
    this.reads.set(path, read);
    return { revision: this.revision, read };
  }

  commit(ticket: CacheTicket, path: string, data: unknown): boolean {
    if (ticket.revision !== this.revision || ticket.read !== this.reads.get(path)) return false;
    this.entries.set(path, data);
    this.persist();
    return true;
  }

  /** Applies only successful server writes. Failed writes never change cached data. */
  mutated(method: Method, path: string, response: unknown): void {
    if (method === 'GET') return;
    this.revision += 1;
    const route = path.split('?')[0]!;
    if (route === '/api/me') {
      this.entries.set(route, response);
      const user = response as User;
      if (user.id === this.userId) void this.rememberUser(user);
      return;
    }
    if (isResource(route, '/api/notes') || isResource(route, '/api/folders') || isResource(route, '/api/trash')) {
      this.mutateNotes(method, route, response);
      return;
    }
    if (isResource(route, '/api/tasks') || isResource(route, '/api/goals')) {
      const base = route.startsWith('/api/tasks') ? '/api/tasks' : '/api/goals';
      this.updateList(base, method, route, response);
      if (base === '/api/tasks') {
        this.entries.delete('/api/goals');
        this.deletePrefix('/api/timeblocks');
      } else if (method === 'DELETE') this.entries.delete('/api/tasks');
      this.persist();
      return;
    }
    if (isResource(route, '/api/timeblocks')) {
      this.deletePrefix('/api/timeblocks');
    } else if (isResource(route, '/api/calendars')) {
      if (route !== '/api/calendars/feed') this.updateList('/api/calendars', method, route, response);
      this.deletePrefix('/api/calendars/events?');
    } else if (isResource(route, '/api/runs')) {
      this.entries.delete('/api/systems');
      this.deletePrefix('/api/systems/');
    } else if (isResource(route, '/api/systems')) {
      this.updateList('/api/systems', method, route, response);
      this.deletePrefix('/api/systems/');
    }
    this.persist();
  }

  private mutateNotes(method: Method, route: string, response: unknown): void {
    if (route === '/api/trash' && method === 'DELETE') {
      this.entries.set('/api/trash', []);
      this.persist();
      return;
    }
    if (route.startsWith('/api/trash/')) {
      const id = route.split('/').pop()!;
      this.updateList('/api/trash', method, route, response, id);
      this.persist();
      return;
    }
    if (isResource(route, '/api/folders')) {
      this.deletePrefix('/api/folders');
      if (method === 'DELETE') this.deletePrefix('/api/notes/');
      this.entries.delete('/api/notes/recent');
      this.entries.delete('/api/notes/graph');
      this.entries.delete('/api/trash');
      this.persist();
      return;
    }
    if (!isResource(route, '/api/notes') || route.endsWith('/by-title')) return;
    const deleted = method === 'DELETE';
    const note = response as Note | null;
    const id = deleted ? route.split('/').pop()! : Array.isArray(note?.blocks) ? note.id : undefined;
    if (!id) return;

    let summary: NoteSummary | undefined;
    if (deleted) {
      this.entries.delete(`/api/notes/${id}`);
      this.entries.delete('/api/trash');
    } else if (note) {
      const { blocks, ...fields } = note;
      summary = { ...fields, preview: fields.preview ?? notePreview(blocks) };
      this.entries.set(`/api/notes/${id}`, { ...summary, blocks });
      if (route.endsWith('/restore')) {
        this.updateList('/api/trash', 'DELETE', route, null, id);
      }
    }

    const target = `/api/folders/${summary?.folderId ?? 'root'}`;
    for (const path of this.entries.keys()) {
      if (!path.startsWith('/api/folders/')) continue;
      const content = this.peek<FolderContent>(path);
      if (!content?.notes) continue;
      const notes = content.notes.filter((item) => item.id !== id);
      if (summary && path === target) notes.push(summary);
      this.entries.set(path, { ...content, notes: notes.sort(compareNotes) });
    }

    const recent = this.peek<NoteSummary[]>('/api/notes/recent');
    if (recent) {
      const notes = recent.filter((item) => item.id !== id);
      if (summary) {
        const folder = this.peek<FolderContent>(target)?.folder
          ?? this.peek<Folder[]>('/api/folders')?.find((item) => item.id === summary.folderId);
        const previous = recent.find((item) => item.id === id && item.folderId === summary.folderId);
        notes.push({ ...summary, folderName: folder?.name ?? previous?.folderName ?? null });
      }
      this.entries.set('/api/notes/recent', notes.sort(compareNotes).slice(0, 50));
    }
    this.entries.delete('/api/notes/graph');
    this.persist();
  }

  private updateList(path: string, method: Method, route: string, response: unknown, routeId?: string): void {
    const current = this.peek<unknown[]>(path);
    if (!current) return;
    const entity = response as { id?: string } | null;
    const id = entity?.id ?? routeId ?? (method === 'DELETE' ? route.split('/').pop() : undefined);
    if (!id) {
      this.entries.delete(path);
      return;
    }
    const next = current.filter((item) => (item as { id?: string })?.id !== id);
    if (method !== 'DELETE' && entity?.id) next.unshift(response);
    this.entries.set(path, next);
  }

  private deletePrefix(prefix: string): void {
    for (const path of this.entries.keys()) if (path.startsWith(prefix)) this.entries.delete(path);
  }

  private persist(): void {
    if (!this.key) return;
    const snapshot: Snapshot = {
      version: VERSION,
      server: this.server,
      userId: this.userId,
      entries: Object.fromEntries(this.entries),
    };
    const value = JSON.stringify(snapshot);
    const key = this.key;
    this.writes = this.writes.then(() => AsyncStorage.setItem(key, value)).catch(() => {});
  }

  async clear(): Promise<void> {
    this.session += 1;
    this.revision += 1;
    this.entries.clear();
    this.reads.clear();
    const key = this.key;
    const server = this.server;
    const userId = this.userId;
    this.key = '';
    this.server = '';
    this.userId = '';
    await this.writes.catch(() => {});
    try {
      if (key) await AsyncStorage.removeItem(key);
      const raw = await AsyncStorage.getItem(LAST_USER_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { server?: string; user?: User };
        if (saved.server === server && saved.user?.id === userId) await AsyncStorage.removeItem(LAST_USER_KEY);
      }
    } catch {
      // Memory is cleared even if persistent storage is unavailable.
    }
  }
}

const compareNotes = (a: NoteSummary, b: NoteSummary) =>
  Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

const isResource = (route: string, base: string) => route === base || route.startsWith(`${base}/`);

export const dataCache = new DataCache();

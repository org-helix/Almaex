/**
 * The Notes tab: the subfolders and notes of one folder (`null`: the top level), or the
 * recent notes of every folder. As a list (swipe a note to edit or delete it) or a grid.
 */
import type { Folder, FolderContent, Note, NoteSummary, TrashedNote } from '@helix-study/shared';
import { router, Stack, useFocusEffect } from 'expo-router';
import { Clock, Ellipsis, FolderPlus, LayoutGrid, List, NotebookPen, Plus, Trash } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, RefreshControl, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { errorText, useApp } from '../lib/app';
import { useColumns, useWide } from '../lib/layout';
import { usePref } from '../lib/prefs';
import { space } from '../lib/theme';
import { SectionHero } from './brand';
import { NoteActionsSheet } from './notes/NoteActionsSheet';
import { FolderItem, NoteCard, NoteRow } from './notes/NoteItems';
import { Prompt, type PromptRequest } from './Prompt';
import { Toast, type ToastMessage } from './Toast';
import { Empty, ErrorText, IconButton, ListRow, Segmented } from './ui';

type Item = { kind: 'folder'; folder: Folder } | { kind: 'note'; note: NoteSummary } | { kind: 'gap'; key: string };

export function FolderView({ folderId }: { folderId: string | null }) {
  const { api, t, colors } = useApp();
  const wide = useWide();
  const [view, setView] = usePref<'list' | 'grid'>('notes.view', 'list');
  const [mode, setMode] = useState<'folders' | 'recent'>('folders');
  const [content, setContent] = useState<FolderContent | null>(null);
  const [recent, setRecent] = useState<NoteSummary[] | null>(null);
  const [trashed, setTrashed] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState<PromptRequest | null>(null);
  const [editing, setEditing] = useState<NoteSummary | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const root = folderId === null;
  const showRecent = root && mode === 'recent';
  const grid = view === 'grid';
  // Cards of at least 170 px; the side menu of wide screens takes 256.
  const columns = useColumns(170, 4, (wide ? 256 : 0) + space(8));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, r, bin] = await Promise.all([
        api<FolderContent>(`/api/folders/${folderId ?? 'root'}`),
        root ? api<NoteSummary[]>('/api/notes/recent') : Promise.resolve(null),
        root ? api<TrashedNote[]>('/api/trash') : Promise.resolve(null),
      ]);
      setContent(c);
      setRecent(r);
      if (bin) setTrashed(bin.length);
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setLoading(false);
    }
  }, [api, folderId, root, t]);

  // Reload each time the screen shows, so a note edited or deleted elsewhere is up to date.
  useFocusEffect(useCallback(() => void load(), [load]));

  const act = async (task: () => Promise<unknown>) => {
    try {
      await task();
    } catch (e) {
      setError(errorText(e, t));
    }
    load();
  };

  const newNote = () =>
    act(async () => {
      const note = await api<Note>('/api/notes', 'POST', { folderId });
      router.push(`/note/${note.id}`);
    });

  const newFolder = () =>
    setPrompt({ title: t.newFolder, onSubmit: (name) => act(() => api('/api/folders', 'POST', { name, parentId: folderId })) });

  const trashNote = (note: NoteSummary) => {
    setEditing(null);
    act(() => api(`/api/notes/${note.id}`, 'DELETE'));
    setToast({
      text: t.movedToTrash,
      action: { label: t.undo, run: () => act(() => api(`/api/notes/${note.id}/restore`, 'POST', {})) },
    });
  };

  const folderMenu = (folder: Folder, inside: boolean) =>
    Alert.alert(folder.name, undefined, [
      {
        text: t.rename,
        onPress: () =>
          setPrompt({
            title: t.rename,
            initial: folder.name,
            onSubmit: (v) => act(() => api(`/api/folders/${folder.id}`, 'PATCH', { name: v })),
          }),
      },
      {
        text: t.delete,
        style: 'destructive',
        onPress: () =>
          Alert.alert(t.deleteFolderConfirm(folder.name), undefined, [
            { text: t.cancel, style: 'cancel' },
            {
              text: t.delete,
              style: 'destructive',
              onPress: () =>
                act(async () => {
                  await api(`/api/folders/${folder.id}`, 'DELETE');
                  if (inside) router.back();
                }),
            },
          ]),
      },
      { text: t.cancel, style: 'cancel' },
    ]);

  const folderItems = showRecent ? [] : (content?.folders ?? []).map((folder) => ({ kind: 'folder' as const, folder }));
  // In the grid, empty cells end the folders' last row, so notes start on a row of their own.
  const gaps = grid && folderItems.length % columns ? columns - (folderItems.length % columns) : 0;
  const items: Item[] = [
    ...folderItems,
    ...Array.from({ length: gaps }, (_, i) => ({ kind: 'gap' as const, key: `gap${i}` })),
    ...((showRecent ? recent : content?.notes) ?? []).map((note) => ({ kind: 'note' as const, note })),
  ];
  const loaded = showRecent ? recent !== null : content !== null;

  const render = ({ item }: { item: Item }) =>
    item.kind === 'gap' ? (
      <View style={{ flex: 1 / columns }} />
    ) : (
    <Animated.View entering={FadeIn.duration(200)} layout={LinearTransition.duration(200)} style={{ flex: grid ? 1 / columns : undefined, padding: grid ? space(1) : 0 }}>
      {item.kind === 'folder' ? (
        <FolderItem folder={item.folder} grid={grid} onOpen={() => router.push(`/notes/${item.folder.id}`)} onEdit={() => folderMenu(item.folder, false)} />
      ) : grid ? (
        <NoteCard note={item.note} onOpen={() => router.push(`/note/${item.note.id}`)} onEdit={() => setEditing(item.note)} />
      ) : (
        <NoteRow
          note={item.note}
          onOpen={() => router.push(`/note/${item.note.id}`)}
          onEdit={() => setEditing(item.note)}
          onDelete={() => trashNote(item.note)}
        />
      )}
    </Animated.View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen
        options={{
          title: root ? t.tabNotes : (content?.folder?.name ?? ''),
          // A tab's first screen has nowhere to go back to (not to the sign-up screens).
          ...(root ? { headerBackVisible: false, headerLeft: () => null } : {}),
          headerRight: () => (
            <View style={{ flexDirection: 'row' }}>
              <IconButton icon={grid ? List : LayoutGrid} label={grid ? t.viewList : t.viewGrid} onPress={() => setView(grid ? 'list' : 'grid')} />
              {!root && content?.folder && <IconButton icon={Ellipsis} label={t.folderActions} onPress={() => folderMenu(content.folder!, true)} />}
              <IconButton icon={FolderPlus} label={t.newFolder} onPress={newFolder} />
              <IconButton icon={Plus} label={t.newNote} onPress={newNote} color={colors.accent} />
            </View>
          ),
        }}
      />
      <Animated.FlatList
        key={grid ? `grid-${columns}` : 'list'}
        data={items}
        numColumns={grid ? columns : 1}
        keyExtractor={(item) => (item.kind === 'folder' ? item.folder.id : item.kind === 'note' ? item.note.id : item.key)}
        columnWrapperStyle={grid ? { alignItems: 'flex-start' } : undefined}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
        contentContainerStyle={{ padding: space(grid ? 3 : 4), gap: space(1), paddingBottom: space(24) }}
        ListHeaderComponent={
          <View style={{ gap: space(3), paddingBottom: space(2), paddingHorizontal: grid ? space(1) : 0 }}>
            {root && <SectionHero eyebrow={t.heroNotes[0]} lead={t.heroNotes[1]} accent={t.heroNotes[2]} />}
            {root && (
              <Segmented
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'folders', label: t.showFolders },
                  { value: 'recent', label: t.recent },
                ]}
              />
            )}
            <ErrorText>{error}</ErrorText>
          </View>
        }
        ListEmptyComponent={
          loaded ? <Empty icon={showRecent ? Clock : NotebookPen} title={showRecent ? t.recent : t.tabNotes} text={showRecent ? t.emptyRecent : t.emptyFolder} /> : undefined
        }
        ListFooterComponent={
          root && !showRecent ? (
            <View style={{ paddingTop: space(4), paddingHorizontal: grid ? space(1) : 0 }}>
              <ListRow icon={Trash} title={t.trashCount(trashed)} onPress={() => router.push('/trash')} />
            </View>
          ) : undefined
        }
        renderItem={render}
      />
      <NoteActionsSheet
        note={editing}
        onClose={() => setEditing(null)}
        onDelete={trashNote}
        onChanged={() => {
          setEditing(null);
          load();
        }}
      />
      <Prompt request={prompt} onClose={() => setPrompt(null)} />
      <Toast message={toast} onHide={useCallback(() => setToast(null), [])} />
    </View>
  );
}

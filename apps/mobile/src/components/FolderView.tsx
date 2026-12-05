/**
 * The Notes tab: the subfolders and notes of one folder (`null`: the top level), or the
 * recent notes of every folder. As a list (swipe a note to edit or delete it) or a grid.
 */
import type { Folder, FolderContent, Note, NoteSummary, TrashedNote } from '@helix-study/shared';
import { router, Stack } from 'expo-router';
import { ChevronDown, ChevronRight, Clock, Ellipsis, Folder as FolderIcon, FolderPlus, LayoutGrid, List, NotebookPen, Plus, Trash } from 'lucide-react-native';
import { useCallback, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Alert, RefreshControl, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { errorText, useApp, useExpandedFolders } from '../lib/app';
import { useColumns, useWide } from '../lib/layout';
import { usePref } from '../lib/prefs';
import { useCachedApi } from '../lib/useCachedApi';
import { space } from '../lib/theme';
import { SectionHero } from './brand';
import { NoteActionsSheet } from './notes/NoteActionsSheet';
import { NoteCard, NoteRow } from './notes/NoteItems';
import { Prompt, type PromptRequest } from './Prompt';
import { Toast, type ToastMessage } from './Toast';
import { Empty, ErrorText, IconButton, ListRow, Segmented } from './ui';

function FolderDrag({ children, onStart, onMove, onDrop, onFinish }: {
  children: ReactNode;
  onStart: () => void;
  onMove: (x: number, y: number) => void;
  onDrop: (x: number, y: number) => void;
  onFinish: () => void;
}) {
  const gesture = Gesture.Pan().activateAfterLongPress(350).runOnJS(true)
    .onStart(onStart)
    .onUpdate(({ absoluteX, absoluteY }) => onMove(absoluteX, absoluteY))
    .onEnd(({ absoluteX, absoluteY }) => onDrop(absoluteX, absoluteY))
    .onFinalize(onFinish);
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>;
}

export function FolderView({ folderId }: { folderId: string | null }) {
  const { api, t, colors, lang, motion } = useApp();
  const { expanded, setExpanded } = useExpandedFolders();
  const [dragging, setDragging] = useState<string | null>(null);
  const [hover, setHover] = useState<{ id: string | null } | null>(null);
  const dropRows = useRef(new Map<string | null, ComponentRef<typeof View>>());
  const targets = useRef(new Map<string | null, { x: number; y: number; width: number; height: number }>());
  const wide = useWide();
  const [view, setView] = usePref<'list' | 'grid'>('notes.view', 'list');
  const [mode, setMode] = useState<'folders' | 'recent'>('folders');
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
  const { data: content, reload: reloadContent, error: contentError } = useCachedApi<FolderContent>(`/api/folders/${folderId ?? 'root'}`);
  const { data: recent, reload: reloadRecent, error: recentError } = useCachedApi<NoteSummary[]>(root ? '/api/notes/recent' : null);
  const { data: trash, reload: reloadTrash, error: trashError } = useCachedApi<TrashedNote[]>(root ? '/api/trash' : null);
  const { data: tree, reload: reloadTree, error: treeError } = useCachedApi<Folder[]>('/api/folders');
  const trashed = trash?.length ?? 0;
  const hideToast = useCallback(() => setToast(null), [setToast]);

  const load = useCallback(async () => {
    setError('');
    await Promise.all([reloadContent(), reloadRecent(), reloadTrash(), reloadTree()]);
  }, [reloadContent, reloadRecent, reloadTrash, reloadTree]);

  const refresh = async () => {
    setLoading(true);
    await load();
    setLoading(false);
  };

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
    act(async () => {
      await api(`/api/notes/${note.id}`, 'DELETE');
      setToast({
        text: t.movedToTrash,
        action: { label: t.undo, run: () => act(() => api(`/api/notes/${note.id}/restore`, 'POST', {})) },
      });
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

  const folders = tree ?? content?.folders ?? [];
  const visible: { folder: Folder; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const folder of folders) {
      if (folder.parentId !== parent) continue;
      visible.push({ folder, depth });
      if (expanded.has(folder.id)) visit(folder.id, depth + 1);
    }
  };
  visit(folderId, 0);

  const beginDrag = (id: string) => {
    setDragging(id);
    targets.current = new Map();
    const current = targets.current;
    for (const [target, row] of dropRows.current) {
      row.measureInWindow((x, y, width, height) => current.set(target, { x, y, width, height }));
    }
  };

  const targetAt = (source: string, x: number, y: number) => {
    for (const [id, row] of targets.current) {
      if (x >= row.x && x <= row.x + row.width && y >= row.y && y <= row.y + row.height && id !== source) {
        return { id };
      }
    }
    return null;
  };

  const drop = (source: string, x: number, y: number) => {
    const target = targetAt(source, x, y);
    if (!target || folders.find((folder) => folder.id === source)?.parentId === target.id) return;
    act(async () => {
      await api(`/api/folders/${source}`, 'PATCH', { parentId: target.id });
      if (target.id) setExpanded((prev) => new Set([...prev, target.id!]));
    });
  };
  const registerRow = (id: string | null, node: ComponentRef<typeof View> | null) => {
    if (node) dropRows.current.set(id, node);
    else dropRows.current.delete(id);
  };

  const items = (showRecent ? recent : content?.notes) ?? [];
  const loaded = showRecent ? recent !== null : content !== null;
  const render = ({ item: note }: { item: NoteSummary }) => (
    <Animated.View entering={motion ? FadeIn.duration(200) : undefined} style={{ flex: grid ? 1 / columns : undefined, padding: grid ? space(2) : 0 }}>
      {grid ? (
        <NoteCard note={note} onOpen={() => router.push(`/note/${note.id}`)} onEdit={() => setEditing(note)} />
      ) : (
        <NoteRow note={note} onOpen={() => router.push(`/note/${note.id}`)} onEdit={() => setEditing(note)} onDelete={() => trashNote(note)} />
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
        keyExtractor={(item) => item.id}
        scrollEnabled={dragging === null}
        columnWrapperStyle={grid && columns > 1 ? { alignItems: 'stretch' } : undefined}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.accent} />}
        contentContainerStyle={{ padding: space(grid ? 2 : 4), gap: grid ? 0 : space(1), paddingBottom: space(24) }}
        ListHeaderComponent={
          <View style={{ gap: space(3), paddingBottom: space(2), paddingHorizontal: grid ? space(2) : 0 }}>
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
            {!showRecent && visible.length > 0 && (
              <View style={{ gap: space(1) }}>
                <View ref={(node) => registerRow(null, node)} collapsable={false} style={{ backgroundColor: hover?.id === null ? colors.fillHover : undefined }}>
                  <ListRow icon={FolderIcon} title={root ? t.showFolders : lang === 'fr' ? 'Racine' : 'Root'}
                    onPress={root ? undefined : () => router.navigate('/notes')} />
                </View>
                {visible.map(({ folder, depth }) => {
                  const open = expanded.has(folder.id);
                  const children = folders.some((child) => child.parentId === folder.id);
                  return (
                    <Animated.View key={folder.id} layout={motion ? LinearTransition.duration(180) : undefined}
                      entering={motion ? FadeIn.duration(180) : undefined}
                      exiting={motion ? FadeOut.duration(120) : undefined}
                      style={{ marginLeft: Math.min(depth, 8) * space(3), opacity: dragging === folder.id ? 0.55 : 1, backgroundColor: hover?.id === folder.id ? colors.fillHover : undefined }}>
                      <FolderDrag
                        onStart={() => beginDrag(folder.id)}
                        onMove={(x, y) => {
                          const target = targetAt(folder.id, x, y);
                          setHover((prev) => prev?.id === target?.id ? prev : target);
                        }}
                        onDrop={(x, y) => drop(folder.id, x, y)}
                        onFinish={() => {
                          setDragging(null);
                          setHover(null);
                        }}
                      >
                        <View ref={(node) => registerRow(folder.id, node)} collapsable={false} style={{ flexDirection: 'row', alignItems: 'center' }}>
                          {children && <IconButton icon={open ? ChevronDown : ChevronRight}
                            label={open ? (lang === 'fr' ? 'Replier' : 'Collapse') : (lang === 'fr' ? 'Déplier' : 'Expand')}
                            onPress={() => setExpanded((prev) => {
                              const next = new Set(prev);
                              if (next.has(folder.id)) next.delete(folder.id);
                              else next.add(folder.id);
                              return next;
                            })} />}
                          <View style={{ flex: 1 }}>
                            <ListRow icon={FolderIcon} title={folder.name} onPress={() => router.push(`/notes/${folder.id}`)} />
                          </View>
                          <IconButton icon={Ellipsis} label={t.folderActions} onPress={() => folderMenu(folder, false)} />
                        </View>
                      </FolderDrag>
                    </Animated.View>
                  );
                })}
              </View>
            )}
            <ErrorText>{error || contentError || recentError || trashError || treeError}</ErrorText>
          </View>
        }
        ListEmptyComponent={
          loaded ? <Empty icon={showRecent ? Clock : NotebookPen} title={showRecent ? t.recent : t.tabNotes} text={showRecent ? t.emptyRecent : t.emptyFolder} /> : undefined
        }
        ListFooterComponent={
          root && !showRecent ? (
            <View style={{ paddingTop: space(4), paddingHorizontal: grid ? space(2) : 0 }}>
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
      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

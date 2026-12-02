import type { Folder, FolderContent, Note, NoteSummary } from '@helix-study/shared';
import { router, Stack, useFocusEffect } from 'expo-router';
import { ChevronRight, FileText, Folder as FolderIcon, FolderPlus, NotebookPen, Plus } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, View } from 'react-native';
import { errorText, useApp } from '../lib/app';
import { space } from '../lib/theme';
import { Prompt, type PromptRequest } from './Prompt';
import { Empty, ErrorText, IconButton, ListRow, Txt } from './ui';

type Item = { kind: 'folder'; folder: Folder } | { kind: 'note'; note: NoteSummary };

/** The subfolders and notes of one folder (`null`: the top level). */
export function FolderView({ folderId }: { folderId: string | null }) {
  const { api, t, colors, lang } = useApp();
  const [content, setContent] = useState<FolderContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState<PromptRequest | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setContent(await api<FolderContent>(`/api/folders/${folderId ?? 'root'}`));
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setLoading(false);
    }
  }, [api, folderId, t]);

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

  const confirmDelete = (message: string, path: string) =>
    Alert.alert(message, t.cannotUndo, [
      { text: t.cancel, style: 'cancel' },
      { text: t.delete, style: 'destructive', onPress: () => act(() => api(path, 'DELETE')) },
    ]);

  const options = (item: Item) => {
    if (item.kind === 'note') {
      return confirmDelete(t.deleteNoteConfirm(item.note.title || t.untitled), `/api/notes/${item.note.id}`);
    }
    const { id, name } = item.folder;
    Alert.alert(name, undefined, [
      {
        text: t.rename,
        onPress: () =>
          setPrompt({ title: t.rename, initial: name, onSubmit: (v) => act(() => api(`/api/folders/${id}`, 'PATCH', { name: v })) }),
      },
      { text: t.delete, style: 'destructive', onPress: () => confirmDelete(t.deleteFolderConfirm(name), `/api/folders/${id}`) },
      { text: t.cancel, style: 'cancel' },
    ]);
  };

  const items: Item[] = [
    ...(content?.folders ?? []).map((folder) => ({ kind: 'folder' as const, folder })),
    ...(content?.notes ?? []).map((note) => ({ kind: 'note' as const, note })),
  ];
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'short' });

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen
        options={{
          title: folderId ? (content?.folder?.name ?? '') : t.tabNotes,
          headerRight: () => (
            <View style={{ flexDirection: 'row' }}>
              <IconButton icon={FolderPlus} label={t.newFolder} onPress={newFolder} />
              <IconButton icon={Plus} label={t.newNote} onPress={newNote} color={colors.accent} />
            </View>
          ),
        }}
      />
      <FlatList
        data={items}
        keyExtractor={(item) => (item.kind === 'folder' ? item.folder.id : item.note.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
        contentContainerStyle={{ padding: space(4), gap: space(1), width: '100%', maxWidth: 720, alignSelf: 'center' }}
        ListHeaderComponent={<ErrorText>{error}</ErrorText>}
        ListEmptyComponent={content ? <Empty icon={NotebookPen} title={t.tabNotes} text={t.emptyFolder} /> : undefined}
        renderItem={({ item }) =>
          item.kind === 'folder' ? (
            <ListRow
              icon={FolderIcon}
              iconColor={colors.accent}
              title={item.folder.name}
              right={<ChevronRight size={18} color={colors.muted} />}
              onPress={() => router.push(`/notes/${item.folder.id}`)}
              onLongPress={() => options(item)}
            />
          ) : (
            <ListRow
              icon={FileText}
              title={item.note.title || t.untitled}
              right={<Txt variant="caption">{date(item.note.updatedAt)}</Txt>}
              onPress={() => router.push(`/note/${item.note.id}`)}
              onLongPress={() => options(item)}
            />
          )
        }
      />
      <Prompt request={prompt} onClose={() => setPrompt(null)} />
    </View>
  );
}

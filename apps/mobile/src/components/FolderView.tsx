import Feather from '@expo/vector-icons/Feather';
import type { Folder, FolderContent, Note, NoteSummary } from '@helix-study/shared';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { errorText, useApp } from '../lib/app';
import { space } from '../lib/theme';
import { Prompt, type PromptRequest } from './Prompt';
import { Body, ErrorText } from './ui';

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

  const headerButton = (icon: 'folder-plus' | 'plus', label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={12} style={{ padding: space(1) }}>
      <Feather name={icon} size={22} color={colors.text} />
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen
        options={{
          title: folderId ? (content?.folder?.name ?? '') : t.tabNotes,
          headerRight: () => (
            <View style={{ flexDirection: 'row', gap: space(4) }}>
              {headerButton('folder-plus', t.newFolder, newFolder)}
              {headerButton('plus', t.newNote, newNote)}
            </View>
          ),
        }}
      />
      <FlatList
        data={items}
        keyExtractor={(item) => (item.kind === 'folder' ? item.folder.id : item.note.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
        contentContainerStyle={{ padding: space(4), gap: space(1) }}
        ListHeaderComponent={<ErrorText>{error}</ErrorText>}
        ListEmptyComponent={content ? <Body muted>{t.emptyFolder}</Body> : undefined}
        renderItem={({ item }) => {
          const folder = item.kind === 'folder';
          const title = folder ? item.folder.name : item.note.title || t.untitled;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityHint={folder ? undefined : date(item.note.updatedAt)}
              onPress={() => router.push(folder ? `/notes/${item.folder.id}` : `/note/${item.note.id}`)}
              onLongPress={() => options(item)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space(3),
                minHeight: 52,
                paddingHorizontal: space(3),
                borderRadius: 12,
                backgroundColor: pressed ? colors.tile : colors.panel,
              })}
            >
              <Feather name={folder ? 'folder' : 'file-text'} size={20} color={folder ? colors.accent : colors.muted} />
              <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 16 }}>
                {title}
              </Text>
              {folder ? (
                <Feather name="chevron-right" size={18} color={colors.muted} />
              ) : (
                <Text style={{ color: colors.muted, fontSize: 13 }}>{date(item.note.updatedAt)}</Text>
              )}
            </Pressable>
          );
        }}
      />
      <Prompt request={prompt} onClose={() => setPrompt(null)} />
    </View>
  );
}

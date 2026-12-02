import Feather from '@expo/vector-icons/Feather';
import { blocksToMarkdown, newBlock, type Block, type Note } from '@helix-study/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlockEditor } from '../../components/BlockEditor';
import { Button, ErrorText } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { space } from '../../lib/theme';

type Draft = { title: string; blocks: Block[] };
const SAVE_DELAY_MS = 800;

/** A note, saved automatically shortly after each change (online-only for now). */
export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, t, colors } = useApp();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [error, setError] = useState('');
  const unsaved = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(() => {
    api<Note>(`/api/notes/${id}`)
      .then((note) => setDraft({ title: note.title, blocks: note.blocks.length ? note.blocks : [newBlock()] }))
      .catch((e) => setError(errorText(e, t)));
  }, [api, id, t]);
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Sends the latest draft; saves run one after another, so the last one wins. */
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const changes = unsaved.current;
    if (!changes) return;
    unsaved.current = null;
    setStatus('saving');
    queue.current = queue.current
      .then(() => api(`/api/notes/${id}`, 'PATCH', changes))
      .then(
        () => !unsaved.current && setStatus('saved'),
        () => {
          // Kept for the next try (the next edit, leaving the note or the app).
          unsaved.current ??= changes;
          setStatus('error');
        },
      );
  }, [api, id]);

  // Save when leaving the note, and when the app goes to the background (it may be killed).
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state !== 'active' && flushRef.current());
    return () => {
      sub.remove();
      flushRef.current();
    };
  }, []);

  const update = (next: Draft) => {
    setDraft(next);
    unsaved.current = next;
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  };

  const share = () =>
    draft &&
    Share.share({
      title: draft.title || t.untitled,
      message: (draft.title ? `# ${draft.title}\n\n` : '') + blocksToMarkdown(draft.blocks),
    });

  const statusText = { saved: t.saved, saving: t.saving, error: t.notSaved }[status];

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
              <Text accessibilityLiveRegion="polite" style={{ color: status === 'error' ? colors.danger : colors.muted, fontSize: 13 }}>
                {draft ? statusText : ''}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t.share} hitSlop={12} onPress={share}>
                <Feather name="share" size={20} color={colors.text} />
              </Pressable>
            </View>
          ),
        }}
      />
      {!draft ? (
        <View style={{ flex: 1, justifyContent: 'center', padding: space(5), gap: space(4) }}>
          {error ? (
            <>
              <ErrorText>{error}</ErrorText>
              <Button
                label={t.retry}
                onPress={() => {
                  setError('');
                  load();
                }}
              />
            </>
          ) : (
            <ActivityIndicator color={colors.accent} />
          )}
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(10) }}>
            <TextInput
              accessibilityLabel={t.titlePlaceholder}
              value={draft.title}
              onChangeText={(title) => update({ ...draft, title })}
              placeholder={t.titlePlaceholder}
              placeholderTextColor={colors.muted}
              maxLength={200}
              multiline
              blurOnSubmit
              style={{ color: colors.text, fontSize: 30, fontWeight: '700', paddingVertical: space(2), marginBottom: space(2) }}
            />
            <BlockEditor blocks={draft.blocks} onChange={(blocks) => update({ ...draft, blocks })} />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

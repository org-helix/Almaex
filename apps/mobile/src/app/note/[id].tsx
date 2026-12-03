import { blocksToMarkdown, newBlock, type Block, type Note } from '@helix-study/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Share as ShareIcon } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Share,
  TextInput,
  View,
} from 'react-native';
import { BlockEditor } from '../../components/BlockEditor';
import { Button, ErrorText, IconButton, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { space, type } from '../../lib/theme';

type Draft = { title: string; blocks: Block[] };
const SAVE_DELAY_MS = 800;
const CHECK_MS = 2000;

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

  // Every 2 s, while nothing is waiting to be saved: has another device changed the note?
  // shortcut: fetches the whole note each time, fine for text; a "changed since" route would
  // spare big drawings.
  const edited = useRef(0);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    const check = setInterval(() => {
      if (!draftRef.current || unsaved.current || status !== 'saved' || AppState.currentState !== 'active') return;
      const sent = Date.now();
      api<Note>(`/api/notes/${id}`)
        .then((note) => {
          const local = draftRef.current;
          // Changed here meanwhile: the local text wins, and is saved over it.
          if (!local || unsaved.current || edited.current > sent) return;
          const blocks = note.blocks.length ? note.blocks : [newBlock()];
          if (note.title === local.title && blocksToMarkdown(blocks) === blocksToMarkdown(local.blocks)) return;
          // Block ids are made anew on each save: keep ours where we can, so the field being
          // edited keeps the keyboard.
          setDraft({ title: note.title, blocks: blocks.map((b, i) => ({ ...b, id: local.blocks[i]?.id ?? b.id })) });
        })
        .catch(() => {});
    }, CHECK_MS);
    return () => clearInterval(check);
  }, [api, id, status]);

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
    edited.current = Date.now();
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              <Txt variant="caption" accessibilityLiveRegion="polite" color={status === 'error' ? colors.danger : colors.muted}>
                {draft ? statusText : ''}
              </Txt>
              <IconButton icon={ShareIcon} label={t.share} onPress={share} size={20} />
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
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: space(5), paddingBottom: space(10), width: '100%', maxWidth: 760, alignSelf: 'center' }}
          >
            <TextInput
              accessibilityLabel={t.titlePlaceholder}
              value={draft.title}
              onChangeText={(title) => update({ ...draft, title })}
              placeholder={t.titlePlaceholder}
              placeholderTextColor={colors.muted}
              maxLength={200}
              multiline
              blurOnSubmit
              style={[type.display, { color: colors.text, paddingVertical: space(2), marginBottom: space(2) }]}
            />
            <BlockEditor blocks={draft.blocks} onChange={(blocks) => update({ ...draft, blocks })} />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

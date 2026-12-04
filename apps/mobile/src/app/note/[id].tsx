import { blocksToMarkdown, newBlock, noteLinks, type Block, type Note, type NoteGraph } from '@helix-study/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FileText, ImagePlus, Link2, Share as ShareIcon } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  TextInput,
  View,
} from 'react-native';
import { BlockEditor } from '../../components/BlockEditor';
import { pickAndSendImage } from '../../components/NoteImage';
import { Button, ErrorText, IconButton, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { shareNotePdf } from '../../lib/pdf';
import { radius, space, type } from '../../lib/theme';

type Draft = { title: string; blocks: Block[] };
const SAVE_DELAY_MS = 800;
const CHECK_MS = 30_000;

/** A note, saved automatically shortly after each change (online-only for now). */
export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, fetchRaw, t, colors } = useApp();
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

  // The other notes' titles, suggested while writing a [[link]].
  const [titles, setTitles] = useState<string[]>([]);
  useEffect(() => {
    api<NoteGraph>('/api/notes/graph')
      .then((g) => setTitles(g.notes.filter((n) => n.id !== id && n.title).map((n) => n.title)))
      .catch(() => {});
  }, [api, id]);

  // Every 30 s, and on coming back to the app, while nothing is waiting to be saved: has
  // another device changed the note? Not more often: on the shared server each check counts.
  // shortcut: fetches the whole note each time, fine for text; a "changed since" route would
  // spare big drawings.
  const edited = useRef(0);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    const check = () => {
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
    };
    const timer = setInterval(check, CHECK_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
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

  const openLink = (title: string) =>
    api<{ id: string }>(`/api/notes/by-title?title=${encodeURIComponent(title)}`)
      .then((note) => router.push(`/note/${note.id}`))
      .catch(() => setError(t.noNoteTitled(title)));

  const [busy, setBusy] = useState(false);
  const addImage = async () => {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const image = await pickAndSendImage(fetchRaw, id, t.imageTooBig);
      // Read again: the draft may have changed while the photo was sent.
      const now = draftRef.current;
      if (image && now) update({ ...now, blocks: [...now.blocks, newBlock('image', image), newBlock()] });
      setError('');
    } catch (e) {
      setError(e instanceof Error && e.message === t.imageTooBig ? t.imageTooBig : errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const exportPdf = async () => {
    if (!draft || busy) return;
    setBusy(true);
    try {
      await shareNotePdf(draft.title || t.untitled, draft.blocks, fetchRaw);
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const links = draft ? noteLinks(draft.blocks) : [];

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
              <IconButton icon={ImagePlus} label={t.insertImage} onPress={addImage} size={20} />
              <IconButton icon={FileText} label={t.exportPdf} onPress={exportPdf} size={20} />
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
            {error ? <ErrorText>{error}</ErrorText> : null}
            <BlockEditor blocks={draft.blocks} titles={titles} onChange={(blocks) => update({ ...draft, blocks })} />
            {links.length > 0 && (
              <View style={{ gap: space(2), marginTop: space(4) }}>
                <Txt variant="caption" color={colors.muted}>
                  {t.linkedNotes}
                </Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
                  {links.map((title) => (
                    <Pressable
                      key={title}
                      accessibilityRole="link"
                      onPress={() => openLink(title)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: space(1),
                        paddingHorizontal: space(3),
                        paddingVertical: space(1.5),
                        borderRadius: radius.full,
                        backgroundColor: pressed ? colors.fillHover : colors.fill,
                      })}
                    >
                      <Link2 size={14} color={colors.link} />
                      <Txt variant="label" color={colors.link}>
                        {title}
                      </Txt>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

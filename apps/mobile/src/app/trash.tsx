import type { TrashedNote } from '@helix-study/shared';
import { useFocusEffect } from 'expo-router';
import { RotateCcw, Trash, Trash2 } from 'lucide-react-native';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { Button, Empty, ErrorText, ListRow, Txt } from '../components/ui';
import { errorText, useApp } from '../lib/app';
import { radius, space } from '../lib/theme';

/** Deleted notes, kept 30 days: swipe one to restore it or delete it for good. */
export default function TrashScreen() {
  const { api, t, colors } = useApp();
  const [notes, setNotes] = useState<TrashedNote[] | null>(null);
  // When the list was read: "deleted N days ago" counts from it.
  const [now, setNow] = useState(0);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setNotes(await api<TrashedNote[]>('/api/trash'));
      setNow(Date.now());
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const act = (work: () => Promise<unknown>) =>
    work()
      .catch((e) => setError(errorText(e, t)))
      .then(load);

  const forever = (note: TrashedNote) =>
    Alert.alert(t.deleteForeverConfirm(note.title || t.untitled), t.cannotUndo, [
      { text: t.cancel, style: 'cancel' },
      { text: t.delete, style: 'destructive', onPress: () => act(() => api(`/api/trash/${note.id}`, 'DELETE')) },
    ]);

  return (
    <FlatList
      style={{ backgroundColor: colors.canvas }}
      data={notes ?? []}
      keyExtractor={(n) => n.id}
      contentContainerStyle={{ padding: space(4), gap: space(1), width: '100%', maxWidth: 720, alignSelf: 'center' }}
      ListHeaderComponent={
        <View style={{ gap: space(3), paddingBottom: space(3) }}>
          <Txt variant="bodyS" color={colors.muted}>
            {t.trashHint}
          </Txt>
          <ErrorText>{error}</ErrorText>
        </View>
      }
      ListEmptyComponent={notes ? <Empty icon={Trash} title={t.trash} text={t.trashEmpty} /> : undefined}
      ListFooterComponent={
        notes?.length ? (
          <View style={{ paddingTop: space(6) }}>
            <Button
              label={t.emptyTrash}
              icon={Trash2}
              kind="danger"
              onPress={() =>
                Alert.alert(t.emptyTrashConfirm, t.cannotUndo, [
                  { text: t.cancel, style: 'cancel' },
                  { text: t.delete, style: 'destructive', onPress: () => act(() => api('/api/trash', 'DELETE')) },
                ])
              }
            />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => (
        <Animated.View exiting={FadeOut.duration(150)} layout={LinearTransition.duration(200)}>
          <TrashRow note={item} now={now} onRestore={() => act(() => api(`/api/notes/${item.id}/restore`, 'POST', {}))} onDelete={() => forever(item)} />
        </Animated.View>
      )}
    />
  );
}

function TrashRow({ note, now, onRestore, onDelete }: { note: TrashedNote; now: number; onRestore: () => void; onDelete: () => void }) {
  const { t, colors } = useApp();
  const swipe = useRef<ComponentRef<typeof Swipeable>>(null);
  const days = Math.floor((now - Date.parse(note.deletedAt)) / 864e5);
  const action = (label: string, Icon: typeof Trash, bg: string, fg: string, run: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        swipe.current?.close();
        run();
      }}
      style={{ width: 96, marginLeft: space(1), borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', gap: space(1) }}
    >
      <Icon size={20} color={fg} />
      <Txt variant="labelS" color={fg} style={{ textAlign: 'center' }}>
        {label}
      </Txt>
    </Pressable>
  );
  return (
    <Swipeable
      ref={swipe}
      friction={1.6}
      overshootRight={false}
      childrenContainerStyle={{ backgroundColor: colors.canvas, borderRadius: radius.md }}
      renderRightActions={() => (
        <View style={{ flexDirection: 'row' }}>
          {action(t.restore, RotateCcw, colors.fillHover, colors.text, onRestore)}
          {action(t.deleteForever, Trash2, colors.accent, colors.onAccent, onDelete)}
        </View>
      )}
    >
      <ListRow icon={Trash} title={note.title || t.untitled} subtitle={note.preview || t.deletedAgo(days)} onPress={onRestore} />
    </Swipeable>
  );
}

/** How notes and folders show in the Notes tab: swipeable rows, or cards in a grid. */
import type { Folder, NoteSummary } from '@helix-study/shared';
import { ChevronRight, FileText, Folder as FolderIcon, Pencil, Pin, Trash } from 'lucide-react-native';
import { useRef, type ComponentRef } from 'react';
import { Pressable, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useApp } from '../../lib/app';
import { radius, space } from '../../lib/theme';
import { ListRow, Txt } from '../ui';

export const shortDate = (iso: string, lang: string) => new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'short' });

/** A note in the list. Swiping it left shows Edit and Delete. */
export function NoteRow({
  note,
  onOpen,
  onEdit,
  onDelete,
}: {
  note: NoteSummary;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, colors, lang } = useApp();
  const swipe = useRef<ComponentRef<typeof Swipeable>>(null);
  const action = (label: string, Icon: typeof Pencil, bg: string, fg: string, run: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        swipe.current?.close();
        run();
      }}
      style={{ width: 84, marginLeft: space(1), borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', gap: space(1) }}
    >
      <Icon size={20} color={fg} />
      <Txt variant="labelS" color={fg}>
        {label}
      </Txt>
    </Pressable>
  );
  const subtitle = [note.folderName, note.preview].filter(Boolean).join(' · ');
  return (
    <Swipeable
      ref={swipe}
      friction={1.6}
      rightThreshold={48}
      overshootRight={false}
      // The row is a translucent fill: an opaque base keeps the actions hidden until swiped.
      childrenContainerStyle={{ backgroundColor: colors.canvas, borderRadius: radius.md }}
      renderRightActions={() => (
        <View style={{ flexDirection: 'row' }}>
          {action(t.edit, Pencil, colors.fillHover, colors.text, onEdit)}
          {action(t.delete, Trash, colors.accent, colors.onAccent, onDelete)}
        </View>
      )}
    >
      <ListRow
        icon={note.pinned ? Pin : FileText}
        iconColor={note.pinned ? colors.accent : undefined}
        title={note.title || t.untitled}
        subtitle={subtitle || undefined}
        right={<Txt variant="caption">{shortDate(note.updatedAt, lang)}</Txt>}
        onPress={onOpen}
        onLongPress={onEdit}
      />
    </Swipeable>
  );
}

/** A note as a card of the grid: title, the start of its text, its date. */
export function NoteCard({ note, onOpen, onEdit }: { note: NoteSummary; onOpen: () => void; onEdit: () => void }) {
  const { t, colors, lang } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={note.preview}
      onPress={onOpen}
      onLongPress={onEdit}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 168,
        padding: space(4),
        gap: space(2),
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.fillHover : colors.panel,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space(2) }}>
        <Txt variant="label" numberOfLines={2} style={{ flex: 1 }}>
          {note.title || t.untitled}
        </Txt>
        {note.pinned && <Pin size={14} color={colors.accent} />}
      </View>
      <Txt variant="bodyS" color={colors.muted} numberOfLines={4} style={{ flex: 1 }}>
        {note.preview}
      </Txt>
      <Txt variant="caption">{[note.folderName, shortDate(note.updatedAt, lang)].filter(Boolean).join(' · ')}</Txt>
    </Pressable>
  );
}

/** A folder: a row in the list, a tile in the grid. Long press to rename or delete. */
export function FolderItem({ folder, grid, onOpen, onEdit }: { folder: Folder; grid: boolean; onOpen: () => void; onEdit: () => void }) {
  const { colors } = useApp();
  if (!grid) {
    return (
      <ListRow
        icon={FolderIcon}
        iconColor={colors.accent}
        title={folder.name}
        right={<ChevronRight size={18} color={colors.muted} />}
        onPress={onOpen}
        onLongPress={onEdit}
      />
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      onLongPress={onEdit}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 64,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space(3),
        paddingHorizontal: space(4),
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.fillHover : colors.fill,
      })}
    >
      <FolderIcon size={22} color={colors.accent} />
      <Txt variant="label" numberOfLines={2} style={{ flex: 1 }}>
        {folder.name}
      </Txt>
    </Pressable>
  );
}

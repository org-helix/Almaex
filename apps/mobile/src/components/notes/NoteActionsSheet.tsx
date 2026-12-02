import type { Folder, NoteSummary } from '@helix-study/shared';
import { Check, Folder as FolderIcon, Inbox, Pin, PinOff, Trash } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { errorText, useApp } from '../../lib/app';
import { radius, space } from '../../lib/theme';
import { Button, ErrorText, Eyebrow, Field, Sheet, Txt } from '../ui';

/** Folders in tree order, each with its depth, for an indented list. */
function tree(folders: Folder[]): { folder: Folder; depth: number }[] {
  const out: { folder: Folder; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const f of folders.filter((x) => x.parentId === parentId)) {
      out.push({ folder: f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** Rename, pin, move or delete a note (from a swipe or a long press). */
export function NoteActionsSheet({
  note,
  onClose,
  onChanged,
  onDelete,
}: {
  note: NoteSummary | null;
  onClose: () => void;
  onChanged: () => void;
  onDelete: (note: NoteSummary) => void;
}) {
  const { t } = useApp();
  return (
    <Sheet visible={!!note} title={t.noteActions} onClose={onClose}>
      {note && <Form key={note.id} note={note} onChanged={onChanged} onDelete={onDelete} />}
    </Sheet>
  );
}

function Form({ note, onChanged, onDelete }: { note: NoteSummary; onChanged: () => void; onDelete: (note: NoteSummary) => void }) {
  const { api, t, colors } = useApp();
  const [title, setTitle] = useState(note.title);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<Folder[]>('/api/folders')
      .then(setFolders)
      .catch((e) => setError(errorText(e, t)));
  }, [api, t]);

  const patch = async (changes: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/notes/${note.id}`, 'PATCH', changes);
      onChanged();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  const place = (id: string | null, label: string, depth: number, Icon: typeof FolderIcon) => {
    const here = note.folderId === id;
    return (
      <Pressable
        key={id ?? 'root'}
        accessibilityRole="radio"
        accessibilityState={{ selected: here }}
        disabled={busy || here}
        onPress={() => patch({ folderId: id })}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(3),
          minHeight: 44,
          paddingLeft: space(3 + depth * 5),
          paddingRight: space(3),
          borderRadius: radius.md,
          backgroundColor: here ? colors.selected : pressed ? colors.fill : 'transparent',
        })}
      >
        <Icon size={18} color={here ? colors.text : colors.accent} />
        <Txt variant="label" style={{ flex: 1 }} numberOfLines={1}>
          {label}
        </Txt>
        {here && <Check size={16} color={colors.text} />}
      </Pressable>
    );
  };

  return (
    <View style={{ gap: space(4) }}>
      <Field label={t.noteTitle} value={title} onChangeText={setTitle} maxLength={200} placeholder={t.untitled} />
      {title !== note.title && <Button label={t.save} busy={busy} onPress={() => patch({ title })} />}
      <Button
        label={note.pinned ? t.unpin : t.pin}
        icon={note.pinned ? PinOff : Pin}
        kind="secondary"
        disabled={busy}
        onPress={() => patch({ pinned: !note.pinned })}
      />
      <View style={{ gap: space(1) }}>
        <Eyebrow>{t.moveTo}</Eyebrow>
        {place(null, t.topLevel, 0, Inbox)}
        {tree(folders).map(({ folder, depth }) => place(folder.id, folder.name, depth, FolderIcon))}
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label={t.delete} icon={Trash} kind="danger" disabled={busy} onPress={() => onDelete(note)} />
    </View>
  );
}

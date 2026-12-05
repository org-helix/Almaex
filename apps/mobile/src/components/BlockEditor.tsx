/**
 * Notion-like editor: one text field per block. Every rule (Markdown shortcuts, Enter,
 * Backspace, the `/` menu, paste) is a pure function from @helix-study/shared; this file
 * only draws the blocks and moves the focus.
 */
import {
  backspaceAtStart,
  blockNumbers,
  completeLink,
  editText,
  indentBlock,
  inlineSpans,
  linkQuery,
  newBlock,
  parseDrawing,
  removeBlock,
  setType,
  slashMatches,
  slashQuery,
  suggestTitles,
  toggleChecked,
  type Block,
  type BlockType,
  type Drawing,
  type Edit,
  type InlineStyle,
} from '@helix-study/shared';
import { ListIndentDecrease, ListIndentIncrease } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Platform, Pressable, Text, TextInput, View, type TextStyle } from 'react-native';
import { useApp } from '../lib/app';
import { fonts, radius, space, type } from '../lib/theme';
import { DrawingCanvas, DrawingPreview } from './Drawing';
import { AnimatedCheck } from './motion';
import { NoteImage } from './NoteImage';
import { IconButton, Txt } from './ui';

// A text field's children are styled on Android and iOS; the web's <textarea> only takes a value.
const plainValue = Platform.OS === 'web';

const sizes: Partial<Record<BlockType, TextStyle>> = {
  h1: { fontFamily: fonts.display, fontSize: 26, lineHeight: 32, letterSpacing: -0.5 },
  h2: { fontFamily: fonts.display, fontSize: 21, lineHeight: 27, letterSpacing: -0.3 },
  h3: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 26 },
  code: type.mono,
};

/** `titles`: the other notes, suggested while a [[link]] is being written. */
export function BlockEditor({ blocks, onChange, titles = [] }: { blocks: Block[]; onChange: (blocks: Block[]) => void; titles?: string[] }) {
  const { colors, t } = useApp();
  const inputs = useRef(new Map<string, ComponentRef<typeof TextInput>>());
  const selection = useRef({ start: 0, end: 0 });
  const pending = useRef<{ id: string; cursor?: number } | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  // The caret as state too: the [[ suggestions follow it.
  const [caret, setCaret] = useState(0);
  /** The drawing block open in the canvas. */
  const [drawingAt, setDrawingAt] = useState<number | null>(null);

  const apply = (edit: Edit, from: number) => {
    if (edit.blocks === blocks) return;
    if (edit.focus !== from || edit.cursor !== undefined) {
      pending.current = { id: edit.blocks[edit.focus]!.id, cursor: edit.cursor };
    }
    onChange(edit.blocks);
  };

  // After an edit that moves the focus (Enter, merge, new type), focus the right field.
  useEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    const input = inputs.current.get(target.id);
    if (!input) return;
    input.focus();
    if (target.cursor !== undefined) {
      const cursor = target.cursor;
      selection.current = { start: cursor, end: cursor };
      // No setSelection on the web: there the caret stays where the browser puts it.
      requestAnimationFrame(() => input.setSelection?.(cursor, cursor));
    }
  }, [blocks]);

  const spanStyle: Record<InlineStyle, TextStyle> = {
    bold: { fontFamily: fonts.semibold },
    italic: { fontStyle: 'italic' },
    code: { fontFamily: fonts.mono, backgroundColor: colors.tile },
    strike: { textDecorationLine: 'line-through' },
    link: { color: colors.accent, textDecorationLine: 'underline' },
    mark: { color: colors.muted },
  };

  const appendBlock = () => {
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'paragraph' && !last.text) return inputs.current.get(last.id)?.focus();
    const block = newBlock();
    pending.current = { id: block.id };
    onChange([...blocks, block]);
  };

  const numbers = blockNumbers(blocks);

  return (
    <View>
      {blocks.map((block, i) => {
        const number = numbers[i];

        if (block.type === 'divider') {
          return (
            <Pressable
              key={block.id}
              accessibilityLabel={t.blockNames.divider}
              accessibilityHint={t.delete}
              onLongPress={() => onChange(removeBlock(blocks, i))}
              style={{ paddingVertical: space(3) }}
            >
              <View style={{ height: 1, backgroundColor: colors.muted, opacity: 0.4 }} />
            </Pressable>
          );
        }

        if (block.type === 'image') {
          return (
            <NoteImage
              key={block.id}
              id={block.text}
              layout={block.imageLayout}
              onLayoutChange={(imageLayout) => onChange(blocks.map((item) => item.id === block.id ? { ...item, imageLayout } : item))}
              onLongPress={() =>
                Alert.alert(t.deleteImageConfirm, undefined, [
                  { text: t.cancel, style: 'cancel' },
                  { text: t.delete, style: 'destructive', onPress: () => onChange(removeBlock(blocks, i)) },
                ])
              }
            />
          );
        }

        if (block.type === 'drawing') {
          return (
            <DrawingPreview
              key={block.id}
              drawing={parseDrawing(block.text)}
              onPress={() => setDrawingAt(i)}
              onLongPress={() =>
                Alert.alert(t.deleteDrawingConfirm, undefined, [
                  { text: t.cancel, style: 'cancel' },
                  { text: t.delete, style: 'destructive', onPress: () => onChange(removeBlock(blocks, i)) },
                ])
              }
            />
          );
        }

        const code = block.type === 'code';
        const query = focused === i && !code ? slashQuery(block.text) : null;
        const matches = query === null ? [] : slashMatches(query);
        const link = focused === i && block.type !== 'code' ? linkQuery(block.text, caret) : null;
        const found = link ? suggestTitles(titles, link.typed) : [];
        const done = block.type === 'todo' && block.checked;
        const list = block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo';
        const pickLink = (title: string) => {
          if (!link) return;
          const completed = completeLink(block.text, link.from, caret, title);
          pending.current = { id: block.id, cursor: completed.cursor };
          setCaret(completed.cursor);
          onChange(editText(blocks, i, completed.text).blocks);
        };

        return (
          <View key={block.id}>
            <View
              style={[
                { flexDirection: 'row', alignItems: 'flex-start', gap: space(2), paddingVertical: space(0.5) },
                block.type === 'quote' && { borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: space(3) },
                code && {
                  flexDirection: 'column', alignItems: 'stretch', backgroundColor: colors.tile,
                  borderRadius: radius.md, borderWidth: 1, borderColor: colors.hairline,
                  marginVertical: space(2), padding: space(3),
                },
                (block.type === 'h1' || block.type === 'h2') && { marginTop: space(3) },
                list && { marginLeft: (block.depth ?? 0) * space(4) },
              ]}
            >
              {code && <Txt variant="eyebrow">{t.blockNames.code}</Txt>}
              {block.type === 'bullet' && <Txt color={colors.accent}>•</Txt>}
              {block.type === 'numbered' && (
                <Txt color={colors.accent} style={{ minWidth: 18 }}>
                  {number}.
                </Txt>
              )}
              {block.type === 'todo' && (
                <View style={{ marginTop: -2 }}>
                  <AnimatedCheck shape="square" size={20} checked={!!block.checked} label={block.text} onToggle={() => onChange(toggleChecked(blocks, i))} />
                </View>
              )}
              <TextInput
                ref={(input) => {
                  if (input) inputs.current.set(block.id, input);
                  else inputs.current.delete(block.id);
                }}
                multiline
                scrollEnabled={false}
                autoCapitalize={block.type === 'code' ? 'none' : 'sentences'}
                autoCorrect={block.type !== 'code'}
                placeholder={code ? t.writeCode : focused === i || blocks.length === 1 ? t.writeHere : undefined}
                accessibilityLabel={code ? t.blockNames.code : undefined}
                placeholderTextColor={colors.muted}
                onFocus={() => setFocused(i)}
                // Late, so a tap on the / or [[ menu (which blurs first on the web) still lands.
                onBlur={() => setTimeout(() => setFocused((f) => (f === i ? null : f)), 200)}
                onSelectionChange={(e) => {
                  selection.current = e.nativeEvent.selection;
                  setCaret(e.nativeEvent.selection.end);
                }}
                onChangeText={(text) => apply(editText(blocks, i, text), i)}
                value={plainValue || code ? block.text : undefined}
                onKeyPress={(e) => {
                  const { start, end } = selection.current;
                  const key = e.nativeEvent as typeof e.nativeEvent & { shiftKey?: boolean; preventDefault?: () => void };
                  if (key.key === 'Tab') {
                    if (!key.shiftKey && link && found.length > 0) {
                      key.preventDefault?.();
                      pickLink(found[0]!);
                    } else if (list) {
                      key.preventDefault?.();
                      apply(indentBlock(blocks, i, key.shiftKey ? -1 : 1), i);
                    }
                    return;
                  }
                  if (key.key === 'Backspace' && start === 0 && end === 0) apply(backspaceAtStart(blocks, i), i);
                }}
                style={[
                  type.body,
                  { flex: 1, padding: 0, color: done ? colors.muted : colors.body },
                  sizes[block.type],
                  code && { flex: undefined, minHeight: 56, textAlignVertical: 'top' },
                  block.type.startsWith('h') && { color: colors.text },
                  done && { textDecorationLine: 'line-through' },
                  block.type === 'quote' && { fontStyle: 'italic' },
                ]}
              >
                {plainValue || code ? null : (
                  // Styled children instead of `value`: formatting shows while typing.
                  <Text>
                    {inlineSpans(block.text).map((span, k) => (
                      <Text key={k} style={span.style && spanStyle[span.style]}>
                        {span.text}
                      </Text>
                    ))}
                  </Text>
                )}
              </TextInput>
            </View>

            {list && focused === i && (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <IconButton icon={ListIndentDecrease} label={t.outdentListItem} onPress={() => apply(indentBlock(blocks, i, -1), i)} />
                <IconButton icon={ListIndentIncrease} label={t.indentListItem} onPress={() => apply(indentBlock(blocks, i, 1), i)} />
              </View>
            )}

            {matches.length > 0 && (
              <View style={{ backgroundColor: colors.panel, borderRadius: radius.md, marginVertical: space(1), overflow: 'hidden' }}>
                {matches.map((kind) => (
                  <Pressable
                    key={kind}
                    accessibilityRole="menuitem"
                    onPress={() => {
                      apply(setType(blocks, i, kind), i);
                      if (kind === 'drawing') setDrawingAt(i);
                    }}
                    style={({ pressed }) => ({
                      paddingHorizontal: space(3),
                      minHeight: 44,
                      justifyContent: 'center',
                      backgroundColor: pressed ? colors.fill : 'transparent',
                    })}
                  >
                    <Txt variant="label">{t.blockNames[kind]}</Txt>
                  </Pressable>
                ))}
              </View>
            )}

            {found.length > 0 && link && (
              <View style={{ backgroundColor: colors.panel, borderRadius: radius.md, marginVertical: space(1), overflow: 'hidden' }}>
                {found.map((title) => (
                  <Pressable
                    key={title}
                    accessibilityRole="menuitem"
                    onPress={() => pickLink(title)}
                    style={({ pressed }) => ({ paddingHorizontal: space(3), minHeight: 44, justifyContent: 'center', backgroundColor: pressed ? colors.fill : 'transparent' })}
                  >
                    <Txt variant="label" numberOfLines={1}>
                      {title}
                    </Txt>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        );
      })}
      {/* Tapping below the last block writes a new one, as in Notion. */}
      <Pressable accessible={false} onPress={appendBlock} style={{ minHeight: 160 }} />
      <DrawingCanvas
        drawing={drawingAt === null ? null : parseDrawing(blocks[drawingAt]?.text ?? '')}
        onCancel={() => setDrawingAt(null)}
        onDone={(drawing: Drawing) => {
          const next = blocks.slice();
          const block = next[drawingAt!];
          if (block) next[drawingAt!] = { ...block, text: JSON.stringify(drawing) };
          setDrawingAt(null);
          onChange(next);
        }}
      />
    </View>
  );
}

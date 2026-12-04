/**
 * Drawing blocks: a preview in the note, and a full-screen canvas to draw with a finger or a
 * stylus. Points are kept in thousandths of the width (see `Stroke` in @helix-study/shared),
 * so a drawing made on a tablet shows the same on a phone.
 */
import { inkColors, type Drawing, type InkColor, type Stroke } from '@helix-study/shared';
import { Check, Eraser, Undo2, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Modal, Pressable, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';
import { IconButton, Txt } from './ui';

const SCALE = 1000;
const WIDTHS = { thin: 4, thick: 10 };

/** An SVG path through the points, smoothed with quadratic curves between midpoints. */
export function pathOf(points: number[], k: number): string {
  if (points.length < 2) return '';
  const p = (i: number) => (points[i]! * k).toFixed(1);
  if (points.length <= 4) return `M${p(0)} ${p(1)} L${p(points.length - 2)} ${p(points.length - 1)}`;
  let d = `M${p(0)} ${p(1)}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const mx = (((points[i]! + points[i + 2]!) / 2) * k).toFixed(1);
    const my = (((points[i + 1]! + points[i + 3]!) / 2) * k).toFixed(1);
    d += ` Q${p(i)} ${p(i + 1)} ${mx} ${my}`;
  }
  return d + ` L${p(points.length - 2)} ${p(points.length - 1)}`;
}

function Strokes({ strokes, width }: { strokes: Stroke[]; width: number }) {
  const { colors } = useApp();
  const k = width / SCALE;
  return strokes.map((s, i) => (
    <Path
      key={i}
      d={s.points.length === 2 ? `M${s.points[0]! * k} ${s.points[1]! * k} l0.1 0` : pathOf(s.points, k)}
      stroke={colors.ink[s.color] ?? colors.text}
      strokeWidth={s.width * k}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  ));
}

/** The drawing as it shows in a note. */
export function DrawingPreview({ drawing, onPress, onLongPress }: { drawing: Drawing; onPress: () => void; onLongPress: () => void }) {
  const { colors, t } = useApp();
  const [width, setWidth] = useState(0);
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={t.drawing}
      accessibilityHint={t.draw}
      onPress={onPress}
      onLongPress={onLongPress}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ marginVertical: space(2), borderRadius: radius.md, backgroundColor: colors.fill, overflow: 'hidden' }}
    >
      <View style={{ height: width * drawing.aspect, alignItems: 'center', justifyContent: 'center' }}>
        {width > 0 && drawing.strokes.length > 0 ? (
          <Svg width={width} height={width * drawing.aspect}>
            <Strokes strokes={drawing.strokes} width={width} />
          </Svg>
        ) : (
          <Txt variant="label" color={colors.muted}>
            {t.tapToDraw}
          </Txt>
        )}
      </View>
    </Pressable>
  );
}

/** Full-screen canvas. Cancel leaves the drawing as it was. */
export function DrawingCanvas({
  drawing,
  onDone,
  onCancel,
}: {
  drawing: Drawing | null;
  onDone: (drawing: Drawing) => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={!!drawing} animationType="slide" onRequestClose={onCancel} supportedOrientations={['portrait', 'landscape']}>
      {drawing && <Canvas initial={drawing} onDone={onDone} onCancel={onCancel} />}
    </Modal>
  );
}

function Canvas({ initial, onDone, onCancel }: { initial: Drawing; onDone: (d: Drawing) => void; onCancel: () => void }) {
  const { colors, t } = useApp();
  const [strokes, setStrokes] = useState<Stroke[]>(initial.strokes);
  const [color, setColor] = useState<InkColor>('text');
  const [thick, setThick] = useState(false);
  const [area, setArea] = useState({ width: 0, height: 0 });
  // The stroke being drawn: state to render it, and a ref for the touch handlers.
  const [live, setLive] = useState<Stroke | null>(null);
  const liveRef = useRef<Stroke | null>(null);

  // The canvas keeps the drawing's proportions, as large as the screen allows.
  const width = Math.min(area.width, area.height / initial.aspect);
  const k = SCALE / Math.max(width, 1);
  const show = (stroke: Stroke | null) => {
    liveRef.current = stroke;
    setLive(stroke && { ...stroke, points: stroke.points.slice() });
  };

  // The View's own touch responder: plain event handlers, bound to this render's tool.
  const touch = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    // Scrolling or a system gesture must not steal a stroke midway.
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      const { locationX: x, locationY: y } = e.nativeEvent;
      show({ color, width: thick ? WIDTHS.thick : WIDTHS.thin, points: [Math.round(x * k), Math.round(y * k)] });
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const stroke = liveRef.current;
      if (!stroke) return;
      const x = Math.round(e.nativeEvent.locationX * k);
      const y = Math.round(e.nativeEvent.locationY * k);
      const n = stroke.points.length;
      // Points closer than ~2 px add size, not detail.
      if (Math.hypot(x - stroke.points[n - 2]!, y - stroke.points[n - 1]!) < 2 * k) return;
      stroke.points.push(x, y);
      show(stroke);
    },
    onResponderRelease: () => {
      const stroke = liveRef.current;
      show(null);
      if (stroke) setStrokes((s) => [...s, stroke]);
    },
    onResponderTerminate: () => show(null),
  };

  const shown = live ? [...strokes, live] : strokes;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space(2), gap: space(1) }}>
        <IconButton icon={X} label={t.cancel} onPress={onCancel} />
        <Txt variant="titleS" style={{ flex: 1 }}>
          {t.drawing}
        </Txt>
        <IconButton icon={Undo2} label={t.undoStroke} onPress={() => setStrokes((s) => s.slice(0, -1))} />
        <IconButton icon={Eraser} label={t.clearDrawing} onPress={() => setStrokes([])} />
        <IconButton icon={Check} label={t.save} color={colors.accent} onPress={() => onDone({ aspect: initial.aspect, strokes })} />
      </View>

      <View style={{ flex: 1, padding: space(3) }} onLayout={(e) => setArea(e.nativeEvent.layout)}>
        {width > 0 && (
          <View
            {...touch}
            style={{ width, height: width * initial.aspect, alignSelf: 'center', borderRadius: radius.md, backgroundColor: colors.fill }}
          >
            <Svg width={width} height={width * initial.aspect} pointerEvents="none">
              <Strokes strokes={shown} width={width} />
            </Svg>
          </View>
        )}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space(3), padding: space(3) }}>
        {inkColors.map((c) => (
          <Pressable
            key={c}
            accessibilityRole="radio"
            accessibilityLabel={t.inkNames[c]}
            accessibilityState={{ selected: c === color }}
            onPress={() => setColor(c)}
            hitSlop={6}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.ink[c],
              borderWidth: 3,
              borderColor: c === color ? colors.ring : 'transparent',
            }}
          />
        ))}
        <View style={{ width: 1, height: 28, backgroundColor: colors.hairline }} />
        {(['thin', 'thick'] as const).map((w) => (
          <Pressable
            key={w}
            accessibilityRole="radio"
            accessibilityLabel={t[w]}
            accessibilityState={{ selected: thick === (w === 'thick') }}
            onPress={() => setThick(w === 'thick')}
            style={{
              width: 44,
              height: 36,
              borderRadius: radius.sm,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: thick === (w === 'thick') ? colors.selected : colors.fill,
            }}
          >
            <View style={{ width: 22, height: w === 'thick' ? 7 : 3, borderRadius: 4, backgroundColor: colors.text }} />
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

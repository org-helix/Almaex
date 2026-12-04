/**
 * The notes as a graph, like on the computer: a dot per note, a line per [[link]], laid out by
 * the shared spring layout. Drag to move around, pinch to zoom, tap a note to open it.
 */
import { layoutGraph, type NoteGraph } from '@helix-study/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Circle, Line, Text as SvgText } from 'react-native-svg';
import { SectionHero } from '../../components/brand';
import { ErrorText, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { fonts, radius, space } from '../../lib/theme';

export default function Graph() {
  const { api, t, colors } = useApp();
  const [graph, setGraph] = useState<NoteGraph | null>(null);
  const [error, setError] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });

  const load = useCallback(async () => {
    try {
      setGraph(await api<NoteGraph>('/api/notes/graph'));
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  // Each note on the canvas, fitted to it, with its number of links (bigger dots for hubs).
  const drawn = useMemo(() => {
    if (!graph || size.w === 0) return null;
    const at = layoutGraph(graph);
    const ps = Object.values(at);
    const [x0, x1] = [Math.min(...ps.map((p) => p.x)), Math.max(...ps.map((p) => p.x))];
    const [y0, y1] = [Math.min(...ps.map((p) => p.y)), Math.max(...ps.map((p) => p.y))];
    const fit = Math.min((size.w - 120) / Math.max(1, x1 - x0), (size.h - 80) / Math.max(1, y1 - y0), 1.5);
    const place = (id: string) => ({
      x: size.w / 2 + (at[id]!.x - (x0 + x1) / 2) * fit,
      y: size.h / 2 + (at[id]!.y - (y0 + y1) / 2) * fit,
    });
    const degree = (id: string) => graph.links.filter((l) => l.sourceId === id || l.targetId === id).length;
    return {
      notes: graph.notes.map((n) => ({ ...n, ...place(n.id), r: 4 + 2 * Math.sqrt(degree(n.id)) })),
      links: graph.links.filter((l) => at[l.sourceId] && at[l.targetId]).map((l) => [place(l.sourceId), place(l.targetId)] as const),
    };
  }, [graph, size]);

  // Moved and zoomed on the UI thread; a tap is read back in canvas coordinates.
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const zoom = useSharedValue(1);
  const start = useSharedValue({ x: 0, y: 0, zoom: 1 });
  const pan = Gesture.Pan()
    .onStart(() => {
      start.value = { x: tx.value, y: ty.value, zoom: zoom.value };
    })
    .onUpdate((e) => {
      tx.value = start.value.x + e.translationX;
      ty.value = start.value.y + e.translationY;
    });
  const pinch = Gesture.Pinch()
    .onStart(() => {
      start.value = { x: tx.value, y: ty.value, zoom: zoom.value };
    })
    .onUpdate((e) => {
      zoom.value = Math.min(4, Math.max(0.3, start.value.zoom * e.scale));
    });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      if (!drawn) return;
      // The canvas scales around its centre, then moves.
      const s = zoom.get();
      const x = size.w / 2 + (e.x - tx.get() - size.w / 2) / s;
      const y = size.h / 2 + (e.y - ty.get() - size.h / 2) / s;
      const near = drawn.notes
        .map((n) => ({ n, d: Math.hypot(n.x - x, n.y - y) }))
        .filter(({ n, d }) => d * s <= n.r * s + 18)
        .sort((a, b) => a.d - b.d)[0];
      if (near) router.push(`/note/${near.n.id}`);
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: zoom.value }] }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas, padding: space(4), gap: space(2) }}>
      <SectionHero eyebrow={t.heroGraph[0]} lead={t.heroGraph[1]} accent={t.heroGraph[2]} />
      <ErrorText>{error}</ErrorText>
      {graph && (
        <Txt variant="caption" color={colors.muted}>
          {t.graphCount(graph.notes.length, graph.links.length)} · {graph.links.length ? t.graphHint : t.graphEmpty}
        </Txt>
      )}
      <GestureDetector gesture={Gesture.Race(Gesture.Simultaneous(pan, pinch), tap)}>
        <View
          collapsable={false}
          onLayout={(e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
          style={{ flex: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.hairline }}
        >
          {drawn && (
            <Animated.View style={[{ width: size.w, height: size.h }, moved]}>
              <Svg width={size.w} height={size.h}>
                {drawn.links.map(([a, b], i) => (
                  <Line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={colors.muted} strokeOpacity={0.35} strokeWidth={1} />
                ))}
                {drawn.notes.map((n) => (
                  <Circle key={n.id} cx={n.x} cy={n.y} r={n.r} fill={colors.ink.accent} />
                ))}
                {drawn.notes.map((n) => (
                  <SvgText key={`t${n.id}`} x={n.x} y={n.y + n.r + 13} fontSize={11} fontFamily={fonts.medium} fill={colors.text} textAnchor="middle">
                    {n.title || t.untitled}
                  </SvgText>
                ))}
              </Svg>
            </Animated.View>
          )}
        </View>
      </GestureDetector>
    </View>
  );
}

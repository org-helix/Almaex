/**
 * Images in notes (as on the computer): picked from the phone's photos, scaled down to 2048 px
 * and sent to the server, which keeps them; shown from the server with the session's token.
 */
import { imageLayoutSchema, MAX_IMAGE_BYTES, type Attachment, type ImageLayout } from '@helix-study/shared';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';
import { Button, Field, Heading, Txt } from './ui';

const MAX_SIDE = 2048;
const fullImage = { left: 0, top: 0, right: 1, bottom: 1 };
const cropEdges = ['left', 'top', 'right', 'bottom'] as const;

type Shown = { uri: string; aspect: number } | { svg: string; aspect: number } | 'failed';

// Each image is read once a session: notes open again without loading it again.
const cache = new Map<string, Promise<Shown>>();

const dataUri = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = fail;
    reader.readAsDataURL(blob);
  });

/** An SVG's height over width, from its viewBox or its size. */
function svgAspect(svg: string): number {
  const box = /viewBox="[\d.\s-]*?\s([\d.]+)\s+([\d.]+)"/.exec(svg);
  if (box) return Number(box[2]) / Number(box[1]) || 1;
  const w = /\swidth="([\d.]+)/.exec(svg);
  const h = /\sheight="([\d.]+)/.exec(svg);
  return w && h ? Number(h[1]) / Number(w[1]) || 1 : 1;
}

/** Image `id` as a data URI (or SVG text) and its proportions; the PDF export uses it too. */
export function loadImage(fetchRaw: ReturnType<typeof useApp>['fetchRaw'], id: string): Promise<Shown> {
  let shown = cache.get(id);
  if (!shown) {
    shown = (async (): Promise<Shown> => {
      const res = await fetchRaw(`/api/attachments/${id}`);
      if ((res.headers.get('content-type') ?? '').includes('svg')) {
        const svg = await res.text();
        return { svg, aspect: svgAspect(svg) };
      }
      const uri = await dataUri(await res.blob());
      const aspect = await new Promise<number>((done) => Image.getSize(uri, (w, h) => done(h / w || 1), () => done(1)));
      return { uri, aspect };
    })().catch(() => 'failed' as const);
    cache.set(id, shown);
  }
  return shown;
}

/** An image block. Tap to edit its layout or hold to remove it. */
export function NoteImage({ id, layout, onLayoutChange, onLongPress }: {
  id: string;
  layout?: ImageLayout;
  onLayoutChange: (layout: ImageLayout | undefined) => void;
  onLongPress: () => void;
}) {
  const { colors, t, fetchRaw } = useApp();
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    let live = true;
    loadImage(fetchRaw, id).then((s) => live && setShown(s));
    return () => {
      live = false;
    };
  }, [fetchRaw, id]);
  const crop = layout?.crop ?? fullImage;
  const w = crop.right - crop.left;
  const h = crop.bottom - crop.top;
  return (
    <View style={{ marginVertical: space(2) }}>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={t.editImageLayout} onPress={() => setEditing(true)} onLongPress={onLongPress}>
        {shown === null && (
          <View style={{ height: 120, borderRadius: radius.md, backgroundColor: colors.fill, justifyContent: 'center' }}>
            <ActivityIndicator color={colors.accent} />
          </View>
        )}
        {shown === 'failed' && (
          <View style={{ height: 48, borderRadius: radius.md, backgroundColor: colors.fill, justifyContent: 'center', alignItems: 'center' }}>
            <Txt variant="caption">{t.imageNotFound}</Txt>
          </View>
        )}
        {shown && shown !== 'failed' && (
          <View style={{ width: layout?.width ?? '100%', maxWidth: '100%', aspectRatio: w / (h * shown.aspect), overflow: 'hidden', borderRadius: radius.md }}>
            <View style={{ position: 'absolute', width: `${100 / w}%`, height: `${100 / h}%`, left: `${-100 * crop.left / w}%`, top: `${-100 * crop.top / h}%` }}>
              {'svg' in shown ? <SvgXml xml={shown.svg} width="100%" height="100%" /> : <Image source={{ uri: shown.uri }} style={{ width: '100%', height: '100%' }} resizeMode="stretch" />}
            </View>
          </View>
        )}
      </Pressable>
      {editing && (
        <ImageLayoutEditor layout={layout} onClose={() => setEditing(false)} onSave={(next) => {
          onLayoutChange(next);
          setEditing(false);
        }} />
      )}
    </View>
  );
}

function ImageLayoutEditor({ layout, onClose, onSave }: {
  layout?: ImageLayout;
  onClose: () => void;
  onSave: (layout: ImageLayout | undefined) => void;
}) {
  const { colors, t } = useApp();
  const crop = layout?.crop ?? fullImage;
  const [width, setWidth] = useState(layout?.width?.toString() ?? '');
  const [edges, setEdges] = useState(() => cropEdges.map((edge) => String(Number((crop[edge] * 100).toFixed(4)))));
  const [left, top, right, bottom] = edges.map((edge) => edge.trim() ? Number(edge.replace(',', '.')) / 100 : NaN);
  const result = imageLayoutSchema.safeParse({
    width: width.trim() ? Number(width.replace(',', '.')) : undefined,
    crop: { left, top, right, bottom },
  });

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: space(4) }}>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, alignSelf: 'center', width: '100%', maxWidth: 460, backgroundColor: colors.panel, borderRadius: radius.lg }}
          contentContainerStyle={{ padding: space(4), gap: space(3) }}>
          <Heading>{t.editImageLayout}</Heading>
          <Field label={t.imageWidth} hint={t.imageWidthHint} keyboardType="decimal-pad" value={width} onChangeText={setWidth} />
          <Txt variant="caption">{t.imageCropHint}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
            {cropEdges.map((edge, i) => (
              <View key={edge} style={{ flexBasis: '47%', flexGrow: 1 }}>
                <Field label={t.imageCropEdges[edge]} keyboardType="decimal-pad" value={edges[i]}
                  onChangeText={(value) => setEdges((previous) => previous.map((text, j) => i === j ? value : text))} />
              </View>
            ))}
          </View>
          <Button label={t.resetImageLayout} kind="ghost" onPress={() => onSave(undefined)} />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space(2) }}>
            <Button label={t.cancel} kind="ghost" compact onPress={onClose} />
            <Button label={t.save} compact disabled={!result.success} onPress={() => {
              if (result.success) onSave(result.data);
            }} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * Lets the user pick a photo, scales it to 2048 px at most (JPEG, or PNG when it is one) and sends
 * it to the server. The new attachment's id, or null if nothing was picked.
 */
export async function pickAndSendImage(fetchRaw: ReturnType<typeof useApp>['fetchRaw'], noteId: string, tooBig: string): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  const png = asset.mimeType === 'image/png';
  // Photos in other formats (HEIC…) and big ones are drawn again, smaller.
  const scale = Math.min(1, MAX_SIDE / Math.max(asset.width, asset.height));
  let uri = asset.uri;
  let mime = png ? 'image/png' : 'image/jpeg';
  if (scale < 1 || !(png || asset.mimeType === 'image/jpeg')) {
    const context = ImageManipulator.manipulate(asset.uri);
    if (scale < 1) context.resize({ width: Math.round(asset.width * scale) });
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: png ? SaveFormat.PNG : SaveFormat.JPEG, compress: 0.85 });
    uri = saved.uri;
  }
  let blob = await (await fetch(uri)).blob();
  if (blob.size > MAX_IMAGE_BYTES && !png) {
    const image = await ImageManipulator.manipulate(uri).renderAsync();
    blob = await (await fetch((await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.6 })).uri)).blob();
    mime = 'image/jpeg';
  }
  if (blob.size > MAX_IMAGE_BYTES) throw new Error(tooBig);
  const name = encodeURIComponent(asset.fileName ?? (png ? 'image.png' : 'photo.jpg'));
  const res = await fetchRaw(`/api/attachments?noteId=${noteId}&filename=${name}`, { method: 'POST', body: blob, contentType: mime });
  return ((await res.json()) as Attachment).id;
}

/**
 * Images in notes (as on the computer): picked from the phone's photos, scaled down to 2048 px
 * and sent to the server, which keeps them; shown from the server with the session's token.
 */
import { MAX_IMAGE_BYTES, type Attachment } from '@helix-study/shared';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useApp } from '../lib/app';
import { radius, space } from '../lib/theme';
import { Txt } from './ui';

const MAX_SIDE = 2048;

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

/** An image block: as wide as the text, at its own proportions. A long press deletes it. */
export function NoteImage({ id, onLongPress }: { id: string; onLongPress: () => void }) {
  const { colors, t, fetchRaw } = useApp();
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    let live = true;
    loadImage(fetchRaw, id).then((s) => live && setShown(s));
    return () => {
      live = false;
    };
  }, [fetchRaw, id]);
  return (
    <Pressable accessibilityRole="image" accessibilityLabel={t.blockNames.image} onLongPress={onLongPress} style={{ marginVertical: space(2) }}>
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
      {shown && shown !== 'failed' && 'uri' in shown && (
        <Image source={{ uri: shown.uri }} style={{ width: '100%', aspectRatio: 1 / shown.aspect, borderRadius: radius.md }} resizeMode="contain" />
      )}
      {shown && shown !== 'failed' && 'svg' in shown && (
        <View style={{ width: '100%', aspectRatio: 1 / shown.aspect }}>
          <SvgXml xml={shown.svg} width="100%" height="100%" />
        </View>
      )}
    </Pressable>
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

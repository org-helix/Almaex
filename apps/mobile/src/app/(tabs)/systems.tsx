import { fromTemplate, suggestedTemplates, type Run, type System, type Template } from '@helix-study/shared';
import { router, useFocusEffect } from 'expo-router';
import { Play, Plus, Repeat, Sparkles } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SectionHero } from '../../components/brand';
import { CuboidTile, SystemCuboid } from '../../components/systems/CuboidTile';
import { Button, Empty, ErrorText, Eyebrow, Grid, Screen, Sheet, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { useColumns, useWide } from '../../lib/layout';
import { radius, space } from '../../lib/theme';

/** The user's systems, and the shelf of templates (those for their goals first). */
export default function Systems() {
  const { api, t, colors, lang, user } = useApp();
  const wide = useWide();
  const inset = (wide ? 256 : 0) + space(10);
  const systemColumns = useColumns(340, 3, inset);
  const shelfColumns = Math.max(2, useColumns(190, 5, inset));
  const [systems, setSystems] = useState<System[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ template: Template; suggested: boolean } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setSystems(await api<System[]>('/api/systems'));
      setError('');
    } catch (e) {
      setError(errorText(e, t));
    }
  }, [api, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
    } catch (e) {
      setError(errorText(e, t));
    }
    setBusy(null);
  };

  const launch = (system: System) =>
    run(system.id, async () => {
      const started = await api<Run>(`/api/systems/${system.id}/runs`, 'POST', {});
      router.push(`/run/${started.id}?system=${system.id}`);
    });

  const add = (template: Template) =>
    run(template.id, async () => {
      const system = await api<System>('/api/systems', 'POST', fromTemplate(template, lang));
      setPreview(null);
      await load();
      router.push(`/system/${system.id}`);
    });

  const added = new Set(systems?.map((s) => s.template));
  const shelf = suggestedTemplates(user?.profile?.goals ?? []).filter(({ template }) => !added.has(template.id));

  return (
    <Screen edges={[]} wide>
      <SectionHero eyebrow={t.heroSystems[0]} lead={t.heroSystems[1]} accent={t.heroSystems[2]} />
      <Txt color={colors.muted} style={{ maxWidth: 640 }}>
        {t.systemsIntro}
      </Txt>
      <ErrorText>{error}</ErrorText>

      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Eyebrow>{t.mySystems}</Eyebrow>
        </View>
        <Button label={t.newSystem} icon={Plus} kind="ghost" compact onPress={() => router.push('/system/edit')} />
      </View>
      {systems?.length === 0 && <Empty icon={Repeat} title={t.mySystems} text={t.systemsEmpty} />}
      {!!systems?.length && (
        <Grid columns={systemColumns}>
          {systems.map((system, i) => (
            <Animated.View key={system.id} entering={FadeInDown.duration(200).delay(i * 40)}>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/system/${system.id}`)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space(3),
                  borderRadius: radius.lg,
                  padding: space(3),
                  backgroundColor: pressed ? colors.fillHover : colors.panel,
                })}
              >
                <SystemCuboid template={system.template} size={88} />
                <View style={{ flex: 1, gap: space(1) }}>
                  <Txt variant="titleS" numberOfLines={2}>
                    {system.title}
                  </Txt>
                  <Txt variant="caption">
                    {t.stepsCount(system.steps.length)} · {t.runsCount(system.runs)}
                  </Txt>
                  <View style={{ flexDirection: 'row', marginTop: space(1) }}>
                    <Button label={t.launch} icon={Play} compact busy={busy === system.id} onPress={() => launch(system)} />
                  </View>
                </View>
              </Pressable>
            </Animated.View>
          ))}
        </Grid>
      )}

      {shelf.length > 0 && <Eyebrow>{t.templatesTitle}</Eyebrow>}
      {shelf.length > 0 && (
        <Grid columns={shelfColumns} gap={space(2)}>
          {shelf.map((item) => (
            <CuboidTile
              key={item.template.id}
              template={item.template.id}
              accessibilityLabel={item.template.title[lang]}
              onPress={() => setPreview(item)}
              badge={item.suggested ? <ForYou /> : null}
              label={
                <Txt variant="label" style={{ textAlign: 'center' }} numberOfLines={2}>
                  {item.template.title[lang]}
                </Txt>
              }
            />
          ))}
        </Grid>
      )}

      <Sheet
        visible={!!preview}
        title={preview?.template.title[lang] ?? ''}
        onClose={() => setPreview(null)}
        footer={preview && <Button label={t.addTemplate} icon={Plus} busy={busy === preview.template.id} onPress={() => add(preview.template)} />}
      >
        {preview && (
          <>
            <View style={{ alignItems: 'center' }}>
              <SystemCuboid template={preview.template.id} size={160} />
            </View>
            <Txt>{preview.template.description[lang]}</Txt>
            <View style={{ gap: space(2) }}>
              {preview.template.steps.map((step, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: space(3) }}>
                  <Txt variant="label" color={colors.accent} style={{ width: 20 }}>
                    {i + 1}
                  </Txt>
                  <View style={{ flex: 1 }}>
                    <Txt color={colors.text}>{step.title[lang]}</Txt>
                    <Txt variant="caption">{step.kind === 'timer' ? `${step.minutes} min` : t.stepKinds[step.kind]}</Txt>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </Sheet>
    </Screen>
  );
}

function ForYou() {
  const { t, colors } = useApp();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), paddingHorizontal: space(2), paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.accentSoft }}>
      <Sparkles size={12} color={colors.text} />
      <Txt variant="labelS" color={colors.text}>
        {t.forYou}
      </Txt>
    </View>
  );
}

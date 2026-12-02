import { fromTemplate, suggestedTemplates, type Run, type System } from '@helix-study/shared';
import { router, useFocusEffect } from 'expo-router';
import { Play, Plus, Repeat, Sparkles } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Empty, ErrorText, Eyebrow, Screen, Txt } from '../../components/ui';
import { errorText, useApp } from '../../lib/app';
import { radius, space } from '../../lib/theme';

/** The user's systems, and templates to add (those for their goals first). */
export default function Systems() {
  const { api, t, colors, lang, user } = useApp();
  const [systems, setSystems] = useState<System[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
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

  const added = new Set(systems?.map((s) => s.template));
  const templates = suggestedTemplates(user?.profile?.goals ?? []).filter(({ template }) => !added.has(template.id));

  return (
    <Screen edges={[]}>
      <Txt color={colors.muted}>{t.systemsIntro}</Txt>
      <ErrorText>{error}</ErrorText>

      <Eyebrow>{t.mySystems}</Eyebrow>
      {systems?.length === 0 && <Empty icon={Repeat} title={t.mySystems} text={t.noRuns} />}
      {systems?.map((system) => (
        <Pressable
          key={system.id}
          accessibilityRole="button"
          onPress={() => router.push(`/system/${system.id}`)}
          style={({ pressed }) => ({
            borderRadius: radius.lg,
            padding: space(4),
            gap: space(2),
            backgroundColor: pressed ? colors.fillHover : colors.panel,
          })}
        >
          <Txt variant="titleS">{system.title}</Txt>
          <Txt variant="caption">
            {t.stepsCount(system.steps.length)} · {t.runsCount(system.runs)}
            {system.lastRunAt ? ` · ${new Date(system.lastRunAt).toLocaleDateString(lang, { day: 'numeric', month: 'short' })}` : ''}
          </Txt>
          <View style={{ flexDirection: 'row' }}>
            <Button label={t.launch} icon={Play} compact busy={busy === system.id} onPress={() => launch(system)} />
          </View>
        </Pressable>
      ))}
      <Button label={t.newSystem} icon={Plus} kind="secondary" onPress={() => router.push('/system/edit')} />

      {templates.length > 0 && <Eyebrow>{t.templatesTitle}</Eyebrow>}
      {templates.map(({ template, suggested }) => (
        <Card key={template.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Txt variant="titleS" style={{ flex: 1 }}>
              {template.title[lang]}
            </Txt>
            {suggested && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), paddingHorizontal: space(2), paddingVertical: space(1), borderRadius: radius.full, backgroundColor: colors.accentSoft }}>
                <Sparkles size={12} color={colors.text} />
                <Txt variant="labelS" color={colors.text}>
                  {t.forYou}
                </Txt>
              </View>
            )}
          </View>
          <Txt variant="bodyS">{template.description[lang]}</Txt>
          <Txt variant="caption">{template.steps.map((s) => s.title[lang]).join(' → ')}</Txt>
          <View style={{ flexDirection: 'row' }}>
            <Button
              label={t.addTemplate}
              icon={Plus}
              kind="secondary"
              compact
              busy={busy === template.id}
              onPress={() =>
                run(template.id, async () => {
                  const system = await api<System>('/api/systems', 'POST', fromTemplate(template, lang));
                  await load();
                  router.push(`/system/${system.id}`);
                })
              }
            />
          </View>
        </Card>
      ))}
    </Screen>
  );
}

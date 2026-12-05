import { studyMethods } from '@helix-study/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ArrowRight, ExternalLink } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Body, Button, ErrorText, Heading, ListRow, Screen, Title, Txt } from '../../components/ui';
import { useApp } from '../../lib/app';
import { space } from '../../lib/theme';

export default function Method() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { lang, colors, t } = useApp();
  const [error, setError] = useState('');
  const method = studyMethods.find((guide) => guide.id === id);

  if (!method) {
    return (
      <Screen edges={['bottom']}>
        <ErrorText>{t.methodMissing}</ErrorText>
        <Button label={t.tabSystems} onPress={() => router.replace('/systems')} />
      </Screen>
    );
  }

  const openResource = async (url: string) => {
    setError('');
    try {
      await Linking.openURL(url);
    } catch {
      setError(t.methodLinkError);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: t.tabSystems }} />
      <View style={{ gap: space(2) }}>
        <Title>{method.title[lang]}</Title>
        <Body muted>{method.summary[lang]}</Body>
      </View>
      <View style={{ gap: space(2) }}>
        <Heading>{t.methodBenefit}</Heading>
        <Body>{method.benefit[lang]}</Body>
      </View>
      <View style={{ gap: space(3) }}>
        <Heading>{t.methodSteps}</Heading>
        {method.steps.map((step, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space(2) }}>
            <Txt variant="label" color={colors.accent} style={{ width: 22 }}>{i + 1}.</Txt>
            <View style={{ flex: 1 }}><Body>{step[lang]}</Body></View>
          </View>
        ))}
      </View>
      <View style={{ gap: space(2) }}>
        <Heading>{t.methodCombine}</Heading>
        {method.combinations.map(({ method: relatedId, text }) => {
          const related = studyMethods.find((guide) => guide.id === relatedId);
          if (!related) return null;
          return (
            <View key={relatedId} style={{ gap: space(1) }}>
              <ListRow icon={ArrowRight} title={related.title[lang]}
                onPress={() => router.push({ pathname: '/method/[id]', params: { id: relatedId } })} />
              <Body>{text[lang]}</Body>
            </View>
          );
        })}
      </View>
      <View style={{ gap: space(2) }}>
        <Heading>{t.methodResources}</Heading>
        {method.resources.map((resource) => (
          <ListRow key={resource.url} icon={ExternalLink} title={resource.title[lang]} onPress={() => void openResource(resource.url)} />
        ))}
        <ErrorText>{error}</ErrorText>
      </View>
    </Screen>
  );
}

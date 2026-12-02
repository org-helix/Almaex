import {
  markdownToBlocks,
  studyGoals,
  studyLevels,
  type Profile,
  type User,
} from '@helix-study/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Body, Button, Chip, ErrorText, Field, Heading, Row, Screen, Title } from '../components/ui';
import { errorText, useApp } from '../lib/app';

/**
 * Profile questions, asked once after the account is created (and editable from Settings).
 * The first time, the answers prepare the space: one folder per subject and a welcome note.
 * Planning and Systems will use them too.
 */
export default function ProfileScreen() {
  const { t, user, api, setUser } = useApp();
  const first = !user?.profile;
  const [level, setLevel] = useState<Profile['level']>(user?.profile?.level ?? 'bachelor');
  const [field, setField] = useState(user?.profile?.field ?? '');
  const [subjects, setSubjects] = useState(user?.profile?.subjects.join(', ') ?? '');
  const [goals, setGoals] = useState<Profile['goals']>(user?.profile?.goals ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (profile: Profile) => {
    setBusy(true);
    setError('');
    try {
      // Saved first, so a retry after a failed seeding can't create the folders twice.
      setUser(await api<User>('/api/me', 'PATCH', { profile }));
      if (first) {
        for (const name of profile.subjects) await api('/api/folders', 'POST', { name });
        const goalNames = profile.goals.map((g) => t.goalLabels[g]);
        await api('/api/notes', 'POST', { title: t.welcomeNoteTitle, blocks: markdownToBlocks(t.welcomeNote(goalNames)) });
      }
      router.replace('/notes');
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  const answers = (): Profile => ({
    level,
    field: field.trim(),
    // Unique, non-empty, within the server's limits.
    subjects: [...new Set(subjects.split(/[,\n]/).map((s) => s.trim().slice(0, 60)).filter(Boolean))].slice(0, 20),
    goals,
  });

  return (
    <Screen edges={['bottom']}>
      <Title>{t.profileTitle}</Title>
      <Body muted>{t.profileBody}</Body>

      <Heading>{t.level}</Heading>
      <Row>
        {studyLevels.map((l) => (
          <Chip key={l} label={t.levels[l]} selected={level === l} onPress={() => setLevel(l)} />
        ))}
      </Row>

      <Field label={t.field} value={field} onChangeText={setField} placeholder={t.fieldPlaceholder} maxLength={100} />
      <Field
        label={t.subjects}
        hint={t.subjectsHint}
        value={subjects}
        onChangeText={setSubjects}
        placeholder={t.subjectsPlaceholder}
      />

      <Heading>{t.goals}</Heading>
      <Row>
        {studyGoals.map((g) => (
          <Chip
            key={g}
            label={t.goalLabels[g]}
            selected={goals.includes(g)}
            onPress={() => setGoals((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]))}
          />
        ))}
      </Row>

      <ErrorText>{error}</ErrorText>
      <Button label={first ? t.finish : t.save} onPress={() => save(answers())} busy={busy} />
      {first && (
        <Button
          label={t.skip}
          kind="secondary"
          disabled={busy}
          onPress={() => save({ level: 'other', field: '', subjects: [], goals: [] })}
        />
      )}
    </Screen>
  );
}

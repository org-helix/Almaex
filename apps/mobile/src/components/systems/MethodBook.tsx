import { Brain, CalendarCheck, GraduationCap, Lightbulb, NotebookPen, Rocket, Timer, type LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';
import type { StudyMethod } from '@helix-study/shared';

const icons: Record<string, LucideIcon> = {
  pomodoro: Timer,
  'active-recall': Brain,
  feynman: Lightbulb,
  'exam-prep': GraduationCap,
  cornell: NotebookPen,
  'weekly-review': CalendarCheck,
  'project-kickoff': Rocket,
};

/** A closed book with a visible spine and the page edges behind its cover. */
export function MethodBook({ method }: { method: StudyMethod }) {
  const Icon = icons[method.id] ?? NotebookPen;
  return (
    <View accessible={false} style={{ width: 106, height: 130, transform: [{ rotate: '-7deg' }] }}>
      <View style={{ position: 'absolute', top: 5, left: 4, right: 0, bottom: 0, borderRadius: 8, backgroundColor: method.cover }} />
      <View style={{ position: 'absolute', top: 6, left: 7, right: 1, bottom: 4, borderRadius: 7, backgroundColor: '#EFE4D1' }}>
        <View style={{ position: 'absolute', right: 0, bottom: 3, left: 5, height: 1, backgroundColor: '#BEAD95' }} />
      </View>
      <View
        style={{
          position: 'absolute', top: 0, left: 0, right: 6, bottom: 8,
          borderRadius: 8, backgroundColor: method.cover, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 12, backgroundColor: 'rgba(0,0,0,0.20)' }} />
        <Icon size={31} color="#FAF0DE" strokeWidth={1.6} />
      </View>
    </View>
  );
}

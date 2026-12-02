import { Soon } from '../../components/Soon';
import { useApp } from '../../lib/app';

export default function Planning() {
  return <Soon icon="calendar" text={useApp().t.planningSoon} />;
}

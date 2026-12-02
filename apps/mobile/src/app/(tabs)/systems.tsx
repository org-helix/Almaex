import { Soon } from '../../components/Soon';
import { useApp } from '../../lib/app';

export default function Systems() {
  return <Soon icon="repeat" text={useApp().t.systemsSoon} />;
}

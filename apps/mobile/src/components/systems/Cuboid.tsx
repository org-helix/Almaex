/**
 * A system drawn as a plain block seen from three-quarters: three faces in the theme's own
 * neutrals (the top catches the light), a hairline on the edges, and the system's icon on
 * the front face in the one accent colour.
 */
import type { LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';
import Svg, { Polygon, Polyline } from 'react-native-svg';
import { useApp } from '../../lib/app';

// Isometric projection of a unit block (x, y in 0..1, height H), in a 200 × 200 view box:
// from its top back corner (H K above the centre line) to its front corner (K below), it fits.
const K = 100;
const H = 0.55;
const CY = 78;
const iso = (x: number, y: number, z: number): [number, number] => [100 + (x - y) * 0.866 * K, CY + (x + y) * 0.5 * K - z * K];
const pts = (...p: [number, number, number][]) => p.map((q) => iso(...q).join(',')).join(' ');

/** The bottom of the block, as a fraction of `size`: where its ground shadow goes. */
export const CUBOID_BASE = (CY + K) / 200;

export function Cuboid({ icon: Icon, size }: { icon?: LucideIcon; size: number }) {
  const { colors } = useApp();
  const k = size / 200;
  // The middle of the left (front) face, where the icon is printed.
  const [fx, fy] = iso(0.5, 1, H / 2);
  const icon = 36 * k;

  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Svg width={size} height={size} viewBox="0 0 200 200">
        <Polygon points={pts([0, 0, H], [1, 0, H], [1, 1, H], [0, 1, H])} fill={colors.cubeTop} />
        <Polygon points={pts([0, 1, 0], [1, 1, 0], [1, 1, H], [0, 1, H])} fill={colors.cubeLeft} />
        <Polygon points={pts([1, 1, 0], [1, 0, 0], [1, 0, H], [1, 1, H])} fill={colors.cubeRight} />
        {/* The three edges that meet at the front, catching the light. */}
        <Polyline
          points={pts([0, 1, H], [1, 1, H], [1, 0, H])}
          fill="none"
          stroke={colors.cubeEdge}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        <Polyline points={pts([1, 1, H], [1, 1, 0])} fill="none" stroke={colors.cubeEdge} strokeWidth={1.5} />
      </Svg>
      {Icon && (
        // Sheared to lie on the front face.
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: fx * k - icon / 2,
            top: fy * k - icon / 2,
            transform: [{ skewY: '30deg' }, { scaleX: 0.866 }],
          }}
        >
          <Icon size={icon} color={colors.ink.accent} strokeWidth={1.8} />
        </View>
      )}
    </View>
  );
}

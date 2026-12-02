import { useWindowDimensions } from 'react-native';

/** Tablets and wide windows get the side menu and multi-column layouts. */
export const WIDE = 768;

export function useWide(): boolean {
  return useWindowDimensions().width >= WIDE;
}

/** How many columns of `min` px fit, between 1 and `max`. */
export function useColumns(min: number, max: number, inset = 0): number {
  const { width } = useWindowDimensions();
  return Math.max(1, Math.min(max, Math.floor((width - inset) / min)));
}

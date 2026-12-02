import { fonts, type Palette } from './theme';

/** Header look of every stack and tab screen: canvas colour, Bricolage title, no shadow. */
export const headerStyle = (colors: Palette, back: string) => ({
  headerStyle: { backgroundColor: colors.canvas },
  headerTintColor: colors.text,
  headerTitleStyle: { fontFamily: fonts.display, fontSize: 19 },
  headerShadowVisible: false,
  headerBackTitle: back,
  headerBackTitleStyle: { fontFamily: fonts.regular },
});

export const APPEARANCES = ['light', 'navy', 'midnight', 'system'] as const;
export type Appearance = typeof APPEARANCES[number];

export function isAppearance(value: unknown): value is Appearance {
  return typeof value === 'string' && (APPEARANCES as readonly string[]).includes(value);
}

export function accountAppearance(metadata: Record<string, unknown> | null | undefined): Appearance {
  return isAppearance(metadata?.socrates_appearance) ? metadata.socrates_appearance : 'light';
}

export function resolvedAppearance(choice: Appearance, systemDark: boolean): Exclude<Appearance, 'system'> {
  return choice === 'system' ? (systemDark ? 'navy' : 'light') : choice;
}

export const THEMES = ['official', 'coastal', 'astro', 'simple'] as const;
export type Theme = typeof THEMES[number];
export type Preference = { theme: Theme; appearance: Appearance };
export const DEFAULT_PREFERENCE: Preference = { theme: 'official', appearance: 'light' };

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function accountPreference(metadata?: Record<string, unknown> | null): Preference {
  return {
    theme: isTheme(metadata?.socrates_theme) ? metadata.socrates_theme : 'official',
    appearance: accountAppearance(metadata),
  };
}

export function samePreference(a: Preference, b: Preference) {
  return a.theme === b.theme && a.appearance === b.appearance;
}

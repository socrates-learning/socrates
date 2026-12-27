'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { THEMES, type Preference } from '@/lib/appearance';
import { useAppearance } from './AppearanceProvider';
import styles from './AppearanceSelector.module.css';

const titles = { official: 'Socrates Official', coastal: 'Coastal', astro: 'Astro', simple: 'Simple' };
const modes = { light: 'Light', navy: 'Dark', midnight: 'Dark · Midnight Black', system: 'System' };
const options = [['light', Sun], ['navy', Moon], ['system', Monitor]] as const;

export function AppearanceSummary() {
  const { preference } = useAppearance();
  return <div className={styles.summary}>
    <span>{titles[preference.theme]} · {modes[preference.appearance]}</span>
    <a href="/profile?section=preferences">Manage Appearance</a>
  </div>;
}

export function AppearanceSelector({ preference, dirty, onChange }: {
  preference: Preference; dirty: boolean; onChange: (value: Preference) => void;
}) {
  const { theme, appearance } = preference;
  const dark = appearance === 'navy' || appearance === 'midnight';
  return <section className={styles.section} aria-labelledby="appearance-heading">
    <h3 id="appearance-heading">Appearance</h3>
    <fieldset className={styles.group}>
      <legend>Theme</legend>
      <div className={styles.cards}>
        {THEMES.map(value => <label key={value} className={styles.card} data-sample={value}>
          <span className={styles.scene} aria-hidden="true" />
          <span className={styles.caption}>
            <input type="radio" name="theme" checked={theme === value}
              onChange={() => onChange({ theme: value, appearance })} />
            {titles[value]}
          </span>
        </label>)}
      </div>
    </fieldset>
    <fieldset className={styles.group}>
      <legend>Appearance mode</legend>
      <div className={styles.modes}>
        {options.map(([value, Icon]) => <label key={value}>
          <input type="radio" name="appearance" checked={value === 'navy' ? dark : appearance === value}
            onChange={() => onChange({ theme, appearance: value })} />
          <Icon size={17} aria-hidden="true" />{modes[value]}
        </label>)}
      </div>
      {dark && <label className={styles.black}>
        <input type="checkbox" checked={appearance === 'midnight'}
          onChange={event => onChange({ theme, appearance: event.target.checked ? 'midnight' : 'navy' })} />
        Midnight Black
      </label>}
    </fieldset>
    <p role="status">{dirty ? 'Previewing changes. Save to apply them across your devices.' :
      appearance === 'system' ? 'Follows this device’s light or dark setting.' : 'Changes preview here before you save.'}</p>
  </section>;
}

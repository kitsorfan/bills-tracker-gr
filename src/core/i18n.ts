import { en } from './en';

/**
 * Two interface languages. The Greek text is the key: tr('Πάγιο') gives the
 * Greek text itself, or its English translation from en.ts.
 *
 *   tr('Διαγραφή του οχήματος «{0}»;', name)     {0}, {1}… are arguments
 *   '{0} {0|bill|bills}'                          picks a form by the number (translations only)
 *
 * The language is set before the interface loads (renderer main.tsx) and
 * changing it reloads the window, so module-level constants may use tr().
 * What is stored in the data file (bill types, tariffs) is never translated,
 * only displayed through tr(), so a file works in both languages.
 */

export const LANGUAGES = ['el', 'en'] as const;
export type Lang = (typeof LANGUAGES)[number];

let current: Lang = 'el';

export function setLang(lang: Lang): void {
  current = lang;
}

export function getLang(): Lang {
  return current;
}

/** Locale for numbers and dates. */
export function locale(): string {
  return current === 'el' ? 'el-GR' : 'en-GB';
}

export function appName(): string {
  return current === 'el' ? 'Λογαριασμοί' : 'Bills Tracker';
}

/** The first supported language in a list of system languages; English for everyone else. */
export function pickLang(preferred: readonly string[]): Lang {
  for (const p of preferred) {
    const l = p.slice(0, 2).toLowerCase();
    if (l === 'el' || l === 'en') return l;
  }
  return 'en';
}

export function tr(text: string, ...args: unknown[]): string {
  const template = current === 'en' ? (en[text] ?? text) : text;
  if (!args.length) return template;
  return template.replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_m, i: string, one?: string, other?: string) => {
    const v = args[Number(i)];
    if (one === undefined) return String(v ?? '');
    return Number(v) === 1 ? one : other!;
  });
}

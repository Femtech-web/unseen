// Checks every locale file against English: the same keys, the same plural shape, and the same {placeholders} and
// <tags> in every message, so a translation can never drop a name or a number. Exits 1 on any problem.
//   node scripts/check-locales.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../src/i18n/locales');
const load = (file) => JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
const en = load('en.json');

const forms = (message) => (typeof message === 'string' ? { other: message } : message);
// {Name} is {name} capitalised for a sentence that opens with it; a language may use either.
const marks = (text) =>
  [...text.matchAll(/\{\w+\}|<\/?\w+>/g)]
    .map((m) => (m[0] === '{Name}' ? '{name}' : m[0]))
    .sort()
    .join(' ');

let problems = 0;
const report = (locale, key, what) => {
  problems++;
  console.log(`${locale}  ${key}: ${what}`);
};

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'en.json')) {
  const locale = file.replace(/\.json$/, '');
  const messages = load(file);
  for (const key of Object.keys(en)) {
    if (!(key in messages)) {
      report(locale, key, 'missing');
      continue;
    }
    const source = forms(en[key]);
    const target = forms(messages[key]);
    if (!('other' in target)) report(locale, key, 'no "other" form');
    const expected = marks(source.other);
    for (const [form, text] of Object.entries(target)) {
      // A plural form may drop {count} ("one" in English reads "a net"), but never anything else.
      const got = marks(text);
      const loose = expected.replace('{count}', '').trim().replace(/\s+/g, ' ');
      if (got !== expected && got !== loose) report(locale, key, `${form} has [${got}], English has [${expected}]`);
    }
  }
  for (const key of Object.keys(messages)) if (!(key in en)) report(locale, key, 'not in English');
}

console.log(problems ? `${problems} problem(s)` : 'All locales match English.');
process.exit(problems ? 1 : 0);

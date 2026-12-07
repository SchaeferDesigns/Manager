// Plan im Terminal anzeigen, damit der Manager (Claude) Fragen wie "Wie passt das rein?" beantworten kann.
//   node werkzeuge/plan.js                 heute
//   node werkzeuge/plan.js 2026-12-12      bestimmter Tag
//   node werkzeuge/plan.js 2026-12-12 3    drei Tage ab Datum
//   node werkzeuge/plan.js --woche         7 Tage ab heute, nur Zusammenfassung
import { readFileSync } from 'node:fs';
import { erstellePlaner } from '../js/planer.js';
import { heute, plusTage, uhr, dauer, datumLang, jetztMin, runden5 } from '../js/zeit.js';

const lade = (n) => JSON.parse(readFileSync(new URL(`../daten/${n}.json`, import.meta.url), 'utf8'));
const daten = Object.fromEntries(['einstellungen', 'stundenplan', 'ferien', 'aufgaben', 'pruefungen', 'routinen', 'termine'].map((n) => [n, lade(n)]));
const args = process.argv.slice(2);
const woche = args.includes('--woche');
const rest = args.filter((a) => !a.startsWith('--'));
const start = rest[0] || heute();
const tage = woche ? 7 : Number(rest[1] || 1);

const p = erstellePlaner(daten, {});
// Ab heute rechnen; der Rest von heute erst ab jetzt (so wie die App nach einer Änderung).
const simStart = heute() <= start ? heute() : start;
const sim = p.simuliere(simStart, Math.max(1, (new Date(start) - new Date(simStart)) / 864e5 + tage + 1), simStart === heute() ? { neuplanenAb: runden5(jetztMin()) } : {});
for (let i = 0; i < tage; i++) {
  const d = plusTage(start, i);
  const pl = sim.plaene[d] || p.simuliere(d, 1).plaene[d];
  const info = pl.info;
  const art = info.ferien || info.feiertag || (info.schultag ? `Schultag ${info.ab?.woche || ''}${info.ab?.unklar ? '?' : ''}` : 'frei');
  const summe = {};
  for (const b of pl.bloecke) summe[b.art] = (summe[b.art] || 0) + Math.min(b.ende, 1440) - b.start;
  console.log(`\n${datumLang(d)} (${art}) · Aufstehen ${uhr(pl.auf)} · Licht aus ${uhr(pl.licht)}`);
  if (woche) {
    console.log('  ' + ['hausaufgabe', 'lernen', 'business', 'freizeit', 'frei'].filter((k) => summe[k]).map((k) => `${k} ${dauer(summe[k])}`).join(' · '));
    continue;
  }
  for (const b of pl.bloecke) console.log(`  ${uhr(b.start).padStart(5)}-${(b.ende >= 1440 ? '0:00' : uhr(b.ende)).padEnd(5)} ${b.art.padEnd(11)} ${b.titel}${b.unter ? '  · ' + b.unter : ''}`);
  for (const h of pl.hinweise) console.log(`  ! ${h.text}`);
}
if (sim.warnungen.length) console.log('\nWarnungen:\n' + sim.warnungen.map((w) => '  ! ' + w.text).join('\n'));

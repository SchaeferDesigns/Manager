// Prüft den Planer mit den echten Daten: node tests/planer.test.js
import { readFileSync } from 'node:fs';
import { erstellePlaner } from '../js/planer.js';
import { uhr } from '../js/zeit.js';

const lade = (n) => JSON.parse(readFileSync(new URL(`../daten/${n}.json`, import.meta.url), 'utf8'));
const daten = Object.fromEntries(['einstellungen', 'stundenplan', 'ferien', 'aufgaben', 'pruefungen', 'routinen', 'termine'].map((n) => [n, lade(n)]));
// Tests laufen ohne die echten Aufgaben und Klausuren, damit sie unabhängig vom aktuellen Plan sind.
daten.aufgaben = []; daten.pruefungen = [];
let fehler = 0;
const pruefe = (name, ist, soll) => { const ok = JSON.stringify(ist) === JSON.stringify(soll); if (!ok) fehler++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${JSON.stringify(ist)}${ok ? '' : ' (soll ' + JSON.stringify(soll) + ')'}`); };

const p = erstellePlaner(daten, { pruefungen: [{ id: 'k-test', fach: 'm1', datum: '2026-12-17', thema: 'Analysis' }],
  aufgaben: [{ id: 'h-test', art: 'hausaufgabe', fach: 'E3', titel: 'Text lesen', faellig: '2026-12-11', dauer: 40 }] });

// A/B-Wochen laut Vault
pruefe('KW 30.11.', p.abWoche('2026-12-02')?.woche, 'A');
pruefe('KW 7.12. bestätigt', p.abWoche('2026-12-09'), { woche: 'B', bestaetigt: true, unklar: false });
pruefe('KW 14.12.', p.abWoche('2026-12-14')?.woche, 'A');
pruefe('KW 21.12.', p.abWoche('2026-12-21')?.woche, 'B');
pruefe('Ferien 28.12.', p.abWoche('2026-12-28'), null);
pruefe('KW 11.1.', p.abWoche('2027-01-11')?.woche, 'A');
pruefe('KW 1.2.', p.abWoche('2027-02-01')?.woche, 'B');
pruefe('KW 8.2. unklar', p.abWoche('2027-02-08')?.unklar, true);

// Aufstehen: 6:39-Bus -> 6:00, 8:39-Bus -> 8:00
pruefe('Mo aufstehen', uhr(p.aufstehen('2026-12-07')), '8:00');
pruefe('Mi aufstehen', uhr(p.aufstehen('2026-12-09')), '6:00');
pruefe('Do B aufstehen', uhr(p.aufstehen('2026-12-10')), '8:00');
pruefe('Do A aufstehen', uhr(p.aufstehen('2026-12-17')), '6:00');
pruefe('Sa aufstehen', uhr(p.aufstehen('2026-12-12')), '8:00');
pruefe('Di Licht aus (Mi 6:00)', uhr(p.lichtAus('2026-12-08')), '22:00');
pruefe('Mi B Schule bis', uhr(p.tagInfo('2026-12-09').schule.ende), '12:55');
pruefe('Mi A Schule bis', uhr(p.tagInfo('2026-12-16').schule.ende), '17:20');
pruefe('nächste Mathe nach 7.12.', p.naechsteStunde('m1', '2026-12-07'), '2026-12-08');

const sim = p.simuliere('2026-12-07', 14);
for (const d of ['2026-12-08', '2026-12-09', '2026-12-12']) {
  console.log(`\n== ${d}`);
  for (const b of sim.plaene[d].bloecke) console.log(`  ${uhr(b.start).padStart(5)}-${uhr(b.ende).padEnd(5)} ${b.art.padEnd(11)} ${b.titel}${b.unter ? '  · ' + b.unter : ''}`);
}
console.log('\nWarnungen:', sim.warnungen.map((w) => w.text));
// Jede Aufgabe muss vor ihrer Frist geplant sein
const zeit = {}; for (const d of Object.keys(sim.plaene)) for (const b of sim.plaene[d].bloecke) if (b.typ === 'aufgabe') zeit[b.ref] = (zeit[b.ref] || 0) + (b.ende - b.start);
pruefe('Hausaufgabe 40 min verplant', zeit['h-test'], 40);
pruefe('Klausur 240 min verplant', ['-t7', '-t5', '-t3', '-t2', '-t1', ''].reduce((s, t) => s + (zeit['k-test' + t] || 0), 0), 240);
// Hausaufgabe für morgen, aber heute ist kein Platz mehr: keine Planung nach der Stunde, sondern Warnung
const p2 = erstellePlaner(daten, { aufgaben: [{ id: 'h-spaet', art: 'hausaufgabe', fach: 'E3', titel: 'x', faellig: '2026-12-08', dauer: 30 }] });
const s2 = p2.simuliere('2026-12-07', 5, { neuplanenAb: 23 * 60 });
pruefe('zu spät: nicht verplant', Object.values(s2.plaene).some((pl) => pl.bloecke.some((b) => b.ref === 'h-spaet')), false);
pruefe('zu spät: Warnung', s2.warnungen.some((w) => w.ref === 'h-spaet'), true);
// Klausurphase: Lernen vor Business, Einheiten als ein Block, abgehakte Minuten zählen
const p3 = erstellePlaner(daten, { pruefungen: [{ id: 'k-x', fach: 'BIO', datum: '2026-12-10', lernMinuten: 300 }] });
const s3 = p3.simuliere('2026-12-08', 3);
const bl8 = s3.plaene['2026-12-08'].bloecke;
pruefe('Klausurphase: erster Block nach Schule ist Lernen', bl8.find((b) => b.typ !== 'fix')?.ref, 'k-x');
const minK = (s) => Object.values(s.plaene).flatMap((pl) => pl.bloecke).filter((b) => b.ref === 'k-x').reduce((a, b) => a + b.ende - b.start, 0);
pruefe('Klausurphase: 300 min verplant', minK(s3), 300);
const p4 = erstellePlaner(daten, { pruefungen: [{ id: 'k-x', fach: 'BIO', datum: '2026-12-10', lernMinuten: 300 }], log: [{ id: 'l', datum: '2026-12-08', ref: 'k-x', minuten: 90 }] });
pruefe('Klausurphase: Häkchen vom Vortag abgezogen', minK(p4.simuliere('2026-12-09', 2)), 210);
// Keine Überschneidungen
for (const [d, pl] of Object.entries(sim.plaene)) { const b = pl.bloecke; for (let i = 1; i < b.length; i++) if (b[i].start < b[i - 1].ende) { fehler++; console.log('FAIL Überschneidung', d, b[i - 1].titel, b[i].titel); } }
console.log(fehler ? `\n${fehler} Fehler` : '\nAlles ok');
process.exit(fehler ? 1 : 0);

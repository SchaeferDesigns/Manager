// Datums- und Zeit-Helfer. Datum immer als "JJJJ-MM-TT", Uhrzeit als Minuten seit Mitternacht.

export const WT = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'];
const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WT_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function vonIso(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function heute() { return iso(new Date()); }
export function jetztMin() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
export function plusTage(s, n) { const d = vonIso(s); d.setDate(d.getDate() + n); return iso(d); }
export function wochentag(s) { return vonIso(s).getDay(); }
export function montag(s) { const w = wochentag(s); return plusTage(s, w === 0 ? -6 : 1 - w); }
export function tageZwischen(a, b) { return Math.round((vonIso(b) - vonIso(a)) / 86400000); }

export function min(hhmm) {
  if (typeof hhmm === 'number') return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
export function uhr(m) {
  m = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
export function dauer(m) {
  m = Math.round(m);
  const h = Math.floor(m / 60), r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}
export function runden5(m) { return Math.round(m / 5) * 5; }

export function datumLang(s) {
  const d = vonIso(s);
  return `${WT_LANG[d.getDay()]}, ${d.getDate()}. ${MONATE[d.getMonth()]}`;
}
export function datumKurz(s) {
  const d = vonIso(s);
  return `${WT_KURZ[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}
export function wtKurz(s) { return WT_KURZ[wochentag(s)]; }

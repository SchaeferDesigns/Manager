// Daten laden (aus dem Repo) und lokalen Stand halten (im Browser).
// Repo-Daten pflegt der Manager (Claude). Lokal liegt, was du in der App abhakst oder schnell einträgst.

const DATEIEN = ['einstellungen', 'stundenplan', 'ferien', 'aufgaben', 'pruefungen', 'routinen', 'termine'];
const SCHLUESSEL = 'manager.lokal.v1';

// Läuft die Manager-Brücke auf diesem PC, kommen die Daten direkt aus dem Projektordner.
// So sind Änderungen des Managers sofort sichtbar, nicht erst nach dem Deploy.
export async function ladeDaten(basis = '') {
  const eintraege = await Promise.all(DATEIEN.map(async (n) => {
    const r = await fetch(`${basis}${basis ? '/' : ''}daten/${n}.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`daten/${n}.json fehlt (${r.status})`);
    return [n, await r.json()];
  }));
  return Object.fromEntries(eintraege);
}

const LEER = () => ({ log: [], erledigt: {}, aufgaben: [], pruefungen: [], termine: [], schlaf: [], einstellungen: {}, neuplanen: {} });

export function ladeLokal() {
  try {
    return { ...LEER(), ...JSON.parse(localStorage.getItem(SCHLUESSEL) || '{}') };
  } catch {
    return LEER();
  }
}
export function speichereLokal(l) { localStorage.setItem(SCHLUESSEL, JSON.stringify(l)); }
export function leereLokal() { localStorage.removeItem(SCHLUESSEL); return LEER(); }

export function tiefMischen(basis, ueber) {
  if (!ueber || typeof ueber !== 'object' || Array.isArray(ueber)) return ueber ?? basis;
  const r = { ...basis };
  for (const [k, v] of Object.entries(ueber)) {
    r[k] = v && typeof v === 'object' && !Array.isArray(v) ? tiefMischen(basis?.[k] || {}, v) : v;
  }
  return r;
}

export function neueId(prefix) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

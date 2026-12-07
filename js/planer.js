// Der Planer. Reine Logik ohne Oberfläche, damit er auch mit Node getestet werden kann.
//
// Grundsatz: Schlaf ist fest. Die Bettzeit ergibt sich aus der Aufstehzeit am nächsten Tag.
// Schule und Busse sind fest. Alles andere wird in die freien Fenster dazwischen gelegt.

import { WT, plusTage, wochentag, montag, min, uhr, runden5, datumKurz, tageZwischen } from './zeit.js';

export const ARTEN = {
  schlaf: { name: 'Schlaf', icon: 'moon' },
  routine: { name: 'Routine', icon: 'sun' },
  weg: { name: 'Weg', icon: 'bus' },
  schule: { name: 'Schule', icon: 'school' },
  essen: { name: 'Essen', icon: 'utensils' },
  pause: { name: 'Pause', icon: 'coffee' },
  hausaufgabe: { name: 'Hausaufgabe', icon: 'pencil' },
  lernen: { name: 'Lernen', icon: 'book' },
  business: { name: 'Business', icon: 'briefcase' },
  privat: { name: 'Privat', icon: 'home' },
  freizeit: { name: 'Freizeit', icon: 'smile' },
  frei: { name: 'Puffer', icon: 'clock' },
  termin: { name: 'Termin', icon: 'calendar' },
};

// Arten, deren Fälligkeit "vor dem Tag" bedeutet (Hausaufgabe für Donnerstag = bis Mittwoch fertig).
const VOR_DEM_TAG = new Set(['hausaufgabe', 'lernen']);

export function erstellePlaner(daten, lokal = {}) {
  const E = daten.einstellungen;
  const S = daten.stundenplan;
  const F = daten.ferien;
  const log = lokal.log || [];
  const erledigtLokal = lokal.erledigt || {};

  // ---------- Kalender ----------
  const ferienAm = (d) => F.ferien.find((f) => d >= f.von && d <= f.bis);
  const feiertagAm = (d) => F.feiertage.find((f) => f.datum === d);
  const freierTagAm = (d) => (F.freieTage || []).find((f) => (f.datum ? f.datum === d : d >= f.von && d <= f.bis));

  function istSchultagRoh(d) {
    const wt = wochentag(d);
    return wt >= 1 && wt <= 5 && !ferienAm(d) && !feiertagAm(d) && !freierTagAm(d);
  }
  function wocheHatSchule(mo) {
    for (let i = 0; i < 5; i++) if (istSchultagRoh(plusTage(mo, i))) return true;
    return false;
  }
  const istUnklar = (mo) => (F.unklareWochen || []).find((u) => u.ab === mo);

  // A- oder B-Woche. Ausgangspunkt ist immer der letzte bestätigte Eintrag.
  function abWoche(d) {
    const mo = montag(d);
    if (!wocheHatSchule(mo)) return null;
    const best = [...(F.wochenBestaetigt || [])].sort((a, b) => (a.ab < b.ab ? -1 : 1));
    if (!best.length) return null;
    const exakt = best.find((b) => b.ab === mo);
    if (exakt) return { woche: exakt.woche, bestaetigt: true, unklar: false };
    const kipp = (w) => (w === 'A' ? 'B' : 'A');
    let ref = [...best].reverse().find((b) => b.ab < mo);
    let unklar = false;
    if (ref) {
      let w = ref.woche;
      for (let m = plusTage(ref.ab, 7); m <= mo; m = plusTage(m, 7)) {
        if (wocheHatSchule(m)) {
          w = kipp(w);
          if (istUnklar(m)) unklar = true;
        }
      }
      return { woche: w, bestaetigt: false, unklar };
    }
    ref = best[0];
    let w = ref.woche;
    for (let m = plusTage(ref.ab, -7); m >= mo; m = plusTage(m, -7)) {
      if (wocheHatSchule(m)) w = kipp(w);
    }
    return { woche: w, bestaetigt: false, unklar: false };
  }

  function schulTag(d, ab) {
    const stunden = (S.tage[WT[wochentag(d)]] || []).filter((s) => !s.nurA || (ab && ab.woche === 'A'));
    if (!stunden.length) return null;
    const nr = stunden.map((s) => s.std);
    const beginn = min(S.stunden[Math.min(...nr)][0]);
    const ende = min(S.stunden[Math.max(...nr)][1]);
    const hin = S.schulweg.hin.find((h) => min(h.beginn) === beginn);
    const rueck = S.schulweg.rueck.find((r) => min(r.schluss) === ende) || S.schulweg.rueck.find((r) => min(r.schluss) >= ende);
    const bus = hin ? min(hin.bus) : beginn - 66;
    const zuhause = rueck ? min(rueck.zuhause) : ende + 60;
    return {
      stunden: stunden.map((s) => ({ ...s, name: S.faecher[s.fach] || s.fach, von: min(S.stunden[s.std][0]), bis: min(S.stunden[s.std][1]) })),
      beginn, ende, bus,
      aufstehen: hin && hin.aufstehen ? min(hin.aufstehen) : runden5(bus - 40),
      an: hin ? min(hin.an) : beginn - 30,
      rueckBus: rueck ? min(rueck.bus) : ende + 15,
      zuhause,
      amPC: zuhause + (S.schulweg.ankommenMin ?? 30),
    };
  }

  function tagInfo(d) {
    const wt = wochentag(d);
    const ferien = ferienAm(d), feiertag = feiertagAm(d), freiTag = freierTagAm(d);
    const schultag = istSchultagRoh(d);
    const ab = schultag ? abWoche(d) : null;
    const schule = schultag ? schulTag(d, ab) : null;
    return {
      datum: d, wt, wochenende: wt === 0 || wt === 6,
      ferien: ferien ? ferien.name : null,
      feiertag: feiertag ? feiertag.name : (freiTag ? freiTag.name || 'schulfrei' : null),
      schultag: !!schule, ab, schule,
    };
  }

  // ---------- Schlaf ----------
  function aufstehen(d) {
    const info = tagInfo(d);
    if (info.schule) return info.schule.aufstehen;
    return min(E.schlaf.freiTagAufstehen || '8:00');
  }
  // Licht aus am Abend von Tag d (kann nach Mitternacht liegen, dann > 1440).
  function lichtAus(d) {
    return 1440 + aufstehen(plusTage(d, 1)) - Math.round(E.schlaf.zielStunden * 60);
  }

  // ---------- Termine, Aufgaben, Routinen ----------
  const alleTermine = () => [...(daten.termine || []), ...(lokal.termine || [])];

  function nachId(listen) {
    const m = new Map();
    for (const l of listen) for (const x of l || []) if (!m.has(x.id)) m.set(x.id, x);
    return [...m.values()];
  }

  function klausurSitzungen(p) {
    const gesamt = p.lernMinuten || E.lernen.klausurStandardMin;
    const name = S.faecher[p.fach] || p.fach;
    return E.lernen.klausurVerteilung.map((v) => ({
      id: `${p.id}-t${v.tageVorher}`,
      titel: `Lernen: ${name}${p.thema ? ' · ' + p.thema : ''}`,
      unter: `Klausur ${datumKurz(p.datum)}`,
      art: 'lernen', fach: p.fach, gruppe: p.id,
      ab: plusTage(p.datum, -v.tageVorher), faellig: p.datum,
      dauer: Math.max(15, runden5(gesamt * v.anteil)),
      prioritaet: 1, ausKlausur: true,
    }));
  }

  function alleAufgaben() {
    const aufgaben = nachId([daten.aufgaben, lokal.aufgaben]).filter((a) => !a.erledigt && !erledigtLokal[a.id]);
    const pruefungen = nachId([daten.pruefungen, lokal.pruefungen]).filter((p) => !p.erledigt && !erledigtLokal[p.id]);
    return [...aufgaben, ...pruefungen.flatMap(klausurSitzungen)].filter((a) => !erledigtLokal[a.id]);
  }

  // Letzter Tag, an dem eine Aufgabe erledigt werden kann.
  function letzterTag(a) {
    if (!a.faellig) return null;
    return VOR_DEM_TAG.has(a.art) ? plusTage(a.faellig, -1) : a.faellig;
  }

  function routinenAm(d, info) {
    return (daten.routinen || []).filter((r) => {
      if (r.aktiv === false) return false;
      if (r.ab && d < r.ab) return false;
      if (r.bis && d > r.bis) return false;
      if (r.tage === 'alle') return true;
      if (r.tage === 'schultage') return info.schultag;
      if (r.tage === 'freietage') return !info.schultag;
      return Array.isArray(r.tage) && r.tage.includes(WT[info.wt]);
    });
  }

  // Nächste Stunde eines Fachs nach einem Datum (für Hausaufgaben ohne Datum).
  function naechsteStunde(fach, nach) {
    for (let i = 1; i <= 60; i++) {
      const d = plusTage(nach, i);
      const info = tagInfo(d);
      if (info.schule && info.schule.stunden.some((s) => s.fach === fach)) return d;
    }
    return null;
  }

  // ---------- Gerüst eines Tages: feste Blöcke und freie Fenster ----------
  function geruest(d) {
    const info = tagInfo(d);
    const auf = aufstehen(d);
    const licht = lichtAus(d);
    const bett = licht - E.schlaf.einschlafMin;
    const abend = bett - E.schlaf.bildschirmAusMin;
    const bloecke = [];
    const fix = (start, ende, art, titel, unter, extra = {}) => {
      if (ende > start) bloecke.push({ start, ende, art, titel, unter, typ: 'fix', ...extra });
    };
    let fenster = [];

    fix(0, auf, 'schlaf', 'Schlafen', `Aufstehen ${uhr(auf)}`);
    const morgenEnde = auf + E.tag.morgenMin;
    fix(auf, morgenEnde, 'routine', 'Aufstehen & Frühstück');

    let essenAbend = true, essenMittag = !info.schultag;
    if (info.schule) {
      const s = info.schule;
      const losgehen = s.bus - E.tag.zurHaltestelleMin;
      if (losgehen - morgenEnde > 0) fenster.push([morgenEnde, losgehen]);
      fix(losgehen, s.beginn, 'weg', `Bus ${uhr(s.bus)} zur Schule`, `an der Schule ca. ${uhr(s.an)}`);
      fix(s.beginn, s.ende, 'schule', 'Schule', s.stunden.filter((x, i, a) => i === 0 || a[i - 1].fach !== x.fach).map((x) => x.name).join(' · '), { stunden: s.stunden });
      fix(s.ende, s.zuhause, 'weg', `Bus ${uhr(s.rueckBus)} nach Hause`, `zuhause ca. ${uhr(s.zuhause)}`);
      fix(s.zuhause, s.amPC, 'essen', 'Ankommen & Essen');
      fenster.push([s.amPC, abend]);
      // Wer erst kurz vorher zuhause gegessen hat, bekommt kein zweites Abendessen.
      essenAbend = s.zuhause + 90 <= min(E.tag.abendessen.start);
    } else {
      fenster.push([morgenEnde, abend]);
    }
    fix(abend, bett, 'routine', 'Bildschirm aus · Abendroutine', 'Handy weg, Tasche packen, runterkommen');
    fix(bett, Math.min(licht, 1440), 'schlaf', 'Ins Bett', `Licht aus ${uhr(licht)}`);
    if (licht < 1440) fix(licht, 1440, 'schlaf', 'Schlafen', `Wecker ${uhr(aufstehen(plusTage(d, 1)))}`);

    const blocke = (a, b) => {
      fenster = fenster.flatMap(([s, e]) => {
        if (b <= s || a >= e) return [[s, e]];
        const r = [];
        if (a > s) r.push([s, a]);
        if (b < e) r.push([b, e]);
        return r;
      });
    };
    const inFenster = (a, b) => fenster.some(([s, e]) => a >= s && b <= e);
    if (essenMittag) {
      const a = min(E.tag.mittagessen.start), b = a + E.tag.mittagessen.dauer;
      if (inFenster(a, b)) { blocke(a, b); fix(a, b, 'essen', 'Mittagessen'); }
    }
    if (essenAbend) {
      const a = min(E.tag.abendessen.start), b = a + E.tag.abendessen.dauer;
      if (inFenster(a, b)) { blocke(a, b); fix(a, b, 'essen', 'Abendessen'); }
    }
    for (const t of alleTermine().filter((t) => t.datum === d)) {
      const a = min(t.von), b = min(t.bis);
      blocke(a, b);
      fix(a, b, 'termin', t.titel, t.notiz || '', { ref: t.id });
    }
    fenster = fenster.filter(([s, e]) => e - s >= 10);
    return { info, auf, licht, bett, abend, bloecke, fenster };
  }

  // ---------- Füllen ----------
  class Fueller {
    constructor(fenster) {
      this.f = fenster.map(([s, e]) => ({ s, e, pos: s }));
      this.serie = 0; this.letztesEnde = -1;
      this.pausen = [];
    }
    nimm(wunsch, minimum = Math.min(15, wunsch)) {
      for (const w of this.f) {
        let pos = w.pos;
        const anschluss = pos === this.letztesEnde;
        const pause = anschluss && this.serie >= E.pauseNachMin ? E.pauseMin : 0;
        const frei = w.e - pos - pause;
        if (frei < minimum) continue;
        if (pause) { this.pausen.push({ start: pos, ende: pos + pause, art: 'pause', titel: 'Pause', typ: 'fix' }); pos += pause; this.serie = 0; }
        const d = Math.min(wunsch, frei);
        this.serie = (anschluss && !pause ? this.serie : 0) + d;
        w.pos = pos + d; this.letztesEnde = w.pos;
        return { start: pos, ende: pos + d };
      }
      return null;
    }
    // Freizeit am Ende des letzten Fensters reservieren.
    reserviereEnde(minuten) {
      const w = this.f[this.f.length - 1];
      if (!w) return null;
      const r = Math.min(minuten, w.e - w.pos);
      if (r < 15) return null;
      w.e -= r;
      return { start: w.e, ende: w.e + r };
    }
    rest() { return this.f.filter((w) => w.e - w.pos >= 15).map((w) => ({ start: w.pos, ende: w.e })); }
  }

  const maxBlock = (art) => (art === 'business' ? E.business.maxBlock : art === 'privat' ? 60 : E.lernen.maxBlock);

  function bezeichnung(a) {
    if (a.art === 'hausaufgabe' && a.fach) return `${S.faecher[a.fach] || a.fach}: ${a.titel}`;
    return a.titel;
  }
  function unterzeile(a) {
    if (a.unter) return a.unter;
    if (!a.faellig) return a.notiz || '';
    return a.art === 'hausaufgabe' ? `für ${datumKurz(a.faellig)}` : `bis ${datumKurz(a.faellig)}`;
  }

  function fuelleTag(d, rest, aufgaben, opt = {}) {
    const g = geruest(d);
    const info = g.info;
    let fenster = g.fenster;
    if (opt.abMin != null) {
      fenster = fenster.map(([s, e]) => [Math.max(s, opt.abMin), e]).filter(([s, e]) => e - s >= 10);
    }
    const f = new Fueller(fenster);
    const geplant = [];
    const schul = info.schultag;
    const freieMin = fenster.reduce((s, [a, b]) => s + b - a, 0);
    const lang = freieMin >= (E.business.langerTagAbMin || 360);
    const bMin = schul ? (lang ? E.business.minSchultagLang : E.business.minSchultag) : E.business.minFreierTag;
    const bMax = schul ? (lang ? E.business.maxSchultagLang : E.business.maxSchultag) : E.business.maxFreierTag;
    let businessHeute = 0;
    const heuteProAufgabe = {};

    const fz = f.reserviereEnde(schul ? E.freizeit.minSchultag : E.freizeit.minFreierTag);

    function plane(a, maxHeute = Infinity, opts = {}) {
      let r = rest.get(a.id) ?? 0;
      let gemacht = 0;
      while (r > 0 && gemacht < maxHeute) {
        let wunsch = Math.min(r, maxBlock(a.art), maxHeute - gemacht);
        if (a.art === 'business' && !opts.ohneDeckel) wunsch = Math.min(wunsch, bMax - businessHeute);
        if (wunsch <= 0) break;
        const slot = f.nimm(wunsch);
        if (!slot) break;
        const dauer = slot.ende - slot.start;
        geplant.push({
          ...slot, art: a.art, titel: bezeichnung(a), unter: unterzeile(a),
          typ: 'aufgabe', ref: a.id, notiz: a.notiz || '', ueberfaellig: opts.ueberfaellig || false,
        });
        r -= dauer; gemacht += dauer;
        heuteProAufgabe[a.id] = (heuteProAufgabe[a.id] || 0) + dauer;
        if (a.art === 'business') businessHeute += dauer;
      }
      rest.set(a.id, r);
      return gemacht;
    }
    // Alle offenen Einheiten einer Klausur als einen Block planen (ein Haken, saubere 45-Minuten-Blöcke).
    function planeKlausur(einheiten, maxHeute) {
      const liste = einheiten.sort((a, b) => (a.ab < b.ab ? -1 : 1));
      const vorlage = liste[0];
      let gemacht = 0;
      while (gemacht < maxHeute) {
        const gesamt = liste.reduce((s, a) => s + (rest.get(a.id) ?? 0), 0);
        const wunsch = Math.min(gesamt, E.lernen.maxBlock, maxHeute - gemacht);
        if (wunsch <= 0) break;
        const slot = f.nimm(wunsch);
        if (!slot) break;
        let dauer = slot.ende - slot.start;
        geplant.push({ ...slot, art: 'lernen', titel: vorlage.titel, unter: vorlage.unter, typ: 'aufgabe', ref: vorlage.gruppe });
        gemacht += dauer;
        for (const a of liste) {
          const r = rest.get(a.id) ?? 0, t = Math.min(r, dauer);
          rest.set(a.id, r - t); dauer -= t;
          heuteProAufgabe[a.id] = (heuteProAufgabe[a.id] || 0) + t;
        }
      }
    }
    function planeRoutine(r) {
      // Kurze Routinen nicht zerstückeln: entweder ganz oder im nächsten passenden Fenster.
      const slot = f.nimm(r.dauer, r.dauer <= 30 ? r.dauer : 15);
      if (!slot) return;
      let unter = r.notiz || '';
      if (r.id === 'wiederholen' && info.schule) {
        unter = [...new Set(info.schule.stunden.map((s) => s.name))].join(', ');
      }
      if (r.id === 'social-media') unter = `Posten bis ${uhr(g.abend)} oder in TikTok planen`;
      geplant.push({ ...slot, art: r.art, titel: r.titel, unter, typ: 'routine', ref: r.id, notiz: r.notiz || '' });
      if (r.art === 'business') businessHeute += slot.ende - slot.start;
    }

    // Hausaufgaben und Klausur-Lernen nach der Stunde bzw. Klausur zu planen, bringt nichts mehr.
    const zuSpaet = (a) => VOR_DEM_TAG.has(a.art) && a.faellig && a.faellig <= d;
    const offen = aufgaben.filter((a) => (rest.get(a.id) ?? 0) > 0 && (!a.ab || a.ab <= d) && !zuSpaet(a));
    // Klausurphase: In den letzten Tagen vor einer Klausur kommt das Lernen vor allem anderen.
    const nahDran = (a) => a.ausKlausur && a.faellig > d && tageZwischen(d, a.faellig) <= (E.lernen.klausurphaseTage ?? 2);
    const klausurphase = offen.some(nahDran);
    const schulVorBusiness = (a) => (a.art === 'business' ? 1 : 0);
    const nachFrist = (a, b) => {
      const la = letzterTag(a) || '9999', lb = letzterTag(b) || '9999';
      if (la !== lb) return la < lb ? -1 : 1;
      if (schulVorBusiness(a) !== schulVorBusiness(b)) return schulVorBusiness(a) - schulVorBusiness(b);
      return (a.prioritaet || 2) - (b.prioritaet || 2);
    };
    const routinen = routinenAm(d, info);

    // 1. Was heute fertig werden muss (oder schon überfällig ist): erst Schule, dann (nach dem Klausur-Lernen) Business.
    const muss = offen.filter((a) => letzterTag(a) && letzterTag(a) <= d && !(klausurphase && nahDran(a))).sort(nachFrist);
    for (const a of muss.filter((a) => a.art !== 'business')) {
      plane(a, Infinity, { ueberfaellig: letzterTag(a) < d, ohneDeckel: true });
    }
    // 2. Klausur-Lerneinheiten: in der Klausurphase alles, was noch offen ist, sonst die für heute vorgesehenen.
    if (klausurphase) {
      const gruppen = {};
      for (const a of offen.filter(nahDran)) (gruppen[a.gruppe] = gruppen[a.gruppe] || []).push(a);
      for (const g of Object.values(gruppen).sort((x, y) => (x[0].faellig < y[0].faellig ? -1 : 1))) planeKlausur(g, E.lernen.klausurphaseMaxProTag ?? 240);
    }
    for (const a of offen.filter((a) => a.ausKlausur && a.ab === d)) plane(a);
    for (const a of muss.filter((a) => a.art === 'business')) {
      plane(a, Infinity, { ueberfaellig: letzterTag(a) < d, ohneDeckel: true });
    }
    // In der Klausurphase gilt: erst wenn das Lernen komplett verplant ist, kommen Routinen und Business dran.
    const lernenOffen = klausurphase && offen.some((a) => nahDran(a) && (rest.get(a.id) ?? 0) > 0);
    if (lernenOffen) routinen.length = 0;
    // 3. Feste Routinen außer Business (Wiederholen, Wochenplanung).
    for (const r of routinen.filter((r) => r.art !== 'business')) planeRoutine(r);
    // 4. Business-Minimum: erst die Routine, dann Aufgaben nach Frist.
    for (const r of routinen.filter((r) => r.art === 'business')) planeRoutine(r);
    const bMinHeute = klausurphase ? 0 : bMin;
    for (const a of offen.filter((a) => a.art === 'business').sort(nachFrist)) {
      if (businessHeute >= bMinHeute) break;
      plane(a, bMinHeute - businessHeute);
    }
    // 5. Schule und Privat nach Frist, mit Deckel pro Tag, damit Lernen verteilt bleibt.
    const schulisch = offen.filter((a) => a.art !== 'business').sort(nachFrist);
    for (let runde = 0; runde < 4; runde++) {
      let fortschritt = false;
      for (const a of schulisch) {
        const deckel = a.art === 'lernen' ? E.lernen.maxProFachUndTag : a.art === 'privat' ? 60 : 180;
        const frei = deckel - (heuteProAufgabe[a.id] || 0);
        if (frei > 0 && (rest.get(a.id) ?? 0) > 0 && plane(a, Math.min(frei, maxBlock(a.art))) > 0) fortschritt = true;
      }
      if (!fortschritt) break;
    }
    // 6. Restliche Zeit: mehr Business bis zum Deckel.
    for (const a of offen.filter((a) => a.art === 'business').sort(nachFrist)) {
      if (businessHeute >= bMax) break;
      plane(a);
    }

    // 7. Kein konkretes Business mehr offen, Minimum aber nicht erreicht: freier Business-Block.
    while (businessHeute < bMinHeute) {
      const slot = f.nimm(Math.min(E.business.maxBlock, bMinHeute - businessHeute));
      if (!slot) break;
      geplant.push({ ...slot, art: 'business', titel: 'Business-Block', unter: 'Akquise, Kundenprojekt oder nächster offener Punkt', typ: 'routine', ref: 'business-block' });
      businessHeute += slot.ende - slot.start;
    }

    const bloecke = [...g.bloecke, ...f.pausen, ...geplant];
    if (fz) bloecke.push({ ...fz, art: 'freizeit', titel: 'Freizeit', unter: 'Bewusst frei. Zählt genauso wie Arbeit.', typ: 'fix' });
    for (const r of f.rest()) bloecke.push({ ...r, art: 'frei', titel: 'Puffer', unter: 'Frei oder für Unerwartetes', typ: 'fix' });
    bloecke.sort((a, b) => a.start - b.start || a.ende - b.ende);
    for (const b of bloecke) b.key = `${d}|${b.ref || b.art}|${b.start}`;

    const hinweise = [];
    if (info.ab && info.ab.unklar) hinweise.push({ art: 'frage', text: `Ob diese Woche ${info.ab.woche} ist, ist unsicher (${(F.unklareWochen || []).map((u) => u.grund).join('; ')}). Bitte dem Manager bestätigen.` });
    if (info.ferien) hinweise.push({ art: 'info', text: `${info.ferien}: keine Schule.` });
    if (info.feiertag) hinweise.push({ art: 'info', text: `${info.feiertag}: keine Schule.` });
    for (const b of geplant.filter((b) => b.ueberfaellig)) hinweise.push({ art: 'warnung', text: `Überfällig: ${b.titel}` });
    if (klausurphase) {
      const k = [...new Set(offen.filter(nahDran).map((a) => a.unter))].join(', ');
      hinweise.push({ art: 'info', text: `Klausurphase (${k}): Lernen kommt zuerst, Business nur, wenn danach noch Zeit ist.` });
    }

    return { datum: d, info, auf: g.auf, licht: g.licht, bett: g.bett, abend: g.abend, bloecke, hinweise, businessHeute };
  }

  // ---------- Simulation über mehrere Tage ----------
  // Rest jeder Aufgabe = Dauer minus erledigte Minuten aus dem Protokoll vor dem Starttag.
  function simuliere(start, tage, opt = {}) {
    const aufgaben = alleAufgaben();
    const neu = opt.neuplanenAb != null;
    const rest = new Map();
    for (const a of aufgaben) {
      const done = log.filter((l) => l.ref === a.id && (l.datum < start || (neu && l.datum === start))).reduce((s, l) => s + l.minuten, 0);
      rest.set(a.id, Math.max(0, (a.dauer || 30) - done));
    }
    const zaehlt = (l) => l.datum < start || (neu && l.datum === start);
    const gruppen = {};
    for (const a of aufgaben.filter((a) => a.gruppe)) (gruppen[a.gruppe] = gruppen[a.gruppe] || []).push(a);
    for (const [g, liste] of Object.entries(gruppen)) {
      let erledigt = log.filter((l) => l.ref === g && zaehlt(l)).reduce((s, l) => s + l.minuten, 0);
      for (const a of liste.sort((x, y) => (x.ab < y.ab ? -1 : 1))) {
        const t = Math.min(rest.get(a.id), erledigt);
        rest.set(a.id, rest.get(a.id) - t); erledigt -= t;
      }
    }
    const plaene = {};
    for (let i = 0; i < tage; i++) {
      const d = plusTage(start, i);
      plaene[d] = fuelleTag(d, rest, aufgaben, i === 0 && neu ? { abMin: opt.neuplanenAb } : {});
    }
    const ende = plusTage(start, tage - 1);
    const warnungen = [];
    const ersterTermin = {};
    for (const d of Object.keys(plaene)) for (const b of plaene[d].bloecke) if (b.typ === 'aufgabe' && !ersterTermin[b.ref]) ersterTermin[b.ref] = { datum: d, start: b.start };
    for (const a of aufgaben) {
      const r = rest.get(a.id);
      const lt = letzterTag(a);
      if (r > 0 && lt && lt <= ende) {
        const text = VOR_DEM_TAG.has(a.art)
          ? `Passt nicht mehr vor ${datumKurz(a.faellig)}: ${bezeichnung(a)} (es fehlen ${r} min). Pause oder Freizeit dafür nutzen, oder dem Manager sagen, was weichen kann.`
          : `Passt nicht mehr bis ${datumKurz(lt)}: ${bezeichnung(a)} (es fehlen ${r} min). Sag dem Manager, was weichen kann.`;
        warnungen.push({ art: 'warnung', ref: a.id, text });
      }
    }
    return { start, plaene, warnungen, ersterTermin, aufgaben };
  }

  return { tagInfo, abWoche, aufstehen, lichtAus, geruest, simuliere, naechsteStunde, alleAufgaben, letzterTag, bezeichnung };
}

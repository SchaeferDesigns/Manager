import { I } from './icons.js';
import * as Z from './zeit.js';
import { erstellePlaner, ARTEN } from './planer.js';
import { ladeDaten, ladeLokal, speichereLokal, leereLokal, tiefMischen, neueId } from './speicher.js';
import { erstelleChat, brueckeStatus, brueckeBekannt, BRUECKE } from './chat.js';

const TAGE_VORAUS = 28;
const st = { view: 'heute', tag: Z.heute(), daten: null, lokal: ladeLokal(), planer: null, sim: null, heute: Z.heute(), bruecke: null, chat: null };
const $main = document.getElementById('main');
const $nav = document.getElementById('nav');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Rechnen ----------
function neuBerechnen() {
  st.heute = Z.heute();
  const d = st.daten;
  const daten = { ...d, einstellungen: tiefMischen(d.einstellungen, st.lokal.einstellungen) };
  st.planer = erstellePlaner(daten, st.lokal);
  st.E = daten.einstellungen;
  const ab = st.lokal.neuplanen?.[st.heute];
  st.sim = st.planer.simuliere(st.heute, TAGE_VORAUS, ab != null ? { neuplanenAb: ab } : {});
}

function planFuer(d) {
  let plan = st.sim.plaene[d];
  if (!plan) {
    if (d < st.heute) {
      const g = st.planer.geruest(d);
      plan = { datum: d, info: g.info, auf: g.auf, licht: g.licht, bett: g.bett, abend: g.abend, bloecke: g.bloecke.map((b) => ({ ...b, key: `${d}|${b.art}|${b.start}` })), hinweise: [], vergangen: true };
    } else {
      plan = st.planer.simuliere(d, 1).plaene[d];
    }
  }
  // Erledigtes aus dem Protokoll zeigen, das im aktuellen Plan nicht (mehr) vorkommt.
  const keys = new Set(plan.bloecke.map((b) => b.key));
  const extra = st.lokal.log.filter((l) => l.datum === d && !keys.has(l.id)).map((l) => ({ start: l.start, ende: l.ende, art: l.art, titel: l.titel, unter: 'erledigt', typ: 'aufgabe', key: l.id, ref: l.ref }));
  if (extra.length) plan = { ...plan, bloecke: [...plan.bloecke, ...extra].sort((a, b) => a.start - b.start) };
  return plan;
}

const istErledigt = (key) => st.lokal.log.some((l) => l.id === key);
function speichern() { speichereLokal(st.lokal); neuBerechnen(); render(); }
// Neues kam dazu: den Rest von heute ab jetzt neu planen, damit nichts in der Vergangenheit landet.
function abJetztPlanen() { st.lokal.neuplanen = { [Z.heute()]: Z.runden5(Z.jetztMin()) }; }
// Haben sich die Daten vom Manager geändert, seit die App sie zuletzt gesehen hat?
function datenGeaendert() {
  const d = st.daten;
  const sig = JSON.stringify([d.aufgaben, d.pruefungen, d.termine, d.routinen, d.einstellungen]);
  let h = 0;
  for (let i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) | 0;
  const alt = st.lokal.signatur;
  st.lokal.signatur = h;
  speichereLokal(st.lokal);
  return alt != null && alt !== h;
}

function toast(text) {
  const t = document.getElementById('toast');
  t.innerHTML = `${I('check')}<span>${esc(text)}</span>`;
  t.classList.add('zeigen');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('zeigen'), 2400);
}

// Läuft die Brücke, kommen die Daten frisch aus dem Projektordner, sonst vom Server.
async function datenHolen() {
  st.bruecke = brueckeBekannt() ? await brueckeStatus(800) : null;
  if (st.bruecke) { try { return await ladeDaten(BRUECKE); } catch { /* Brücke zu alt oder weg */ } }
  return ladeDaten();
}
async function neuLaden(meldung) {
  try {
    st.daten = await datenHolen();
    if (datenGeaendert()) { abJetztPlanen(); speichereLokal(st.lokal); if (meldung) toast(meldung); }
    neuBerechnen(); render();
  } catch { /* offline: alter Stand bleibt */ }
}

// ---------- Navigation ----------
const NAV = [
  ['heute', 'Tag', 'sun'],
  ['woche', 'Woche', 'week'],
  ['aufgaben', 'Aufgaben', 'list'],
  ['schlaf', 'Schlaf', 'moon'],
  ['manager', 'Manager', 'sliders'],
];
function renderNav() {
  $nav.innerHTML = `
    <div class="marke"><i></i><span>Manager</span></div>
    ${NAV.map(([id, name, ic]) => `<button class="nav-btn ${st.view === id ? 'aktiv' : ''}" data-act="view" data-view="${id}">${I(ic)}<span>${name}</span></button>`).join('')}
    <div class="nav-fuss">Daten: ${esc(st.daten?.einstellungen?.stand || '')}</div>`;
}

// ---------- Bausteine ----------
function abChip(info) {
  if (!info.ab) return '';
  const t = info.ab.unklar ? `${info.ab.woche}-Woche?` : `${info.ab.woche}-Woche`;
  return `<span class="chip ${info.ab.unklar ? 'chip-warn' : ''}" title="${info.ab.bestaetigt ? 'bestätigt' : 'berechnet'}">${t}</span>`;
}
function tagArt(info) {
  if (info.ferien) return `<span class="chip">${esc(info.ferien)}</span>`;
  if (info.feiertag) return `<span class="chip">${esc(info.feiertag)}</span>`;
  if (info.schultag) return `<span class="chip">Schultag</span>`;
  return `<span class="chip">Wochenende</span>`;
}
function hinweisBox(h) {
  const ic = h.art === 'warnung' ? 'alert' : h.art === 'frage' ? 'help' : 'info';
  return `<div class="hinweis h-${h.art}">${I(ic)}<span>${esc(h.text)}</span></div>`;
}

function blockZeile(b, d, jetzt) {
  const art = ARTEN[b.art] || ARTEN.frei;
  const checkbar = b.typ === 'aufgabe' || b.typ === 'routine';
  const fertig = checkbar && istErledigt(b.key);
  const aktiv = jetzt != null && b.start <= jetzt && jetzt < b.ende;
  const vorbei = jetzt != null && b.ende <= jetzt;
  const start = b.art === 'schlaf' && b.start === 0 ? '' : Z.uhr(b.start);
  const ende = b.ende >= 1440 ? '0:00' : Z.uhr(b.ende);
  let extra = '';
  if (b.stunden) {
    // Doppelstunden zusammenfassen: "5.–6. Bildende Kunst 200"
    const gruppen = [];
    for (const x of b.stunden) {
      const g = gruppen[gruppen.length - 1];
      if (g && g.fach === x.fach && g.bis === x.std - 1) g.bis = x.std; else gruppen.push({ ...x, bis: x.std });
    }
    extra = `<div class="stunden">${gruppen.map((s) => `<span>${s.std}.${s.bis !== s.std ? '–' + s.bis + '.' : ''} ${esc(s.name)}${s.nurA ? ' (A)' : ''} <em>${esc(s.raum || '')}</em></span>`).join('')}</div>`;
  } else if (b.notiz && b.notiz !== b.unter) {
    extra = `<div class="notiz">${esc(b.notiz)}</div>`;
  }
  return `
    <div class="blk a-${b.art} ${fertig ? 'fertig' : ''} ${aktiv ? 'jetzt' : ''} ${vorbei && !aktiv ? 'vorbei' : ''} ${b.ende - b.start <= 15 && !checkbar ? 'klein' : ''}">
      <div class="zeit"><b>${start || 'bis'}</b><span>${start ? ende : Z.uhr(b.ende)}</span></div>
      <div class="punkt">${I(art.icon)}</div>
      <div class="inhalt">
        <div class="titel">${esc(b.titel)} ${b.ueberfaellig ? '<span class="chip chip-warn">überfällig</span>' : ''}</div>
        ${b.unter ? `<div class="unter">${esc(b.unter)}</div>` : ''}
        ${extra}
      </div>
      <div class="dauer">${Z.dauer(b.ende - b.start)}</div>
      ${checkbar ? `<button class="haken ${fertig ? 'an' : ''}" data-act="haken" data-key="${esc(b.key)}" data-datum="${d}" title="${fertig ? 'Als offen markieren' : 'Erledigt'}" aria-label="Erledigt">${I('check')}</button>` : '<span class="haken-platz"></span>'}
    </div>`;
}

function summen(plan) {
  const s = {};
  for (const b of plan.bloecke) {
    const k = b.art === 'hausaufgabe' ? 'lernen' : b.art;
    s[k] = (s[k] || 0) + (Math.min(b.ende, 1440) - b.start);
  }
  return s;
}

// ---------- Tageslicht: die Farbe der App folgt dem eigenen Tag ----------
function phase() {
  const p = st.sim?.plaene[st.heute];
  if (!p) return 'tag';
  const j = Z.jetztMin();
  if (j < p.auf || j >= p.licht) return 'nacht';
  if (j >= p.abend - 90) return 'abend';
  if (j < p.auf + 150) return 'morgen';
  return 'tag';
}

// ---------- Ansicht: Tag ----------
const kurz = (t) => String(t || '').replace(/^Lernen: /, '').replace(' · ', ' ');
const tok = (art, inhalt, icon) => `<span class="tok a-${art}">${icon ? I(icon) : '<i></i>'}${inhalt}</span>`;
const zuTun = (b) => (b.typ === 'aufgabe' || b.typ === 'routine' || b.art === 'termin') && !['frei', 'pause', 'essen', 'schlaf'].includes(b.art);

// Der Tag in einem Satz, mit den wichtigen Dingen als farbige Marken.
// Satzbau: nach einer Marke folgt immer ein Wort, nie direkt ein Satzzeichen.
function tagesSatz(plan, d, istHeute, jetzt) {
  // Geschütztes Leerzeichen: "Uhr" bleibt immer in derselben Zeile wie die Marke davor.
  const uhr = (art, m, icon) => `${tok(art, Z.uhr(m), icon)}&nbsp;Uhr`;
  const licht = `Um ${uhr('schlaf', plan.licht, 'moon')} ist Licht aus.`;
  const s = summen(plan);
  if (!istHeute) {
    const schule = plan.bloecke.find((b) => b.art === 'schule');
    const teile = [schule ? `Schule bis ${uhr('schule', schule.ende, 'school')}` : 'Kein Unterricht'];
    if (s.lernen) teile.push(`${tok('lernen', Z.dauer(s.lernen), 'book')}&nbsp;Lernen`);
    if (s.business) teile.push(`${tok('business', Z.dauer(s.business), 'briefcase')}&nbsp;Business`);
    const liste = teile.length > 1 ? `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}` : teile[0];
    return `${liste}. Aufstehen um ${uhr('schlaf', plan.auf, 'alarm')}, Licht aus um ${uhr('schlaf', plan.licht, 'moon')}.`;
  }
  if (jetzt < plan.auf) return `Eigentlich schläfst du noch. Der Wecker klingelt um ${uhr('schlaf', plan.auf, 'alarm')}.`;
  if (jetzt >= plan.licht) return `Eigentlich ist schon Licht aus. Schlaf jetzt, der Wecker klingelt um ${uhr('schlaf', st.planer.aufstehen(Z.plusTage(d, 1)), 'alarm')}.`;
  if (jetzt >= plan.abend) return `Bildschirm aus. ${licht} Morgen klingelt der Wecker um ${uhr('schlaf', st.planer.aufstehen(Z.plusTage(d, 1)), 'alarm')}.`;
  const h = new Date().getHours();
  const gruss = h < 11 ? 'Guten Morgen.' : h < 17 ? 'Hey.' : 'Guten Abend.';
  const cur = plan.bloecke.find((b) => b.start <= jetzt && jetzt < b.ende);
  const gruppen = [];
  for (const b of plan.bloecke.filter((x) => x.ende > jetzt && zuTun(x) && !istErledigt(x.key))) {
    const k = `${b.art}|${kurz(b.titel)}`;
    const g = gruppen.find((x) => x.k === k);
    if (g) g.n++; else gruppen.push({ k, art: b.art, titel: kurz(b.titel), n: 1 });
  }
  const marken = gruppen.slice(0, 2).map((g) => tok(g.art, `${g.n > 1 ? g.n + '× ' : ''}${esc(g.titel)}`, ARTEN[g.art]?.icon));
  const mehr = gruppen.length - 2;
  const mehrzahl = gruppen.length > 1 || gruppen[0]?.n > 1;
  const lichtTeil = `um ${uhr('schlaf', plan.licht, 'moon')} ist Licht aus.`;
  const schule = cur?.art === 'schule' ? ` Bis ${uhr('schule', cur.ende, 'school')} ist Schule.` : '';
  const liste = `${marken.join(' und ')}${mehr > 0 ? ` plus ${mehr} weitere` : ''}`;
  const rest = marken.length
    ? (schule ? `Danach ${mehrzahl ? 'sind' : 'ist'} ${liste} dran, ${lichtTeil}` : `${liste} ${mehrzahl ? 'sind' : 'ist'} noch offen, ${lichtTeil}`)
    : `Für heute ist nichts mehr offen, ${lichtTeil}`;
  return `${gruss}${schule} ${rest}`;
}

function wochenStreifen(d) {
  const mo = Z.montag(d);
  const klausuren = [...(st.daten.pruefungen || []), ...st.lokal.pruefungen].filter((k) => !k.erledigt && !st.lokal.erledigt[k.id]);
  return `<nav class="streifen" aria-label="Tage dieser Woche">${Array.from({ length: 7 }, (_, i) => {
    const t = Z.plusTage(mo, i);
    const p = planFuer(t);
    const ch = p.bloecke.filter((b) => b.typ === 'aufgabe' || b.typ === 'routine');
    const anteil = ch.length ? ch.filter((b) => istErledigt(b.key)).length / ch.length : 0;
    const klausur = klausuren.find((k) => k.datum === t);
    return `
      <button class="s-tag ${t === d ? 'gewaehlt' : ''} ${t === st.heute ? 'ist-heute' : ''} ${t < st.heute ? 'war' : ''}" data-act="gehe-tag" data-datum="${t}" aria-label="${Z.datumLang(t)}${klausur ? ', Klausur' : ''}">
        <span>${Z.wtKurz(t)}</span>
        <span class="s-ring">
          <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" class="r0"/>${anteil ? `<circle cx="20" cy="20" r="17" class="r1" pathLength="100" stroke-dasharray="${Math.round(anteil * 100)} 100"/>` : ''}</svg>
          <b>${Z.vonIso(t).getDate()}</b>
        </span>
        ${klausur ? `<i class="k-punkt" title="Klausur ${esc(st.daten.stundenplan.faecher[klausur.fach] || klausur.fach)}"></i>` : '<i></i>'}
      </button>`;
  }).join('')}</nav>`;
}

const restZeit = (m) => (m = Math.max(1, Math.round(m)), m < 60 ? `<b>${m}</b> min` : `<b>${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}</b> Std.`);

function viewHeute() {
  const d = st.tag;
  const plan = planFuer(d);
  const info = plan.info;
  const istHeute = d === st.heute;
  const jetzt = istHeute ? Z.jetztMin() : null;
  const titel = istHeute ? 'Heute' : d === Z.plusTage(st.heute, 1) ? 'Morgen' : d === Z.plusTage(st.heute, -1) ? 'Gestern' : Z.datumLang(d).split(',')[0];
  const morgenAuf = st.planer.aufstehen(Z.plusTage(d, 1));

  let jetztKarte = '';
  if (istHeute) {
    const bl = plan.bloecke;
    const cur = bl.find((b) => b.start <= jetzt && jetzt < b.ende);
    const next = bl.find((b) => b.start > jetzt && b.art !== 'frei' && b.art !== 'pause');
    if (cur && cur.art !== 'schlaf') {
      const anteil = Math.min(1, (jetzt - cur.start) / (cur.ende - cur.start));
      const checkbar = cur.typ === 'aufgabe' || cur.typ === 'routine';
      jetztKarte = `
        <section class="jetzt a-${cur.art}">
          <div class="jetzt-oben">
            <span class="live"></span><span>Jetzt bis ${Z.uhr(cur.ende)}</span>
            <span class="jetzt-rest">noch ${restZeit(cur.ende - jetzt)}</span>
          </div>
          <div class="jetzt-titel">${esc(cur.titel)}</div>
          ${cur.unter ? `<div class="jetzt-unter">${esc(cur.unter)}</div>` : ''}
          <div class="balken" role="progressbar" aria-valuenow="${Math.round(anteil * 100)}" aria-valuemin="0" aria-valuemax="100" aria-label="Fortschritt"><i style="width:${(anteil * 100).toFixed(1)}%"></i></div>
          <div class="jetzt-unten">
            ${next ? `<span class="danach">Danach ${Z.uhr(next.start)}<b>${esc(next.titel)}</b></span>` : '<span></span>'}
            ${checkbar ? `<button class="knopf hell" data-act="haken" data-key="${esc(cur.key)}" data-datum="${d}">${I('check')} ${istErledigt(cur.key) ? 'Erledigt' : 'Fertig'}</button>` : ''}
          </div>
        </section>`;
    }
  }

  const bisAus = istHeute ? plan.abend - jetzt : null;
  const nacht = [['smile', 'Bildschirm aus', plan.abend], ['bed', 'Ins Bett', plan.bett], ['moon', 'Licht aus', plan.licht], ['alarm', 'Wecker', morgenAuf]];
  const nachtKarte = `
    <section class="karte nacht-karte">
      <h3>${istHeute ? 'Heute Nacht' : 'Die Nacht danach'}</h3>
      <ol class="leiter">${nacht.map(([ic, n, m]) => `<li>${I(ic)}<span>${n}</span><b>${Z.uhr(m)}</b></li>`).join('')}</ol>
      <p class="nacht-fuss">${st.E.schlaf.zielStunden} Stunden Schlaf${bisAus != null && bisAus > 0 ? `. Bildschirm aus in ${Z.dauer(bisAus)}` : ''}.</p>
    </section>`;

  const hinweise = [...plan.hinweise, ...(istHeute ? st.sim.warnungen : [])];
  const s = summen(plan);
  const band = plan.bloecke.filter((b) => b.art !== 'pause').map((b) => {
    const a = Math.max(0, b.start), e = Math.min(1440, b.ende);
    return e > a ? `<i class="a-${b.art}" style="left:${(a / 14.4).toFixed(2)}%;width:${((e - a) / 14.4).toFixed(2)}%" title="${Z.uhr(a)} bis ${Z.uhr(e)}: ${esc(b.titel)}"></i>` : '';
  }).join('');
  const legende = [['schule', 'Schule'], ['lernen', 'Lernen'], ['business', 'Business'], ['freizeit', 'Freizeit'], ['frei', 'Puffer']]
    .filter(([k]) => s[k]).map(([k, n]) => `<div class="stat a-${k}"><i></i><span>${n}</span><b>${Z.dauer(s[k])}</b></div>`).join('');

  return `
    <header class="tag-kopf">
      <div class="tag-meta">
        <b>${titel}</b><span>${Z.datumLang(d).split(', ')[1]}</span>${tagArt(info)}${abChip(info)}
      </div>
      <div class="tagnav">
        <button class="ib" data-act="tag" data-schritt="-1" aria-label="Tag zurück">${I('left')}</button>
        <button class="knopf klein ${istHeute ? 'aus' : ''}" data-act="heute">Heute</button>
        <button class="ib" data-act="tag" data-schritt="1" aria-label="Tag vor">${I('right')}</button>
      </div>
    </header>
    <h1 class="satz">${tagesSatz(plan, d, istHeute, jetzt)}</h1>
    ${wochenStreifen(d)}
    <div class="spalten">
      <div class="haupt">
        ${jetztKarte}
        ${hinweise.map(hinweisBox).join('')}
        ${plan.vergangen ? '<div class="hinweis h-info">' + I('info') + '<span>Vergangener Tag: nur feste Zeiten und Erledigtes.</span></div>' : ''}
        <section class="zeitleiste">${plan.bloecke.map((b) => blockZeile(b, d, jetzt)).join('')}</section>
        ${istHeute ? `<div class="unten-knoepfe"><button class="knopf" data-act="neuplanen">${I('refresh')} Rest des Tages ab jetzt neu planen</button>${st.lokal.neuplanen?.[st.heute] != null ? `<button class="knopf leise" data-act="neuplanen-weg">${I('x')} Neuplanung aufheben</button>` : ''}</div>` : ''}
      </div>
      <aside class="seite">
        ${nachtKarte}
        <section class="karte">
          <h3>Der Tag in Farben</h3>
          <div class="band">${band}${istHeute ? `<em style="left:${(jetzt / 14.4).toFixed(2)}%"></em>` : ''}</div>
          <div class="band-achse"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
          <div class="stats">${legende}</div>
        </section>
        <section class="karte leise-karte">
          <h3>Etwas ändert sich?</h3>
          <p>Sag es dem Manager, zum Beispiel: „Ich habe Mathe-Hausaufgaben bis Donnerstag, ca. 40 Minuten.“ Der Plan rechnet dann neu.</p>
          <button class="knopf" data-act="chat">${I('message')} Manager fragen</button>
        </section>
      </aside>
    </div>`;
}

// ---------- Ansicht: Woche ----------
function viewWoche() {
  const mo = Z.montag(st.tag);
  const tage = Array.from({ length: 7 }, (_, i) => Z.plusTage(mo, i));
  const VON = 5 * 60, BIS = 24 * 60, PX = 0.75;
  const stunden = [];
  for (let h = 6; h < 24; h += 2) stunden.push(`<div class="w-std" style="top:${(h * 60 - VON) * PX}px">${h}:00</div>`);
  const jetzt = Z.jetztMin();
  const spalten = tage.map((d) => {
    const p = planFuer(d);
    const bl = p.bloecke.filter((b) => b.ende > VON && b.art !== 'pause').map((b) => {
      const top = (Math.max(b.start, VON) - VON) * PX;
      const h = (Math.min(b.ende, BIS) - Math.max(b.start, VON)) * PX;
      const fertig = (b.typ === 'aufgabe' || b.typ === 'routine') && istErledigt(b.key);
      return `<div class="w-blk a-${b.art} ${fertig ? 'fertig' : ''}" style="top:${top}px;height:${Math.max(h - 2, 3)}px" title="${Z.uhr(b.start)}–${Z.uhr(b.ende)} ${esc(b.titel)}">${h >= 22 ? `<span>${esc(b.titel)}</span>` : ''}${h >= 38 ? `<em>${Z.uhr(b.start)}</em>` : ''}</div>`;
    }).join('');
    const linie = d === st.heute && jetzt > VON ? `<div class="w-jetzt" style="top:${(jetzt - VON) * PX}px"></div>` : '';
    return `
      <div class="w-tag ${d === st.heute ? 'ist-heute' : ''}">
        <button class="w-kopf" data-act="gehe-tag" data-datum="${d}">
          <b>${Z.wtKurz(d)} ${Z.vonIso(d).getDate()}.</b>
          <span>${p.info.ab ? p.info.ab.woche + (p.info.ab.unklar ? '?' : '') : p.info.ferien ? 'Ferien' : p.info.feiertag ? 'frei' : ''}</span>
        </button>
        <div class="w-raster" style="height:${(BIS - VON) * PX}px" data-act="gehe-tag" data-datum="${d}">${bl}${linie}</div>
      </div>`;
  }).join('');
  const bsum = tage.reduce((s, d) => s + (summen(planFuer(d)).business || 0), 0);
  const lsum = tage.reduce((s, d) => s + (summen(planFuer(d)).lernen || 0), 0);
  const schlafSchnitt = tage.reduce((s, d) => s + (1440 - (planFuer(d).licht) + st.planer.aufstehen(Z.plusTage(d, 1))), 0) / 7;
  return `
    <header class="kopf">
      <div>
        <div class="ueber">${Z.datumKurz(mo)} bis ${Z.datumKurz(tage[6])}</div>
        <h1>Woche</h1>
        <div class="chips"><span class="chip a-business-chip">${I('briefcase')} Business ${Z.dauer(bsum)}</span><span class="chip">${I('book')} Lernen ${Z.dauer(lsum)}</span><span class="chip">${I('moon')} Ø Schlaf ${Z.dauer(schlafSchnitt)}</span></div>
      </div>
      <div class="tagnav">
        <button class="ib" data-act="tag" data-schritt="-7" aria-label="Woche zurück">${I('left')}</button>
        <button class="knopf klein" data-act="heute">Diese Woche</button>
        <button class="ib" data-act="tag" data-schritt="7" aria-label="Woche vor">${I('right')}</button>
      </div>
    </header>
    <div class="woche">
      <div class="w-achse" style="height:${(BIS - VON) * PX}px">${stunden.join('')}</div>
      <div class="w-tage">${spalten}</div>
    </div>
    <div class="legende">${['schule', 'weg', 'lernen', 'hausaufgabe', 'business', 'privat', 'freizeit', 'essen', 'schlaf', 'termin'].map((a) => `<span class="a-${a}"><i></i>${ARTEN[a].name}</span>`).join('')}</div>`;
}

// ---------- Ansicht: Aufgaben ----------
function faecherOptionen(sel = '') {
  const f = st.daten.stundenplan.faecher;
  return `<option value="">kein Fach</option>` + Object.entries(f).map(([k, n]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
}

function viewAufgaben() {
  const p = st.planer;
  const repo = new Set([...(st.daten.aufgaben || []), ...(st.daten.pruefungen || [])].map((a) => a.id));
  const alle = [...(st.daten.aufgaben || []), ...st.lokal.aufgaben.filter((a) => !repo.has(a.id))];
  const offen = alle.filter((a) => !a.erledigt && !st.lokal.erledigt[a.id]);
  const fertig = alle.filter((a) => a.erledigt || st.lokal.erledigt[a.id]);
  const klausuren = [...(st.daten.pruefungen || []), ...st.lokal.pruefungen.filter((a) => !repo.has(a.id))].sort((a, b) => (a.datum < b.datum ? -1 : 1));
  const warnRef = new Set(st.sim.warnungen.map((w) => w.ref));

  const zeile = (a) => {
    const t = st.sim.ersterTermin[a.id];
    const lokal = !repo.has(a.id);
    const geplant = t ? `${I('calendar')} ${Z.datumKurz(t.datum)} ${Z.uhr(t.start)}` : '';
    return `
      <div class="a-zeile a-${a.art} ${warnRef.has(a.id) ? 'warn' : ''}">
        <button class="haken" data-act="erledigt" data-id="${esc(a.id)}" aria-label="Erledigt">${I('check')}</button>
        <div class="inhalt">
          <div class="titel">${esc(p.bezeichnung(a))}</div>
          <div class="unter">${ARTEN[a.art]?.name || a.art}${a.faellig ? ` · ${a.art === 'hausaufgabe' ? 'für' : 'bis'} ${Z.datumKurz(a.faellig)}` : ''} · ${Z.dauer(a.dauer || 30)}${a.prioritaet === 1 ? ' · wichtig' : ''}</div>
          ${a.notiz ? `<div class="notiz">${esc(a.notiz)}</div>` : ''}
        </div>
        <div class="geplant">${warnRef.has(a.id) ? `<span class="chip chip-warn">${I('alert')} passt nicht</span>` : geplant || '<span class="leise">nicht geplant</span>'}</div>
        ${lokal ? `<button class="ib leise" data-act="loeschen" data-liste="aufgaben" data-id="${esc(a.id)}" aria-label="Löschen">${I('trash')}</button>` : '<span class="ib-platz"></span>'}
      </div>`;
  };
  const gruppen = ['hausaufgabe', 'lernen', 'business', 'privat'].map((art) => {
    const l = offen.filter((a) => a.art === art).sort((a, b) => (a.faellig || '9') < (b.faellig || '9') ? -1 : 1);
    return l.length ? `<h3 class="gruppe">${I(ARTEN[art].icon)} ${ARTEN[art].name} <span>${l.length}</span></h3>${l.map(zeile).join('')}` : '';
  }).join('');

  const kZeile = (k) => {
    const lokal = !repo.has(k.id);
    const tage = Z.tageZwischen(st.heute, k.datum);
    const erl = k.erledigt || st.lokal.erledigt[k.id];
    return `
      <div class="a-zeile a-lernen ${erl ? 'fertig' : ''}">
        <span class="k-tage"><b>${tage < 0 ? '–' : tage}</b><span>${tage === 1 ? 'Tag' : 'Tage'}</span></span>
        <div class="inhalt">
          <div class="titel">${esc(st.daten.stundenplan.faecher[k.fach] || k.fach)}${k.thema ? ' · ' + esc(k.thema) : ''}</div>
          <div class="unter">Klausur ${Z.datumLang(k.datum)} · ${Z.dauer(k.lernMinuten || st.E.lernen.klausurStandardMin)} Lernen, verteilt auf 7 Tage</div>
        </div>
        <button class="ib leise" data-act="erledigt" data-id="${esc(k.id)}" aria-label="Erledigt">${I('check')}</button>
        ${lokal ? `<button class="ib leise" data-act="loeschen" data-liste="pruefungen" data-id="${esc(k.id)}" aria-label="Löschen">${I('trash')}</button>` : '<span class="ib-platz"></span>'}
      </div>`;
  };

  return `
    <header class="kopf"><div><div class="ueber">Alles, was der Plan verteilt</div><h1>Aufgaben</h1></div></header>
    <div class="spalten">
      <div class="haupt">
        ${st.sim.warnungen.map(hinweisBox).join('')}
        <section class="karte">
          ${gruppen || '<p class="leise">Keine offenen Aufgaben. Neue Hausaufgaben rechts eintragen oder dem Manager sagen.</p>'}
        </section>
        <section class="karte">
          <h3 class="gruppe">${I('school')} Klausuren <span>${klausuren.length}</span></h3>
          ${klausuren.length ? klausuren.map(kZeile).join('') : '<p class="leise">Keine Klausuren eingetragen. Termine bitte eintragen, dann verteilt der Plan das Lernen automatisch.</p>'}
        </section>
        ${fertig.length ? `<details class="karte"><summary>${fertig.length} erledigt</summary>${fertig.map((a) => `<div class="a-zeile fertig"><button class="haken an" data-act="erledigt" data-id="${esc(a.id)}">${I('check')}</button><div class="inhalt"><div class="titel">${esc(p.bezeichnung(a))}</div></div></div>`).join('')}</details>` : ''}
      </div>
      <aside class="seite">
        <form class="karte formular" data-form="aufgabe">
          <h3>${I('plus')} Neue Aufgabe</h3>
          <label>Was<input name="titel" required placeholder="z. B. Arbeitsblatt S. 42"></label>
          <div class="zwei">
            <label>Art<select name="art"><option value="hausaufgabe">Hausaufgabe</option><option value="lernen">Lernen</option><option value="business">Business</option><option value="privat">Privat</option></select></label>
            <label>Fach<select name="fach">${faecherOptionen()}</select></label>
          </div>
          <div class="zwei">
            <label>Fällig<input name="faellig" type="date"></label>
            <label>Dauer (min)<input name="dauer" type="number" min="5" step="5" value="30"></label>
          </div>
          <label>Wichtigkeit<select name="prioritaet"><option value="2">normal</option><option value="1">wichtig</option><option value="3">kann warten</option></select></label>
          <p class="klein-text">Hausaufgabe ohne Datum: fällig zur nächsten Stunde des Fachs.</p>
          <button class="knopf voll" type="submit">${I('plus')} Hinzufügen</button>
        </form>
        <form class="karte formular" data-form="klausur">
          <h3>${I('school')} Neue Klausur</h3>
          <div class="zwei">
            <label>Fach<select name="fach" required>${faecherOptionen()}</select></label>
            <label>Datum<input name="datum" type="date" required></label>
          </div>
          <label>Thema<input name="thema" placeholder="optional"></label>
          <label>Lernzeit gesamt (min)<input name="lernMinuten" type="number" min="30" step="15" value="${st.E.lernen.klausurStandardMin}"></label>
          <button class="knopf voll" type="submit">${I('plus')} Klausur eintragen</button>
        </form>
      </aside>
    </div>`;
}

// ---------- Ansicht: Schlaf ----------
const schlafDauer = (e) => (e.bett && e.auf ? (Z.min(e.auf) - Z.min(e.bett) + 1440) % 1440 : null);

function viewSchlaf() {
  const log = [...st.lokal.schlaf].sort((a, b) => (a.datum < b.datum ? 1 : -1));
  const ziel = st.E.schlaf.zielStunden * 60;
  const tage = Array.from({ length: 14 }, (_, i) => Z.plusTage(st.heute, i - 13));
  const W = 560, H = 160, bw = W / 14;
  const maxH = 11 * 60;
  const bars = tage.map((d, i) => {
    const e = st.lokal.schlaf.find((x) => x.datum === d);
    const m = e ? schlafDauer(e) : null;
    const h = m ? (m / maxH) * H : 0;
    return `${m ? `<rect x="${i * bw + 6}" y="${H - h}" width="${bw - 12}" height="${h}" rx="4" class="${m >= ziel - 15 ? 'gut' : m >= ziel - 60 ? 'mittel' : 'schlecht'}"><title>${Z.datumKurz(d)}: ${Z.dauer(m)}</title></rect>` : `<rect x="${i * bw + 6}" y="${H - 3}" width="${bw - 12}" height="3" rx="1.5" class="leer"/>`}<text x="${i * bw + bw / 2}" y="${H + 16}" text-anchor="middle">${Z.vonIso(d).getDate()}.</text>`;
  }).join('');
  const zielY = H - (ziel / maxH) * H;
  const letzte7 = tage.slice(7).map((d) => st.lokal.schlaf.find((x) => x.datum === d)).filter((e) => e && schlafDauer(e));
  const schnitt = letzte7.length ? letzte7.reduce((s, e) => s + schlafDauer(e), 0) / letzte7.length : null;
  const schuld = letzte7.reduce((s, e) => s + Math.max(0, ziel - schlafDauer(e)), 0);
  const heutePlan = planFuer(st.heute);

  return `
    <header class="kopf"><div><div class="ueber">Das Wichtigste zuerst</div><h1>Schlaf</h1>
      <div class="chips"><span class="chip">${I('target')} Ziel ${st.E.schlaf.zielStunden} h</span></div></div></header>
    <div class="spalten">
      <div class="haupt">
        <section class="karte">
          <h3>Heute Nacht</h3>
          <div class="schlaf-reihe gross">
            <div><span>${I('smile')} Bildschirm aus</span><b>${Z.uhr(heutePlan.abend)}</b></div>
            <div><span>${I('bed')} Ins Bett</span><b>${Z.uhr(heutePlan.bett)}</b></div>
            <div><span>${I('moon')} Licht aus</span><b>${Z.uhr(heutePlan.licht)}</b></div>
            <div><span>${I('alarm')} Wecker</span><b>${Z.uhr(st.planer.aufstehen(Z.plusTage(st.heute, 1)))}</b></div>
          </div>
          <div class="knopf-reihe">
            <button class="knopf" data-act="gute-nacht">${I('moon')} Ich schlafe jetzt</button>
            <button class="knopf" data-act="guten-morgen">${I('sun')} Ich bin aufgestanden</button>
          </div>
        </section>
        <section class="karte">
          <h3>Letzte 14 Nächte</h3>
          <svg class="schlaf-chart" viewBox="0 0 ${W} ${H + 22}" role="img" aria-label="Schlafdauer der letzten 14 Nächte">
            <line x1="0" x2="${W}" y1="${zielY}" y2="${zielY}" class="ziel-linie"/>
            <text x="${W - 4}" y="${zielY - 5}" text-anchor="end" class="ziel-text">Ziel ${st.E.schlaf.zielStunden} h</text>
            ${bars}
          </svg>
          <div class="stats drei">
            <div class="stat"><span>Ø letzte 7 Nächte</span><b>${schnitt ? Z.dauer(schnitt) : '–'}</b></div>
            <div class="stat"><span>Schlafschuld (7 Nächte)</span><b>${letzte7.length ? Z.dauer(schuld) : '–'}</b></div>
            <div class="stat"><span>Eingetragen</span><b>${letzte7.length} von 7</b></div>
          </div>
        </section>
      </div>
      <aside class="seite">
        <form class="karte formular" data-form="schlaf">
          <h3>${I('plus')} Nacht eintragen</h3>
          <label>Aufgewacht am<input name="datum" type="date" value="${st.heute}" required></label>
          <div class="zwei">
            <label>Eingeschlafen ca.<input name="bett" type="time" required></label>
            <label>Aufgestanden<input name="auf" type="time" required></label>
          </div>
          <button class="knopf voll" type="submit">${I('check')} Speichern</button>
        </form>
        <section class="karte">
          <h3>Protokoll</h3>
          ${log.length ? log.slice(0, 21).map((e) => `<div class="s-zeile"><span>${Z.datumKurz(e.datum)}</span><span>${esc(e.bett || '?')} bis ${esc(e.auf || '?')}</span><b>${schlafDauer(e) ? Z.dauer(schlafDauer(e)) : ''}</b><button class="ib leise" data-act="schlaf-weg" data-datum="${e.datum}" aria-label="Löschen">${I('trash')}</button></div>`).join('') : '<p class="leise">Noch nichts eingetragen. Am einfachsten abends und morgens die zwei Knöpfe drücken.</p>'}
        </section>
      </aside>
    </div>`;
}

// ---------- Ansicht: Manager ----------
function brueckeKarte() {
  const b = st.bruecke;
  const zustand = !b ? ['aus', 'Brücke aus', 'Der Chat läuft über Claude Code auf deinem PC, mit deinem Claude-Abo. Keine API-Kosten.']
    : !b.bereit ? ['warn', 'Brücke läuft, Claude nicht angemeldet', b.grund || 'Einmal anmelden, dann läuft der Chat.']
    : ['an', `Verbunden · Claude ${b.modell || ''} über dein Abo`, 'Der Manager liest und ändert die Daten direkt im Projektordner. Änderungen siehst du sofort.'];
  return `
    <section class="karte bruecke-karte">
      <h3>${I('plug')} Manager-Brücke</h3>
      <div class="bruecke-status"><span class="punkt-${zustand[0]}"></span><b>${esc(zustand[1])}</b></div>
      <p>${esc(zustand[2])}</p>
      ${!b ? `<ol class="regeln">
        <li>Im Ordner <code>Desktop/.00000/Manager</code> doppelt auf <b>Manager-Bruecke starten</b> klicken und das Fenster offen lassen.</li>
        <li>Fragt der Browser nach Zugriff auf Geräte im lokalen Netzwerk: erlauben.</li>
        <li>Am Handy geht der Chat noch nicht. Das kommt später.</li>
      </ol>` : ''}
      <div class="knopf-reihe">
        ${b && !b.bereit ? `<button class="knopf voll" data-act="anmelden">${I('login')} Claude anmelden</button>` : ''}
        ${b && b.bereit ? `<button class="knopf voll" data-act="chat">${I('sparkles')} Chat öffnen</button>` : ''}
        <button class="knopf" data-act="bruecke-pruefen">${I('refresh')} Erneut prüfen</button>
      </div>
    </section>`;
}

function viewManager() {
  const E = st.E;
  const lokalAnzahl = st.lokal.aufgaben.length + st.lokal.pruefungen.length + st.lokal.termine.length + Object.keys(st.lokal.erledigt).length;
  const feld = (name, label, wert, typ = 'number', extra = '') => `<label>${label}<input name="${name}" type="${typ}" value="${esc(wert)}" ${extra}></label>`;
  return `
    <header class="kopf"><div><div class="ueber">Claude als dein Manager</div><h1>Manager</h1></div></header>
    <div class="spalten">
      <div class="haupt">
        ${brueckeKarte()}
        <section class="karte">
          <h3>${I('message')} So arbeitest du mit dem Manager</h3>
          <p>Schreib dem Manager über <b>Fragen</b> unten rechts, oder öffne Claude im Ordner <code>Desktop/.00000/Manager</code>. Sag einfach, was los ist. Der Manager trägt es in die Daten ein, rechnet den Plan neu und hält den Vault aktuell.</p>
          <ul class="beispiele">
            <li>„Deutsch-Klausur am 14. Januar, Thema Faust.“</li>
            <li>„Englisch-Hausaufgabe bis Freitag, Text lesen, 30 Minuten.“</li>
            <li>„Am Samstag 14 bis 17 Uhr bin ich bei Oma.“</li>
            <li>„Ich will diese Woche ein Kundenprojekt fertig machen. Wie passt das rein?“</li>
            <li>„Ich war gestern bis 1 Uhr wach. Was heißt das für heute?“</li>
          </ul>
          <p>Was du hier in der App einträgst oder abhakst, liegt erst nur auf diesem Gerät. Mit dem Knopf unten gibst du es an Claude weiter.</p>
          <div class="knopf-reihe">
            <button class="knopf" data-act="kopieren">${I('copy')} Stand für Claude kopieren</button>
            <button class="knopf leise" data-act="lokal-leeren" ${lokalAnzahl ? '' : 'disabled'}>${I('trash')} Lokale Einträge löschen (${lokalAnzahl})</button>
          </div>
        </section>
        <section class="karte">
          <h3>${I('calendar')} Kalender</h3>
          <p>Den Plan der nächsten 14 Tage als Datei für Google Kalender oder jede andere Kalender-App. Eine direkte Verbindung mit Google Kalender kommt später.</p>
          <button class="knopf" data-act="ics">${I('download')} Plan als Kalender-Datei (.ics)</button>
        </section>
        <section class="karte leise-karte">
          <h3>${I('info')} Wie der Plan entsteht</h3>
          <ol class="regeln">
            <li><b>Schlaf ist fest.</b> Licht aus = Aufstehzeit am nächsten Tag minus ${E.schlaf.zielStunden} h. Davor ${E.schlaf.bildschirmAusMin} min ohne Bildschirm.</li>
            <li><b>Schule und Busse sind fest.</b> Bus 6:39 heißt Aufstehen 6:00, Bus 8:39 heißt 8:00. A/B-Wochen und Ferien kommen aus dem Vault.</li>
            <li><b>Was morgen fällig ist, kommt zuerst.</b> Danach Klausur-Lernen, verteilt auf 7, 5, 3, 2 und 1 Tag vorher.</li>
            <li><b>Business hat ein Minimum:</b> ${Z.dauer(E.business.minSchultag)} an Schultagen, ${Z.dauer(E.business.minFreierTag)} an freien Tagen.</li>
            <li><b>Freizeit ist eingeplant:</b> mindestens ${Z.dauer(E.freizeit.minSchultag)} bzw. ${Z.dauer(E.freizeit.minFreierTag)}, direkt vor dem Abend.</li>
            <li><b>Passt etwas nicht, wird nicht am Schlaf gespart.</b> Dann kommt eine Warnung, und der Manager schlägt vor, was weichen kann.</li>
          </ol>
        </section>
      </div>
      <aside class="seite">
        <form class="karte formular" data-form="einstellungen">
          <h3>${I('sliders')} Einstellungen</h3>
          ${feld('schlaf.zielStunden', 'Schlafziel (Stunden)', E.schlaf.zielStunden, 'number', 'min="6" max="10" step="0.25"')}
          ${feld('schlaf.freiTagAufstehen', 'Aufstehen an freien Tagen', String(E.schlaf.freiTagAufstehen).padStart(5, '0'), 'time')}
          <div class="zwei">
            ${feld('business.minSchultag', 'Business Schultag (min)', E.business.minSchultag, 'number', 'step="15" min="0"')}
            ${feld('business.minFreierTag', 'Business freier Tag (min)', E.business.minFreierTag, 'number', 'step="15" min="0"')}
          </div>
          <div class="zwei">
            ${feld('freizeit.minSchultag', 'Freizeit Schultag (min)', E.freizeit.minSchultag, 'number', 'step="15" min="0"')}
            ${feld('freizeit.minFreierTag', 'Freizeit freier Tag (min)', E.freizeit.minFreierTag, 'number', 'step="15" min="0"')}
          </div>
          <p class="klein-text">Gilt sofort auf diesem Gerät. Dauerhaft für alle Geräte: dem Manager sagen.</p>
          <div class="knopf-reihe">
            <button class="knopf" type="submit">${I('check')} Speichern</button>
            <button class="knopf leise" type="button" data-act="einst-zurueck">${I('refresh')} Standard</button>
          </div>
        </form>
      </aside>
    </div>`;
}

// ---------- Render ----------
function render() {
  document.documentElement.dataset.phase = phase();
  renderNav();
  const v = { heute: viewHeute, woche: viewWoche, aufgaben: viewAufgaben, schlaf: viewSchlaf, manager: viewManager }[st.view] || viewHeute;
  $main.innerHTML = v();
  $main.dataset.view = st.view;
  if (st.view === 'heute') {
    const j = $main.querySelector('.blk.jetzt');
    if (j && !render.gescrollt) { j.scrollIntoView({ block: 'center' }); render.gescrollt = true; }
  }
}

function gehe(view) {
  st.view = view;
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  render.gescrollt = false;
  render();
  window.scrollTo(0, 0);
}

// ---------- Aktionen ----------
function haken(key, datum) {
  const i = st.lokal.log.findIndex((l) => l.id === key);
  if (i >= 0) { st.lokal.log.splice(i, 1); speichern(); return; }
  const b = planFuer(datum).bloecke.find((x) => x.key === key);
  if (!b) return;
  st.lokal.log.push({ id: key, datum, ref: b.ref, minuten: b.ende - b.start, start: b.start, ende: b.ende, titel: b.titel, art: b.art });
  speichern();
  toast('Erledigt. Gut gemacht.');
}

function exportText() {
  const l = st.lokal;
  const daten = {
    exportiert: new Date().toISOString(),
    aufgaben: l.aufgaben, pruefungen: l.pruefungen, termine: l.termine,
    erledigt: Object.keys(l.erledigt),
    log: l.log.slice(-200), schlaf: l.schlaf.slice(-60),
    einstellungen: l.einstellungen,
  };
  return `Manager-Stand aus der App (${Z.datumLang(st.heute)}, ${Z.uhr(Z.jetztMin())}). Bitte in daten/ übernehmen und den Vault aktualisieren.\n\n\`\`\`json\n${JSON.stringify(daten, null, 2)}\n\`\`\``;
}

function icsExport() {
  const pad = (n) => String(n).padStart(2, '0');
  const dt = (d, m) => `${d.replace(/-/g, '')}T${pad(Math.floor(m / 60))}${pad(m % 60)}00`;
  const escI = (s) => String(s || '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const z = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Manager//Lebensplan//DE', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Manager'];
  for (let i = 0; i < 14; i++) {
    const d = Z.plusTage(st.heute, i);
    for (const b of planFuer(d).bloecke) {
      if (['frei', 'pause'].includes(b.art) || (b.art === 'schlaf' && b.titel !== 'Ins Bett')) continue;
      const ende = Math.min(b.ende, 1439);
      z.push('BEGIN:VEVENT', `UID:${b.key.replace(/[^\w-]/g, '_')}@manager`, `DTSTAMP:${stamp}`, `DTSTART:${dt(d, b.start)}`, `DTEND:${dt(d, ende)}`, `SUMMARY:${escI(b.titel)}`, `DESCRIPTION:${escI(b.unter)}`, `CATEGORIES:${escI(ARTEN[b.art]?.name)}`, 'END:VEVENT');
    }
  }
  z.push('END:VCALENDAR');
  const blob = new Blob([z.join('\r\n')], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `manager-plan-${st.heute}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function schlafSetzen(feld) {
  const jetzt = Z.uhr(Z.jetztMin());
  const datum = feld === 'bett' && new Date().getHours() >= 12 ? Z.plusTage(st.heute, 1) : st.heute;
  let e = st.lokal.schlaf.find((x) => x.datum === datum);
  if (!e) { e = { datum }; st.lokal.schlaf.push(e); }
  e[feld] = jetzt;
  speichern();
  toast(feld === 'bett' ? `Gute Nacht. Eingetragen: ${jetzt}` : `Guten Morgen. Eingetragen: ${jetzt}`);
}

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act;
  if (a === 'view') return gehe(el.dataset.view);
  if (a === 'tag') { st.tag = Z.plusTage(st.tag, Number(el.dataset.schritt)); render.gescrollt = false; return render(); }
  if (a === 'heute') { st.tag = st.heute; render.gescrollt = false; return render(); }
  if (a === 'gehe-tag') { st.tag = el.dataset.datum; return gehe('heute'); }
  if (a === 'haken') return haken(el.dataset.key, el.dataset.datum);
  if (a === 'neuplanen') { st.lokal.neuplanen = { [st.heute]: Z.runden5(Z.jetztMin()) }; speichern(); return toast('Rest des Tages neu geplant.'); }
  if (a === 'neuplanen-weg') { st.lokal.neuplanen = {}; return speichern(); }
  if (a === 'erledigt') {
    const id = el.dataset.id;
    if (st.lokal.erledigt[id]) delete st.lokal.erledigt[id]; else st.lokal.erledigt[id] = Z.heute();
    speichern();
    return toast(st.lokal.erledigt[id] ? 'Erledigt.' : 'Wieder offen.');
  }
  if (a === 'loeschen') {
    const liste = el.dataset.liste;
    st.lokal[liste] = st.lokal[liste].filter((x) => x.id !== el.dataset.id);
    return speichern();
  }
  if (a === 'gute-nacht') return schlafSetzen('bett');
  if (a === 'guten-morgen') return schlafSetzen('auf');
  if (a === 'schlaf-weg') { st.lokal.schlaf = st.lokal.schlaf.filter((x) => x.datum !== el.dataset.datum); return speichern(); }
  if (a === 'kopieren') {
    try { await navigator.clipboard.writeText(exportText()); toast('Kopiert. In die Claude-Sitzung einfügen.'); }
    catch { prompt('Kopieren hat nicht geklappt. Bitte diesen Text kopieren:', exportText()); }
    return;
  }
  if (a === 'lokal-leeren') {
    if (!confirm('Lokale Einträge, Häkchen und Schlafprotokoll auf diesem Gerät löschen? Vorher an Claude geben, sonst sind sie weg.')) return;
    st.lokal = leereLokal(); speichern(); return toast('Lokale Einträge gelöscht.');
  }
  if (a === 'ics') return icsExport();
  if (a === 'chat') return st.chat?.oeffnen();
  if (a === 'bruecke-pruefen') { localStorage.setItem('manager.bruecke.v1', '1'); st.bruecke = await brueckeStatus(1500); render(); return toast(st.bruecke ? 'Brücke gefunden.' : 'Brücke nicht erreichbar.'); }
  if (a === 'anmelden') { await fetch(`${BRUECKE}/anmelden`, { method: 'POST' }).catch(() => {}); return toast('Anmeldefenster geöffnet. Danach erneut prüfen.'); }
  if (a === 'einst-zurueck') { st.lokal.einstellungen = {}; speichern(); return toast('Einstellungen aus dem Repo gelten wieder.'); }
});

document.addEventListener('change', (ev) => {
  const f = ev.target.form;
  if (!f || f.dataset.form !== 'aufgabe') return;
  if ((ev.target.name === 'fach' || ev.target.name === 'art') && f.art.value === 'hausaufgabe' && f.fach.value) {
    const d = st.planer.naechsteStunde(f.fach.value, st.heute);
    if (d) f.faellig.value = d;
  }
});

document.addEventListener('submit', (ev) => {
  const f = ev.target;
  if (!f.dataset.form) return;
  ev.preventDefault();
  const w = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'aufgabe') {
    let faellig = w.faellig || null;
    if (!faellig && w.art === 'hausaufgabe' && w.fach) faellig = st.planer.naechsteStunde(w.fach, st.heute);
    abJetztPlanen();
    st.lokal.aufgaben.push({ id: neueId('a'), titel: w.titel.trim(), art: w.art, fach: w.fach || undefined, faellig: faellig || undefined, dauer: Number(w.dauer) || 30, prioritaet: Number(w.prioritaet) || 2, angelegt: st.heute });
    speichern();
    return toast('Aufgabe eingeplant.');
  }
  if (f.dataset.form === 'klausur') {
    abJetztPlanen();
    st.lokal.pruefungen.push({ id: neueId('k'), fach: w.fach, datum: w.datum, thema: w.thema.trim() || undefined, lernMinuten: Number(w.lernMinuten) || undefined });
    speichern();
    return toast('Klausur eingetragen. Lernzeit ist verteilt.');
  }
  if (f.dataset.form === 'schlaf') {
    st.lokal.schlaf = st.lokal.schlaf.filter((x) => x.datum !== w.datum);
    st.lokal.schlaf.push({ datum: w.datum, bett: w.bett, auf: w.auf });
    speichern();
    return toast('Nacht eingetragen.');
  }
  if (f.dataset.form === 'einstellungen') {
    const e = {};
    for (const [k, v] of Object.entries(w)) {
      const [g, n] = k.split('.');
      e[g] = e[g] || {};
      e[g][n] = n === 'freiTagAufstehen' ? v : Number(v);
    }
    st.lokal.einstellungen = e;
    speichern();
    return toast('Einstellungen gespeichert.');
  }
});

window.addEventListener('hashchange', () => {
  const v = location.hash.slice(1);
  if (v && v !== st.view && NAV.some(([id]) => id === v)) gehe(v);
});

// ---------- Start ----------
async function start() {
  const v = location.hash.slice(1);
  if (NAV.some(([id]) => id === v)) st.view = v;
  try {
    st.daten = await datenHolen();
    if (datenGeaendert()) abJetztPlanen();
  } catch (e) {
    $main.innerHTML = `<div class="hinweis h-warnung">${I('alert')}<span>Daten konnten nicht geladen werden: ${esc(e.message)}</span></div>`;
    return;
  }
  neuBerechnen();
  render();
  // Jede Minute: Jetzt-Anzeige aktualisieren, um Mitternacht neu rechnen.
  setInterval(() => {
    if (Z.heute() !== st.heute) { if (st.tag === st.heute) st.tag = Z.heute(); neuBerechnen(); }
    document.documentElement.dataset.phase = phase();
    if (st.view === 'heute' && st.tag === st.heute && !document.querySelector('input:focus, select:focus')) render();
  }, 60000);
  // Neue Daten vom Manager holen, wenn die App wieder in den Vordergrund kommt.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') neuLaden('Neuer Stand vom Manager.'); });
  // Chat: lokaler Stand geht mit, nach jeder Antwort werden die Daten neu geladen.
  st.chat = erstelleChat({
    kontext: () => {
      const l = st.lokal;
      const leer = !l.aufgaben.length && !l.pruefungen.length && !l.termine.length && !Object.keys(l.erledigt).length && !l.schlaf.length && !l.log.length;
      return leer ? null : { aufgaben: l.aufgaben, pruefungen: l.pruefungen, termine: l.termine, erledigt: Object.keys(l.erledigt), schlaf: l.schlaf.slice(-14), log: l.log.slice(-40), einstellungen: l.einstellungen };
    },
    nachFertig: () => neuLaden('Plan aktualisiert.'),
    beiStatus: (s) => { st.bruecke = s; if (st.view === 'manager') render(); },
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();

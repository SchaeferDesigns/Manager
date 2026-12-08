// Chat mit dem Manager (Claude) über die lokale Manager-Brücke.
// Die Brücke nutzt die Claude-Code-CLI mit dem Claude-Abo des Nutzers, keinen API-Schlüssel.
import { I } from './icons.js';

export const BRUECKE = 'http://127.0.0.1:4390';
const SPEICHER = 'manager.chat.v1';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Kurzes Markdown: fett, Code, Listen, Absätze.
function md(text) {
  const zeilen = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').split('\n');
  let html = '', liste = false;
  for (const z of zeilen) {
    const li = z.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if (li) { if (!liste) { html += '<ul>'; liste = true; } html += `<li>${li[1]}</li>`; continue; }
    if (liste) { html += '</ul>'; liste = false; }
    html += z.trim() ? `<p>${z}</p>` : '';
  }
  return html + (liste ? '</ul>' : '');
}

const WERKZEUG = { Read: 'Liest', Edit: 'Ändert', Write: 'Schreibt', Bash: 'Führt aus', PowerShell: 'Führt aus', Grep: 'Sucht', Glob: 'Sucht', TodoWrite: 'Plant' };

const BEKANNT = 'manager.bruecke.v1';
// Nur automatisch nach der Brücke suchen, wenn sie auf diesem Gerät schon einmal lief.
// So fragt der Browser am Handy nicht ständig nach Zugriff aufs lokale Netzwerk.
export const brueckeBekannt = () => localStorage.getItem(BEKANNT) === '1' || ['localhost', '127.0.0.1'].includes(location.hostname);

export function brueckeStatus(ms = 900) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return fetch(`${BRUECKE}/status`, { signal: c.signal, cache: 'no-store' })
    .then((r) => r.json()).then((s) => { localStorage.setItem(BEKANNT, '1'); return s; })
    .catch(() => null).finally(() => clearTimeout(t));
}

export function erstelleChat({ kontext, nachFertig, beiStatus }) {
  const s = { offen: false, verlauf: [], laeuft: false, status: null };
  try { s.verlauf = JSON.parse(localStorage.getItem(SPEICHER) || '[]'); } catch { s.verlauf = []; }
  const merken = () => localStorage.setItem(SPEICHER, JSON.stringify(s.verlauf.slice(-80)));

  const fab = document.createElement('button');
  fab.className = 'chat-fab';
  fab.setAttribute('aria-label', 'Manager fragen');
  fab.innerHTML = `${I('sparkles')}<span>Fragen</span>`;
  const panel = document.createElement('aside');
  panel.className = 'chat';
  panel.setAttribute('aria-label', 'Chat mit dem Manager');
  document.body.append(fab, panel);

  function statusZeile() {
    if (!s.status) return '<span class="punkt-aus"></span>Brücke aus';
    if (!s.status.bereit) return '<span class="punkt-warn"></span>Nicht angemeldet';
    return `<span class="punkt-an"></span>Claude ${esc(s.status.modell || '')} · Abo`;
  }

  function eintrag(e, i) {
    if (e.wer === 'ich') return `<div class="m m-ich">${md(e.text)}</div>`;
    if (e.wer === 'claude') return `<div class="m m-claude">${md(e.text)}</div>`;
    if (e.wer === 'werkzeug') return `<div class="m-werkzeug">${I('wrench')}<span>${esc(WERKZEUG[e.name] || e.name)}${e.kurz ? ': ' + esc(e.kurz) : ''}</span></div>`;
    if (e.wer === 'fehler') return `<div class="m m-fehler">${I('alert')}<span>${esc(e.text)}</span></div>`;
    if (e.wer === 'freigabe') {
      return `<div class="m m-frage">
        <div class="m-frage-kopf">${I('shield')} Claude möchte: <b>${esc(e.werkzeug)}</b></div>
        <code class="m-detail">${esc(e.detail)}</code>
        ${e.antwort ? `<div class="m-antwort">${e.antwort === 'ja' ? 'Erlaubt' : 'Abgelehnt'}</div>` : `
        <div class="knopf-reihe"><button class="knopf voll" data-chat="erlauben" data-i="${i}">${I('check')} Erlauben</button><button class="knopf" data-chat="ablehnen" data-i="${i}">${I('x')} Ablehnen</button></div>`}
      </div>`;
    }
    if (e.wer === 'rueckfrage') {
      return `<div class="m m-frage">
        ${e.fragen.map((f) => `<div class="m-frage-kopf">${I('help')} ${esc(f.frage)}</div>
          ${e.antwort ? '' : `<div class="optionen">${f.optionen.map((o) => `<button class="knopf klein" data-chat="option" data-i="${i}" data-wert="${esc(o)}">${esc(o)}</button>`).join('')}</div>`}`).join('')}
        ${e.antwort ? `<div class="m-antwort">${esc(e.antwort)}</div>` : '<p class="klein-text">Oder unten eine eigene Antwort schreiben.</p>'}
      </div>`;
    }
    return '';
  }

  function leer() {
    if (!s.status) {
      return `<div class="chat-leer">
        <div class="chat-symbol">${I('plug')}</div>
        <h3>Die Manager-Brücke ist aus</h3>
        <p>Der Chat läuft über Claude Code auf deinem PC, mit deinem Claude-Abo. Starte am PC im Ordner <code>Manager</code> die Datei <b>Manager-Bruecke starten</b> und lass das Fenster offen.</p>
        <p class="klein-text">Fragt der Browser nach Zugriff auf Geräte im lokalen Netzwerk: erlauben. Am Handy geht der Chat noch nicht, das kommt später.</p>
        <button class="knopf" data-chat="pruefen">${I('refresh')} Erneut prüfen</button>
      </div>`;
    }
    if (!s.status.bereit) {
      return `<div class="chat-leer">
        <div class="chat-symbol warn">${I('login')}</div>
        <h3>Claude Code ist nicht angemeldet</h3>
        <p>${esc(s.status.grund || '')}</p>
        <p class="klein-text">Einmalig nötig, wie bei SDA. Es öffnet sich ein Fenster, die Anmeldung läuft im Browser mit deinem Claude-Konto.</p>
        <div class="knopf-reihe"><button class="knopf voll" data-chat="anmelden">${I('login')} Claude anmelden</button><button class="knopf" data-chat="pruefen">${I('refresh')} Erneut prüfen</button></div>
      </div>`;
    }
    return `<div class="chat-leer">
      <div class="chat-symbol">${I('sparkles')}</div>
      <h3>Was steht an?</h3>
      <p>Sag mir, was sich ändert. Ich passe den Plan an.</p>
      <div class="vorschlaege">
        ${['Wie sieht mein Tag morgen aus?', 'Ich habe eine neue Hausaufgabe', 'Wie passt ein Kundenprojekt diese Woche rein?', 'Ich bin heute total müde'].map((v) => `<button class="knopf klein" data-chat="vorschlag" data-wert="${esc(v)}">${esc(v)}</button>`).join('')}
      </div>
    </div>`;
  }

  function render() {
    fab.classList.toggle('versteckt', s.offen);
    panel.classList.toggle('offen', s.offen);
    document.body.classList.toggle('chat-offen', s.offen);
    if (!s.offen) return;
    const bereit = s.status && s.status.bereit;
    const alt = panel.querySelector('textarea');
    const eingabeWert = alt?.value || '';
    const fokus = alt && document.activeElement === alt ? [alt.selectionStart, alt.selectionEnd] : null;
    panel.innerHTML = `
      <header class="chat-kopf">
        <div><b>${I('sparkles')} Manager</b><small>${statusZeile()}</small></div>
        <div class="chat-knoepfe">
          ${s.verlauf.length && !s.laeuft ? `<button class="ib leise" data-chat="neu" title="Neues Gespräch" aria-label="Neues Gespräch">${I('refresh')}</button>` : ''}
          <button class="ib leise" data-chat="zu" aria-label="Schließen">${I('x')}</button>
        </div>
      </header>
      <div class="chat-verlauf">${s.verlauf.length && bereit ? s.verlauf.map(eintrag).join('') : leer()}${s.laeuft ? '<div class="m-tippt"><i></i><i></i><i></i></div>' : ''}</div>
      <form class="chat-eingabe" data-chat-form>
        <textarea rows="1" placeholder="${bereit ? 'Schreib dem Manager …' : s.status ? 'Erst Claude anmelden' : 'Erst die Brücke starten'}" ${bereit ? '' : 'disabled'}>${esc(eingabeWert)}</textarea>
        ${s.laeuft ? `<button type="button" class="senden stopp" data-chat="stopp" aria-label="Stoppen">${I('stop')}</button>` : `<button type="submit" class="senden" aria-label="Senden" ${bereit ? '' : 'disabled'}>${I('send')}</button>`}
      </form>`;
    const v = panel.querySelector('.chat-verlauf');
    v.scrollTop = v.scrollHeight;
    if (fokus) { const t = panel.querySelector('textarea'); t.focus(); t.setSelectionRange(...fokus); }
  }

  async function pruefen() {
    s.status = await brueckeStatus(1500);
    beiStatus?.(s.status);
    render();
    return s.status;
  }

  async function senden(text) {
    text = text.trim();
    if (!text || s.laeuft) return;
    s.verlauf.push({ wer: 'ich', text });
    s.laeuft = true; merken(); render();
    let antwort = null;
    try {
      antwort = await fetch(`${BRUECKE}/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nachricht: text, kontext: kontext() }),
      });
      if (!antwort.ok) {
        const f = await antwort.json().catch(() => ({}));
        throw new Error(f.fehler || `Fehler ${antwort.status}`);
      }
      const leser = antwort.body.getReader();
      const dec = new TextDecoder();
      let puffer = '';
      for (;;) {
        const { value, done } = await leser.read();
        if (done) break;
        puffer += dec.decode(value, { stream: true });
        let n;
        while ((n = puffer.indexOf('\n')) >= 0) {
          const zeile = puffer.slice(0, n); puffer = puffer.slice(n + 1);
          if (zeile.trim()) ereignis(JSON.parse(zeile));
        }
      }
    } catch (e) {
      s.verlauf.push({ wer: 'fehler', text: s.status ? String(e.message || e) : 'Die Brücke ist nicht erreichbar.' });
      if (!antwort) s.status = null;
    }
    s.laeuft = false; merken(); render();
    nachFertig?.();
  }

  function ereignis(e) {
    if (e.typ === 'text') s.verlauf.push({ wer: 'claude', text: e.text });
    else if (e.typ === 'werkzeug') {
      if (e.name === 'TodoWrite') return;
      s.verlauf.push({ wer: 'werkzeug', name: e.name, kurz: e.kurz });
    } else if (e.typ === 'freigabe') s.verlauf.push({ wer: 'freigabe', id: e.id, werkzeug: e.werkzeug, detail: e.detail });
    else if (e.typ === 'rueckfrage') s.verlauf.push({ wer: 'rueckfrage', id: e.id, fragen: e.fragen });
    else if (e.typ === 'fehler' || (e.typ === 'fertig' && e.fehler)) s.verlauf.push({ wer: 'fehler', text: e.text || 'Fehler' });
    merken(); render();
  }

  async function antworte(i, wert, erlauben = false) {
    const e = s.verlauf[i];
    if (!e || e.antwort) return;
    e.antwort = wert;
    render();
    const text = e.wer === 'rueckfrage' ? `Antwort des Nutzers: ${wert}` : '';
    await fetch(`${BRUECKE}/antwort`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: e.id, erlauben: e.wer === 'freigabe' ? erlauben : false, text }),
    }).catch(() => {});
    merken();
  }

  fab.addEventListener('click', () => { s.offen = true; render(); pruefen(); setTimeout(() => panel.querySelector('textarea')?.focus(), 50); });
  panel.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-chat]');
    if (!b) return;
    const a = b.dataset.chat;
    if (a === 'zu') { s.offen = false; render(); }
    if (a === 'pruefen') pruefen();
    if (a === 'anmelden') { await fetch(`${BRUECKE}/anmelden`, { method: 'POST' }).catch(() => {}); b.textContent = 'Fenster geöffnet, danach erneut prüfen'; }
    if (a === 'neu') {
      if (!confirm('Neues Gespräch beginnen? Der Verlauf hier wird gelöscht. Was der Manager geändert hat, bleibt.')) return;
      await fetch(`${BRUECKE}/neu`, { method: 'POST' }).catch(() => {});
      s.verlauf = []; merken(); render();
    }
    if (a === 'stopp') fetch(`${BRUECKE}/stopp`, { method: 'POST' }).catch(() => {});
    if (a === 'vorschlag') senden(b.dataset.wert);
    if (a === 'erlauben') antworte(Number(b.dataset.i), 'ja', true);
    if (a === 'ablehnen') antworte(Number(b.dataset.i), 'nein', false);
    if (a === 'option') antworte(Number(b.dataset.i), b.dataset.wert);
  });
  panel.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const t = panel.querySelector('textarea');
    const wert = t.value;
    const offen = [...s.verlauf].reverse().find((e) => e.wer === 'rueckfrage' && !e.antwort);
    if (s.laeuft && !offen) return; // Claude arbeitet noch: Text bleibt stehen
    t.value = '';
    if (offen && s.laeuft) antworte(s.verlauf.indexOf(offen), wert); else senden(wert);
  });
  panel.addEventListener('keydown', (ev) => {
    if (ev.target.tagName === 'TEXTAREA' && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); ev.target.form.requestSubmit(); }
  });
  panel.addEventListener('input', (ev) => {
    if (ev.target.tagName !== 'TEXTAREA') return;
    ev.target.style.height = 'auto';
    ev.target.style.height = Math.min(ev.target.scrollHeight, 160) + 'px';
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && s.offen) { s.offen = false; render(); } });

  render();
  return { oeffnen: (text) => { s.offen = true; render(); pruefen().then(() => { if (text) senden(text); }); }, pruefen };
}

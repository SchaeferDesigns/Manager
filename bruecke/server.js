// Manager-Brücke: verbindet die Manager-App mit Claude Code auf diesem PC.
//
// - Nutzt die installierte Claude-Code-CLI mit deiner claude.ai-Anmeldung (Abo), nie einen API-Schlüssel.
//   API-Schlüssel und Umleitungen auf Fremdanbieter werden vor dem Start aus der Umgebung entfernt.
// - Läuft nur auf 127.0.0.1 und beantwortet nur Anfragen der Manager-App (Origin-Prüfung).
// - Claude arbeitet im Manager-Ordner, liest dort CLAUDE.md und kann daten/ ändern, testen und pushen.
// - Rückfragen und Freigaben von Claude erscheinen im Chat der App.
//
// Start: Doppelklick auf "Manager-Bruecke starten.cmd" oder `node bruecke/server.js`.

import http from 'node:http';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { readdir, stat, readFile, writeFile, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.MANAGER_PORT || 4390);
const MODELL = process.env.MANAGER_MODELL || 'sonnet';
const AUFWAND = process.env.MANAGER_AUFWAND || 'medium';
const HIER = path.dirname(fileURLToPath(import.meta.url));
const PROJEKT = path.resolve(HIER, '..');
const SITZUNG_DATEI = path.join(HIER, '.sitzung.json');
const ERLAUBTE_URSPRUENGE = new Set([
  'https://schaeferdesigns.github.io',
  'http://127.0.0.1:4380', 'http://localhost:4380',
  ...(process.env.MANAGER_URSPRUENGE || '').split(',').map((s) => s.trim()).filter(Boolean),
]);
const DATEN = new Set(['einstellungen', 'stundenplan', 'ferien', 'aufgaben', 'pruefungen', 'routinen', 'termine']);
const PRIVAT = /API_KEY|TOKEN|SECRET|PASSWORD|OPENAI_BASE_URL|OPENAI_API_BASE|ANTHROPIC_BASE_URL|ANTHROPIC_API_BASE|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY|^AWS_|^AZURE_|GOOGLE_APPLICATION_CREDENTIALS|^CLAUDECODE$|^CLAUDE_/i; // auch Sitzungs-Variablen einer umgebenden Claude-Sitzung
const MAX_LAUFZEIT_MS = 20 * 60 * 1000;

function umgebung() {
  const e = {};
  for (const [k, v] of Object.entries(process.env)) if (!PRIVAT.test(k)) e[k] = v;
  return e;
}

// ---------- Claude Code finden (wie SDA) ----------
function vergleiche(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; }
  return 0;
}
async function findeClaude() {
  const datei = process.platform === 'win32' ? 'claude.exe' : 'claude';
  if (process.env.MANAGER_CLAUDE_EXE) return process.env.MANAGER_CLAUDE_EXE;
  const wurzeln = process.platform === 'win32'
    ? [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).map((r) => path.join(r, 'Claude', 'claude-code'))
    : [path.join(process.env.HOME || '', '.claude', 'claude-code')];
  for (const wurzel of wurzeln) {
    let versionen;
    try { versionen = await readdir(wurzel, { withFileTypes: true }); } catch { continue; }
    const funde = [];
    for (const v of versionen.filter((x) => x.isDirectory())) {
      const ordner = path.join(wurzel, v.name);
      let innen = [];
      try { innen = await readdir(ordner, { withFileTypes: true }); } catch { continue; }
      for (const ort of [ordner, ...innen.filter((x) => x.isDirectory()).map((x) => path.join(ordner, x.name))]) {
        const info = await stat(path.join(ort, datei)).catch(() => null);
        if (!info?.isFile()) continue;
        const geprueft = ort === ordner || !!(await stat(path.join(ort, '.verified')).catch(() => null));
        funde.push({ datei: path.join(ort, datei), version: v.name.split(/[.-]/).map((t) => (/^\d+$/.test(t) ? Number(t) : -1)), geprueft, zeit: info.mtimeMs });
      }
    }
    funde.sort((a, b) => Number(b.geprueft) - Number(a.geprueft) || vergleiche(b.version, a.version) || b.zeit - a.zeit);
    if (funde[0]) return realpath(funde[0].datei);
  }
  for (const home of [process.env.USERPROFILE, process.env.HOME].filter(Boolean)) {
    const k = path.join(home, '.local', 'bin', datei);
    if ((await stat(k).catch(() => null))?.isFile()) return k;
  }
  for (const ordner of (process.env.PATH || '').split(path.delimiter)) {
    if (!ordner || !path.isAbsolute(ordner)) continue;
    const k = path.join(ordner, datei);
    if ((await stat(k).catch(() => null))?.isFile()) return k;
  }
  return null;
}

let statusCache = null;
async function status(neu = false) {
  if (statusCache && !neu && Date.now() - statusCache.zeit < 60_000) return statusCache.wert;
  const exe = await findeClaude();
  let wert;
  if (!exe) wert = { bereit: false, grund: 'Claude Code wurde auf diesem PC nicht gefunden.' };
  else {
    const text = await new Promise((resolve) => {
      execFile(exe, ['auth', 'status', '--json'], { env: umgebung(), windowsHide: true, timeout: 15_000 }, (_e, out, err) => resolve(`${out || ''}\n${err || ''}`));
    });
    let a = null;
    try { a = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* unlesbar */ }
    if (!a || !a.loggedIn) wert = { bereit: false, grund: 'Claude Code ist nicht angemeldet. Im Terminal einmal „claude auth login“ ausführen.' };
    else if (/api[\s_-]?key|bedrock|vertex|foundry/i.test(a.authMethod || '') || (a.apiProvider && a.apiProvider !== 'firstParty')) {
      wert = { bereit: false, grund: 'Claude Code nutzt gerade einen API-Schlüssel. Die Brücke startet nur mit deinem Claude-Abo.' };
    } else wert = { bereit: true, abo: a.subscriptionType || 'claude.ai', modell: MODELL };
  }
  statusCache = { zeit: Date.now(), wert, exe };
  return wert;
}

// ---------- Sitzung ----------
async function ladeSitzung() { try { return JSON.parse(await readFile(SITZUNG_DATEI, 'utf8')); } catch { return null; } }
async function speichereSitzung(s) { await writeFile(SITZUNG_DATEI, JSON.stringify(s, null, 2)); }

// ---------- Ein Lauf ----------
let lauf = null; // { kind, offeneFragen: Map, senden }

function kurz(eingabe) {
  if (!eingabe || typeof eingabe !== 'object') return '';
  const t = eingabe.description || eingabe.command || eingabe.file_path || eingabe.path || eingabe.pattern || eingabe.url || eingabe.prompt || '';
  return String(t).replace(PROJEKT, '').slice(0, 300);
}

async function starteLauf(nachricht, senden, beenden) {
  const st = await status();
  if (!st.bereit) { senden({ typ: 'fehler', text: st.grund }); return beenden(); }
  const exe = statusCache.exe;
  const alt = await ladeSitzung();
  const sitzung = alt?.id ? alt : { id: randomUUID(), seit: new Date().toISOString() };
  const args = [
    '--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'auto', '--permission-prompts', 'host',
    '--model', MODELL, '--effort', AUFWAND,
    ...(alt?.id ? ['--resume', alt.id] : ['--session-id', sitzung.id, '--name', 'Manager-App']),
  ];
  const kind = spawn(exe, args, { cwd: PROJEKT, env: umgebung(), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
  const offeneFragen = new Map();
  lauf = { kind, offeneFragen };
  let puffer = '', stderr = '', fertig = false;
  const timer = setTimeout(() => { senden({ typ: 'fehler', text: 'Zeitlimit erreicht (20 min).' }); kind.kill(); }, MAX_LAUFZEIT_MS);

  const schreibe = (m) => { try { kind.stdin.write(JSON.stringify(m) + '\n'); } catch { /* beendet */ } };
  lauf.antworten = (id, erlauben, text) => {
    const f = offeneFragen.get(id);
    if (!f) return false;
    offeneFragen.delete(id);
    const antwort = erlauben
      ? { behavior: 'allow', ...(f.toolUseId ? { toolUseID: f.toolUseId } : {}) }
      : { behavior: 'deny', message: text || 'Der Nutzer hat das in der Manager-App abgelehnt.', interrupt: false, ...(f.toolUseId ? { toolUseID: f.toolUseId } : {}) };
    schreibe({ type: 'control_response', response: { subtype: 'success', request_id: f.requestId, response: antwort } });
    return true;
  };

  kind.stdout.setEncoding('utf8');
  kind.stdout.on('data', (stueck) => {
    puffer += stueck;
    let ende;
    while ((ende = puffer.indexOf('\n')) >= 0) {
      const zeile = puffer.slice(0, ende); puffer = puffer.slice(ende + 1);
      if (!zeile.trim()) continue;
      let m; try { m = JSON.parse(zeile); } catch { continue; }
      verarbeite(m);
    }
  });
  kind.stderr.setEncoding('utf8');
  kind.stderr.on('data', (s) => { stderr = (stderr + s).slice(-2000); });

  function verarbeite(m) {
    if (m.type === 'system' && m.subtype === 'init' && m.session_id) {
      speichereSitzung({ id: m.session_id, seit: sitzung.seit }).catch(() => {});
      return;
    }
    if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
      for (const teil of m.message.content) {
        if (teil.type === 'text' && teil.text?.trim()) senden({ typ: 'text', text: teil.text });
        if (teil.type === 'tool_use') senden({ typ: 'werkzeug', name: teil.name, kurz: kurz(teil.input) });
      }
      return;
    }
    if (m.type === 'result') {
      fertig = true;
      senden({ typ: 'fertig', fehler: !!m.is_error, text: m.is_error ? String(m.result || 'Fehler') : '', dauer: m.duration_ms });
      try { kind.stdin.end(); } catch { /* egal */ }
      return;
    }
    if (m.type === 'control_request' && m.request) {
      const r = m.request;
      if (r.subtype !== 'can_use_tool') {
        schreibe({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'Wird von der Manager-App nicht unterstützt.' } });
        return;
      }
      const id = randomUUID();
      offeneFragen.set(id, { requestId: m.request_id, toolUseId: r.tool_use_id });
      const eingabe = r.input || {};
      if (r.tool_name === 'AskUserQuestion' && Array.isArray(eingabe.questions)) {
        senden({ typ: 'rueckfrage', id, fragen: eingabe.questions.slice(0, 4).map((q) => ({ frage: q.question, optionen: (q.options || []).map((o) => o.label) })) });
      } else {
        senden({ typ: 'freigabe', id, werkzeug: r.tool_name, detail: (kurz(eingabe) || JSON.stringify(eingabe)).slice(0, 600) });
      }
    }
  }

  kind.on('close', () => {
    clearTimeout(timer);
    if (!fertig) {
      const unbekannt = /No conversation found|session.*not found/i.test(stderr);
      if (unbekannt) speichereSitzung({}).catch(() => {});
      senden({ typ: 'fehler', text: unbekannt ? 'Die alte Sitzung gibt es nicht mehr. Bitte die Nachricht noch einmal senden.' : 'Claude Code wurde unerwartet beendet.' });
    }
    lauf = null;
    beenden();
  });
  kind.on('error', () => { senden({ typ: 'fehler', text: 'Claude Code konnte nicht gestartet werden.' }); });

  schreibe({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: nachricht }] } });
}

// ---------- HTTP ----------
function cors(req, res) {
  const o = req.headers.origin;
  if (o && ERLAUBTE_URSPRUENGE.has(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  return !o || ERLAUBTE_URSPRUENGE.has(o);
}
function json(res, code, daten) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(daten)); }
async function body(req) {
  let t = '';
  for await (const s of req) { t += s; if (t.length > 300_000) throw new Error('zu groß'); }
  return JSON.parse(t || '{}');
}

const server = http.createServer(async (req, res) => {
  const erlaubt = cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(erlaubt ? 204 : 403); return res.end(); }
  // Nur die Manager-App darf schreiben oder Daten lesen. Ohne Origin (z. B. curl) nur der Status.
  const url = new URL(req.url, 'http://127.0.0.1');
  if (!erlaubt || (!req.headers.origin && url.pathname !== '/status')) return json(res, 403, { fehler: 'Nicht erlaubt.' });
  try {
    if (req.method === 'GET' && url.pathname === '/status') {
      return json(res, 200, { ...(await status(url.searchParams.has('neu'))), laeuft: !!lauf });
    }
    const d = url.pathname.match(/^\/daten\/([a-z]+)\.json$/);
    if (req.method === 'GET' && d && DATEN.has(d[1])) {
      const text = await readFile(path.join(PROJEKT, 'daten', `${d[1]}.json`), 'utf8');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(text);
    }
    if (req.method === 'POST' && url.pathname === '/chat') {
      if (lauf) return json(res, 409, { fehler: 'Claude arbeitet noch an der letzten Nachricht.' });
      const b = await body(req);
      const text = String(b.nachricht || '').trim();
      if (!text || text.length > 20_000) return json(res, 400, { fehler: 'Leere oder zu lange Nachricht.' });
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const senden = (e) => { try { res.write(JSON.stringify(e) + '\n'); } catch { /* Verbindung zu */ } };
      const kontext = b.kontext ? `\n\nLokaler Stand der App (nur auf diesem Gerät, noch nicht im Repo):\n\`\`\`json\n${JSON.stringify(b.kontext).slice(0, 60_000)}\n\`\`\`` : '';
      const jetzt = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const prompt = `[Nachricht aus der Manager-App, ${jetzt}. Antworte kurz auf Deutsch, wie im Chat. Arbeite nach CLAUDE.md (Abschnitt „Chat aus der App“).]${kontext}\n\n${text}`;
      req.on('close', () => { /* App geschlossen: Lauf läuft weiter, Ergebnis landet in Repo und Vault. */ });
      return starteLauf(prompt, senden, () => res.end());
    }
    if (req.method === 'POST' && url.pathname === '/antwort') {
      const b = await body(req);
      return json(res, lauf?.antworten?.(String(b.id), !!b.erlauben, b.text ? String(b.text).slice(0, 4000) : '') ? 200 : 404, {});
    }
    if (req.method === 'POST' && url.pathname === '/anmelden') {
      // Öffnet ein eigenes Fenster mit "claude auth login". Die Anmeldung macht der Nutzer selbst im Browser.
      const exe = await findeClaude();
      if (!exe || /["%^&|<>
]/.test(exe)) return json(res, 404, { fehler: 'Claude Code nicht gefunden.' });
      if (process.platform === 'win32') {
        spawn('cmd.exe', ['/d', '/s', '/c', `start "Claude anmelden" "${exe}" auth login`], { env: umgebung(), detached: true, stdio: 'ignore', windowsHide: false }).unref();
      } else {
        spawn(exe, ['auth', 'login'], { env: umgebung(), detached: true, stdio: 'ignore' }).unref();
      }
      statusCache = null;
      return json(res, 200, {});
    }
    if (req.method === 'POST' && url.pathname === '/stopp') {
      if (lauf) lauf.kind.kill();
      return json(res, 200, {});
    }
    if (req.method === 'POST' && url.pathname === '/neu') {
      if (lauf) return json(res, 409, { fehler: 'Läuft gerade.' });
      await speichereSitzung({});
      return json(res, 200, {});
    }
    return json(res, 404, { fehler: 'Unbekannt.' });
  } catch (e) {
    return json(res, 500, { fehler: String(e.message || e).slice(0, 200) });
  }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} ist belegt. Läuft die Brücke schon?` : e.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', async () => {
  console.log(`Manager-Brücke läuft auf http://127.0.0.1:${PORT}`);
  const s = await status(true);
  console.log(s.bereit ? `Claude Code bereit (Abo: ${s.abo}, Modell: ${MODELL}).` : `Achtung: ${s.grund}`);
  console.log('Dieses Fenster offen lassen. Schließen beendet die Brücke.');
});

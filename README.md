# Manager

Persönlicher Lebensplan als Web-App: Schlaf, Schule, Hausaufgaben, Lernen und Business in einem Tagesplan.

**App:** https://schaeferdesigns.github.io/Manager/

- Schlaf ist fest, alles andere wird darum herum geplant.
- Stundenplan mit A/B-Wochen, Bussen, Ferien und Feiertagen (Baden-Württemberg).
- Hausaufgaben und Klausuren werden automatisch vor die Frist verteilt.
- Täglich ein Business-Minimum und eingeplante Freizeit.
- Läuft offline und lässt sich auf PC und Handy installieren.

Änderungen am Plan laufen über Claude (siehe `CLAUDE.md`): sagen, was sich ändert, Claude passt `daten/` an und pusht. GitHub Actions prüft den Planer und veröffentlicht die Seite.

## Chat mit dem Manager
Die App hat einen Chat (Knopf „Fragen“). Er läuft über die **Manager-Brücke** auf dem PC: `bruecke/server.js` startet die Claude-Code-CLI mit dem Claude-Abo, ohne API-Schlüssel.

1. `Manager-Bruecke starten.cmd` doppelklicken (braucht Node.js und Claude Code), Fenster offen lassen.
2. Einmalig in der App „Claude anmelden“ (oder `claude auth login`).
3. Fragt der Browser nach Zugriff aufs lokale Netzwerk: erlauben.

Die Brücke hört nur auf `127.0.0.1:4390` und nimmt nur Anfragen von der App an. Solange sie läuft, liest die App die Daten direkt aus diesem Ordner. Modell: `MANAGER_MODELL` (Standard `sonnet`).

## Lokal starten
```
python -m http.server 4380
```
Dann http://127.0.0.1:4380 öffnen. Test: `node tests/planer.test.js`. Plan im Terminal: `node werkzeuge/plan.js --woche`.

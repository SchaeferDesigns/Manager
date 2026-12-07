# Manager

Persönlicher Lebensplan als Web-App: Schlaf, Schule, Hausaufgaben, Lernen und Business in einem Tagesplan.

**App:** https://schaeferdesigns.github.io/Manager/

- Schlaf ist fest, alles andere wird darum herum geplant.
- Stundenplan mit A/B-Wochen, Bussen, Ferien und Feiertagen (Baden-Württemberg).
- Hausaufgaben und Klausuren werden automatisch vor die Frist verteilt.
- Täglich ein Business-Minimum und eingeplante Freizeit.
- Läuft offline und lässt sich auf PC und Handy installieren.

Änderungen am Plan laufen über Claude (siehe `CLAUDE.md`): sagen, was sich ändert, Claude passt `daten/` an und pusht. GitHub Actions prüft den Planer und veröffentlicht die Seite.

## Lokal starten
```
python -m http.server 4380
```
Dann http://127.0.0.1:4380 öffnen. Test: `node tests/planer.test.js`. Plan im Terminal: `node werkzeuge/plan.js --woche`.

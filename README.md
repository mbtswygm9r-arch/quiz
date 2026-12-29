# Deutschrap-Quiz

Ein Live-Quiz fürs Wohnzimmer: Der Fernseher zeigt die Fragen, alle antworten auf dem eigenen Handy.
Live unter https://mbtswygm9r-arch.github.io/quiz/

## Aufbau

Statische Seiten ohne Build-Schritt auf GitHub Pages, dazu eine Supabase-Datenbank.
Was auf `main` landet, ist nach wenigen Minuten live. Browser halten alte Dateien bis zu 10 Minuten vor,
deshalb am Spieleabend selbst nichts mehr veröffentlichen.

| Seite             | Zweck                            | Einstieg im Code                                                         |
| ----------------- | -------------------------------- | ------------------------------------------------------------------------ |
| `host.html`       | Fernseher: Lobby, Fragen, Endstand | `assets/tv/host.js`                                                    |
| `join.html`       | Handy: beitreten, Figur wählen   | `assets/handy/beitreten.js`                                              |
| `session-v2.html` | Handy: antworten                 | `assets/handy/spiel.js`                                                  |
| `admin.html`      | Backoffice                       | `assets/backoffice/admin.js`                                             |
| `songs.html`, `metadaten.html` | Songs und Metadaten laden | `assets/backoffice/songs.js`, `metadaten.js`                       |
| `einzel.html`     | allein testen                    | `assets/tv/einzel.js`                                                    |

Direkt in `assets/` liegt, was mehrere Seiten brauchen, zum Beispiel:

- `db.js`, `db-spiel.js`, `db-admin.js`: Verbindung und Anmeldung
- `echtzeit.js`: Nachrichten zwischen Fernseher und Handys, dort ist auch das Protokoll beschrieben
- `dom.js`: kleine Helfer für die Seite
- `figuren.js`, `clip.js`, `pixelbild.js`, `zeitleiste.js`, `statistik.js`: Figuren, Ton, Bilder, Karten, Auswertung

### Grundregeln

- **Die Datenbank entscheidet.** Punkte, richtige Antworten und Zeitgrenzen stehen in Datenbankfunktionen.
  Die Seiten rufen sie auf und zeigen das Ergebnis. Lösungen kommen erst nach der Auflösung aufs Handy.
- **Echtzeit ist nur die Abkürzung.** Jede Nachricht darf verloren gehen, alle Seiten gleichen sich alle paar
  Sekunden selbst mit der Datenbank ab.
- **Ein Zustand je Seite.** Was mehrere Module brauchen, steht in `zustand.js`.
- **Texte von Nutzern** kommen immer über `textContent` in die Seite.
- **Datenbankänderungen** nur als neue Datei in `supabase/migrations/`, angewendete Dateien nie ändern.

## Entwickeln und testen

Braucht Node 22 oder neuer, für die Szenarien zusätzlich Postgres ab Version 16.

```sh
npm install
npm run lint           # typische Fehler und zu lange Funktionen
npm run format         # Code einheitlich formatieren
npm run preload        # nach neuen Dateien: Vorlade-Listen in den Seiten erneuern
npm run alt            # nach Änderungen an der Fernsehseite oder style.css: tv.html für alte Fernseher neu bauen
npm test               # Einheitentests, unter einer Sekunde
npm run test:lokal     # ganze Spiele im Browser gegen eine eigene Datenbank, etwa drei Minuten
npm run test:lokal -- stoerungen    # nur ein Teil davon
```

Die ersten Befehle und die Szenarien laufen auch bei jedem Pull Request (`.github/workflows/pruefung.yml`).

Gegen die echte Datenbank, von Hand zu starten unter „Actions“:

- **Quiz E2E Test** mit `probe`: Generalprobe mit vier Handys, mit `bunt` auch in Safari und Firefox
- **Tägliche Wache**: Seite, Datenbank und Medien, läuft zweimal täglich von allein

Die öffentlichen Protokolle zeigen nie Fragen oder Antworten, weil der Entwickler selbst mitspielt.

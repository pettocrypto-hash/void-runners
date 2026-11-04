# Musik – VOID RUNNERS

Instrumentale Tracks, erzeugt am 03.11.2026 mit **Suno (v6)** im Konto des Rechteinhabers
(Pro-Plan, Abrechnung monatlich). Laut Suno-Bedingungen dürfen Songs, die während eines
aktiven Pro-/Premier-Abos erzeugt wurden, **kommerziell genutzt werden**. Bitte den Nachweis
(Abo-Rechnung November 2026) aufbewahren.

Alle fünf Tracks sind eingebunden (Stand 03.11.2026).

| Datei (Spiel) | Einsatz | Suno-Titel | Suno-Song | Quelle | Länge im Spiel | Mix | Schleife |
|---|---|---|---|---|---|---|---|
| `menu.mp3` | Hauptmenü | Void Runners - Neon Standby | https://suno.com/song/1e8e4e96-a626-4396-ba33-36ebda47c0d3 | WAV | 3:13 | −3 dB (ruhiger) | ganze Datei |
| `zone1.mp3` | Zone 1 NEON-DISTRIKT | Void Runners - Neon District | https://suno.com/song/f789c048-0895-4280-a545-2234951f6742 | MP3 | 2:59 | – | 14,745 – 176,156 s (88 Takte) |
| `zone2.mp3` | Zone 2 SYNTH-WÜSTE | Void Runners - Synth Desert | https://suno.com/song/beca99df-ac3f-45ed-baa8-905cd3005c74 | WAV | 3:14 | – | 26,088 – 189,262 s (82 Takte) |
| `zone3.mp3` | Zone 3 VOID-KERN | Void Runners - Void Core | https://suno.com/song/1f9e8ad6-12af-4bc5-924d-8f533bcb3795 | WAV | 2:51 | – | 13,687 – 169,98 s (92 Takte) |
| `boss.mp3` | Zonen-Boss (der Mini-Boss JÄGER behält den Zonen-Song) | Void Runners - Overseer | https://suno.com/song/38e8dcf4-4c3d-45f9-a123-f6239987d158 | WAV | 3:13 | Start bei 17,7 s (ein Takt vor dem Drop) | 19,311 – 190,295 s (107 Takte) |

Alternativ-Varianten (gleicher Prompt) liegen ebenfalls im Suno-Workspace.

## Einbinden oder austauschen

1. In Suno beim jeweiligen Song: `…` → **Download** → WAV (oder MP3).
2. Für das Web umwandeln (128 kbit/s, Stille an den Enden weg, weiche Endblende für die
   Schleife, Lautheit −18 LUFS, Eintrag in `tracks.json`; `<Download-Ordner>` durch den Ordner der
   Datei ersetzen):
   ```bash
   node tools/encode-music.mjs "<Download-Ordner>/Void Runners - Neon Standby.wav" menu --gain -3
   ```
   ```bash
   node tools/encode-music.mjs "<Download-Ordner>/Void Runners - Neon District.mp3" zone1 --loop 14.745 176.156
   ```
   ```bash
   node tools/encode-music.mjs "<Download-Ordner>/Void Runners - Synth Desert.wav" zone2 --loop 26.088 189.262
   ```
   ```bash
   node tools/encode-music.mjs "<Download-Ordner>/Void Runners - Void Core.wav" zone3 --loop 13.687 169.98
   ```
   ```bash
   node tools/encode-music.mjs "<Download-Ordner>/Void Runners - Overseer.wav" boss --start 17.7 --loop 19.311 190.295
   ```
   `--start` legt fest, wo der Song im Spiel einsetzt (der Boss-Song beginnt direkt vor seinem
   Drop statt mit dem ruhigen Intro). `--gain` ist eine Lautstärke-Korrektur in dB. `--loop`
   setzt die taktgenaue Schleife in Sekunden der **kodierten** Datei (vom ersten Drop bis vor das
   Outro, Ende − Start ≥ 10 s); ohne sie läuft die Schleife über die ganze Datei. Die Werte oben
   gelten nur für die aktuellen Kodierungen (Hashes in `tracks.json`).
   Bei einem neuen Song alle Werte neu bestimmen – das Skript übernimmt sie nicht vom alten; die
   Schleife per Beat-Tracking messen (Suno-Songs schwanken 1–2,5 % im Tempo, ein fester BPM-Wert
   passt nicht).
3. Kontrolle: `tools/audio-lab.html` im Browser öffnen und in der Konsole
   `await __audioLab.run()` (Pegel aller Effekte gegen die Musik und Kampfszenen aus echten
   Bot-Runs; `await __audioLab.combat()` nur die Kampfszenen) und
   `await __audioLab.selfTest()` (Wechsel, Fortsetzen, Speicher) ausführen – beide müssen
   `problems: []` melden. Im Spiel zeigen `__vr.audio()` (Zustand, Song, Modus) und
   `__vr.audioStats()` (gespielte Klänge je Effekt, verworfene, Stimmen-Spitze) dasselbe live.
4. Fehlt eine Datei, spielt das Spiel automatisch die eingebaute synthetische Musik.

## Technik

- Das Spiel lädt die MP3 einmal (≈3 MB) und hält sie komprimiert im Speicher. Entpackt wird
  nur der Song, der gerade läuft (≈70 MB); ein ausgeblendeter Song wird wieder freigegeben.
- Web Audio statt `<audio>`-Element: keine Mediensteuerung auf dem Sperrbildschirm, die eigene
  Musik der Spieler (Spotify usw.) läuft weiter, und der Lautlos-Schalter am iPhone gilt auch
  fürs Spiel.
- Ein Zonen-Song setzt nach einem Bosskampf dort fort, wo er unterbrochen wurde.
- Die Songs laufen taktgenau in einer Schleife zwischen Intro und Outro (`tracks.json` → `mix.<song>.loop`):
  das Intro spielt einmal, das Outro nie, kein Absacken und keine Bass-Lücke an der Nahtstelle. Das
  Menü läuft über die ganze Datei (seine Rhythmus-Analyse war nicht eindeutig).
- Der Boss-Song wird 10 s vor dem Zonen-Boss vorab entpackt: Der Wechsel kommt ohne Verzögerung, der
  Drop landet unter dem Boss-Banner.
- `tracks.json` enthält pro Song einen Inhalts-Hash; installierte Spiele laden einen
  ausgetauschten Song dadurch automatisch neu.
- Offline (installierte App): Der Service Worker behält jeden Song, der einmal lief (Cache
  `vr-music-v1`, übersteht App-Updates), und meldet offline in `tracks.json` nur diese Songs –
  für die übrigen spielt die Synth-Musik, ohne fehlschlagende Anfrage.

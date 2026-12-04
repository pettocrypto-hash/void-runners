# Google Play – Store-Eintrag (Deutsch)

Texte und Grafiken für die Play Console (Wachsen → Store-Präsenz → Haupteintrag). Grafiken in diesem Ordner:
`play-icon-512.png` (App-Symbol, `node tools/make-icons.mjs`), `feature-1024x500.jpg` (Feature-Grafik) und
`screenshots/` (Hochformat 1620 × 2880 = 9:16, das Format, das die Play Console für Smartphones verlangt; 2.0: nur
Spielszenen – jede Zone einmal mit eigenem Boss und Skin, Rangliste, Sammelbuch; nichts mit Käufen) – erzeugt mit `node tools/store-shots.mjs` (Dev-Server auf Port 5173 und für das
Ranglisten-Bild `node tools/lb-dev-server.mjs 8787 --seed 120`).

## App-Name (max. 30 Zeichen)

VOID RUNNERS

## Kurzbeschreibung (max. 80 Zeichen)

Neon-Roguelite: kämpfen, extrahieren oder alles riskieren!

## Vollständige Beschreibung (max. 4000 Zeichen)

Noch eine Minute – oder lieber raus?

VOID RUNNERS ist ein schnelles Survivor-Roguelite im Neon-Look. Du steuerst mit dem Daumen, deine Waffen
feuern von selbst. Ein Run dauert drei bis fünf Minuten – perfekt für zwischendurch.

EXTRAKTION MIT RISIKO
Jede Minute öffnet sich ein Portal. Steig aus und nimm alle gesammelten Credits mit – oder kämpf weiter für
mehr Beute. Stirbst du, behältst du nur 30 %. Jede Extraktion erhöht die Heat: mehr Gegner, mehr Belohnung,
mehr Nervenkitzel.

BAU DEINEN RUNNER
• 6 Waffen mit je 5 Stufen – und jede kann sich zu einer mächtigen Evolution entwickeln
• 8 Passive, die deinen Build verändern
• 3 Spezialattacken: NEON NOVA, PHANTOM DASH und VOID STORM – mit eigenem Knopf und Meisterstufe
• Truhen, Combos und Zeitlupen-Momente
• 3 Runner mit eigenem Spielstil: VEX, NOVA und KRAIT

VIER ZONEN, NEUE BOSSE
Kämpf dich durch den Neon-Distrikt, die Synth-Wüste und den Void-Kern – und überlebe den ION-STURM mit
Blitzeinschlägen und neuen Gegnern. Die Mini-Bosse JÄGER und PHALANX jagen dich, jede Zone endet mit einem
eigenen Boss, im Sturm wartet TEMPEST.

DRANBLEIBEN LOHNT SICH
• Weltweite Rangliste (freiwillig, ohne E-Mail) mit Allzeit- und Tagesliste
• Shop mit 19 dauerhaften Upgrades, Spezial-Stufen und Kernboost für Profis
• Tägliche Daily Challenge mit gleichem Start für alle und Live-Punkten
• Tagesmissionen, 7-Tage-Login-Bonus und Mining-Bot, der auch offline sammelt
• Sammelbuch und 40 Erfolge
• Skins mit eigenen Effekten und ein Battle Pass mit Saisons

FAIR
Werbung schaust du nur, wenn du willst: für eine Wiederbelebung, doppelte Credits oder neue Karten. Höchstens
nach jedem dritten Run kann eine kurze Werbung kommen. Mit „Werbefrei“ ist sie ganz weg. Käufe bringen
Skins und Credits – in der Daily zählen sie nie.

Dazu: eigener Soundtrack, Vibration, Spielen ohne Internet, Hoch- oder Querformat, auf Deutsch oder Englisch.

## Neuigkeiten in Version 2.0.4 (Entwurf, max. 500 Zeichen)

Neu in 2.0.4:
• Größere Credit-Pakete: 25.000, 75.000 und 200.000 Credits
• Das Starterpaket bringt jetzt 50.000 Credits
• Starter-Chrom und Hologramm mit eigenem, neuem Look
• Kernboost bleibt freigeschaltet, auch wenn neue Upgrades kommen
Dein Spielstand bleibt erhalten.

## Neuigkeiten in Version 2.0 (max. 500 Zeichen)

VOID RUNNERS 2.0 ist da!
• Neue Zone ION-STURM mit Blitzen und neuen Gegnern
• Neue Bosse: TEMPEST und der Mini-Boss PHALANX
• Spezialattacken NEON NOVA, PHANTOM DASH und VOID STORM
• Weltweite Rangliste (freiwillig)
• Neue Skins mit Effekten, Missionen, Erfolge und Upgrades
• Neue Musik und Lautstärkeregler
• Englisch, Querformat und Linkshänder-Steuerung
• Stabiler bei Benachrichtigungen und App-Wechsel
Dein Spielstand bleibt erhalten.

## In-App-Produkte (Play Console → Monetarisieren → Produkte → In-App-Produkte)

Die Produkt-IDs müssen genau so heißen wie in `CONFIG.products`. Die Preise sind Endpreise: In der EU
enthält der Preis in der Play Console die Umsatzsteuer, der Käufer zahlt genau diesen Betrag (19 % USt
führt Google ab). Für andere Länder rechnet Google die Preise selbst um.

| Produkt-ID | Name | Preis (DE, inkl. MwSt.) | Art |
|---|---|---|---|
| `noads` | Werbefrei | 3,99 € | einmalig |
| `starter` | Starterpaket | 2,99 € | einmalig (im Spiel ab 2.0.4: 50.000 Credits + Skin „Starter-Chrom“; in Play ohne Zahl, siehe unten) |
| `bundle` | Werbefrei + Starterpaket | 5,99 € | einmalig (nur solange man keins von beiden hat) |
| `pass` | Premium-Pass | 4,99 € | je Saison (bleibt bis Saisonende bestätigt und lässt sich so wiederherstellen, danach verbraucht die App ihn) |
| `credits25k` | 25.000 Credits | 1,99 € | Verbrauchsprodukt (beliebig oft), neu in 2.0.4 |
| `credits75k` | 75.000 Credits | 4,99 € | Verbrauchsprodukt, neu in 2.0.4 |
| `credits200k` | 200.000 Credits | 9,99 € | Verbrauchsprodukt, neu in 2.0.4 |
| `booster7` | Credit-Booster · 7 Tage (+100 % Credits aus jedem Run) | 4,99 € | Verbrauchsprodukt (verlängert sich um 7 Tage, höchstens 56 Tage im Voraus – darüber verkauft ihn das Spiel nicht) |
| `skinghost` | Skin „Neon-Geist“ | 9,99 € (bis 2.0.3: 0,99 €) | einmalig, nur in der App |
| `skinsolar` | Skin „Sonnensturm“ | 19,99 € (bis 2.0.3: 1,99 €) | einmalig, nur in der App |
| `credits5k` · `credits15k` · `credits35k` | 5.000 · 15.000 · 35.000 Credits | 1,99 € · 4,99 € · 9,99 € | zurückgezogen mit 2.0.4: erst nach dem Livegang deaktivieren, nie löschen (2.0.4 schreibt offene Käufe weiter gut) |

Starterpaket und Bündel (2.0.4): Solange noch Geräte mit 2.0.3 unterwegs sind (dort 10.000 Credits), nennen Name und
Beschreibung in der Play Console keine Zahl, auf Deutsch wie auf Englisch (`eintrag-en.md`). Vorschlag: „Credits und der Skin „Starter-Chrom“. Einmalig.“ bzw. „Keine
Werbung, Credits und der Skin „Starter-Chrom“ – zusammen günstiger. Einmalig.“ Die genaue Menge nennt das Spiel selbst.
Die Beschreibung des Credit-Boosters nennt die Grenze wie im Spiel: „+100 % Credits aus jedem Run, 7 Tage lang. Ein weiterer
Kauf verlängert um 7 Tage – bis höchstens 56 Tage im Voraus.“

## Kategorie und Kontakt

- Kategorie: Spiele → Action (alternativ Arcade)
- Tags (Vorschläge): Roguelike, Arcade, Shoot 'em up, Offline
- Website: https://pettocrypto-hash.github.io/void-runners/
- E-Mail: siehe Impressum
- Datenschutzerklärung: https://pettocrypto-hash.github.io/void-runners/datenschutz.html
- Konto löschen (Rangliste, für „Datensicherheit → Kontolöschung“): https://pettocrypto-hash.github.io/void-runners/konto-loeschen.html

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

## Neuigkeiten in Version 2.0.4 (max. 500 Zeichen, so am 04.12.2026 in der Play Console)

Neu in 2.0.4:
• Mehr Herausforderung: Zonen-Bosse ab der SYNTH-WÜSTE halten mehr aus. Spezialattacken treffen Bosse und Mini-Bosse schwächer (auch gekaufte Stufen), die Horde wie bisher. Hohe Heat wird härter, die Daily bleibt gleich.
• 18 Erfolge geben weniger Credits; schon erhaltene bleiben.
• Starter-Chrom und Hologramm mit eigenem, neuem Look
• Kernboost bleibt freigeschaltet, auch wenn neue Upgrades kommen
• Kleine Verbesserungen und Fehlerbehebungen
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
| `starter` | Starterpaket (10.000 Credits + Skin „Starter-Chrom“) | 2,99 € | einmalig |
| `bundle` | Werbefrei + Starterpaket | 5,99 € | einmalig (nur solange man keins von beiden hat) |
| `pass` | Premium-Pass | 4,99 € | je Saison (bleibt bis Saisonende bestätigt und lässt sich so wiederherstellen, danach verbraucht die App ihn) |
| `credits5k` | 5.000 Credits | 1,99 € | Verbrauchsprodukt (beliebig oft) |
| `credits15k` | 15.000 Credits | 4,99 € | Verbrauchsprodukt |
| `credits35k` | 35.000 Credits | 9,99 € | Verbrauchsprodukt |
| `booster7` | Credit-Booster · 7 Tage (+100 % Credits aus jedem Run) | 4,99 € | Verbrauchsprodukt (verlängert sich um 7 Tage, höchstens 56 Tage im Voraus – darüber verkauft ihn das Spiel nicht) |
| `skinghost` | Skin „Neon-Geist“ | 4,99 € (vorher 0,99 €) | einmalig, nur in der App (ab 2.0.4) |
| `skinsolar` | Skin „Sonnensturm“ | 9,99 € (vorher 1,99 €) | einmalig, nur in der App (ab 2.0.4) |

Starterpaket und Bündel bleiben mit 2.0.4 bei 10.000 Credits; ihre Texte in der Play Console bleiben, wie sie sind.
Die Beschreibung des Credit-Boosters nennt die Grenze wie im Spiel: „+100 % Credits aus jedem Run, 7 Tage lang. Ein weiterer
Kauf verlängert um 7 Tage – bis höchstens 56 Tage im Voraus.“

## Kategorie und Kontakt

- Kategorie: Spiele → Action (alternativ Arcade)
- Tags (Vorschläge): Roguelike, Arcade, Shoot 'em up, Offline
- Website: https://pettocrypto-hash.github.io/void-runners/
- E-Mail: siehe Impressum
- Datenschutzerklärung: https://pettocrypto-hash.github.io/void-runners/datenschutz.html
- Konto löschen (Rangliste, für „Datensicherheit → Kontolöschung“): https://pettocrypto-hash.github.io/void-runners/konto-loeschen.html

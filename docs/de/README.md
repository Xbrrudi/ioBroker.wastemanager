# ioBroker Abfallmanager

[English](../../README.md)

Der Adapter verarbeitet lokale Abfallkalender und benötigt keine herstellerspezifische Hardware.

Native Konfiguration für ioBroker Admin 8 (GUI API 2). Das Installationspaket enthält die fertig gebauten React-Komponenten und deren Module-Federation-Manifest. Auf dem ioBroker-System ist kein Frontend-Build erforderlich.

**Wichtige Grenze:** Der nachgewiesene Prozent-Rahmensprung liegt in der VIS-2-Containerumrechnung. Das Adapterpaket repariert die SVG-Darstellung, Größe und Anker sowie neue Prozent-Defaults. Für betroffene VIS-2-Seiten ist zusätzlich die separat mitgelieferte VIS-2-Korrektur erforderlich; das TGZ verändert den fremden VIS-Adapter nicht automatisch. Siehe TESTBERICHT.md und compat/README.md.

## Voraussetzungen und Installation

Der Adapter setzt Node.js ab 22.19.0, js-controller ab 7.0.7 und Admin ab 8.0.0 voraus. Für das optionale Widget wird VIS 2 benötigt.

Das veröffentlichte Paket ist über npm installierbar. Der Adapter steht im ioBroker-Latest-Repository zur Verfügung.

```sh
iobroker url iobroker.wastemanager
```

Das bisherige [iobroker.abfallmanager 0.21.7](https://www.npmjs.com/package/iobroker.abfallmanager/v/0.21.7) bleibt verfügbar. Der Namenswechsel benötigt eine neue Instanz und eine gezielte Migration. [MIGRATION.md](../../MIGRATION.md) beschreibt die Übernahme von Terminen, Einstellungen und VIS-2-Projekten. Die alte Instanz nicht löschen.

## Bedienung

Im Reiter „Allgemein / ICS“ eine ICS-Datei wählen. Die Vorschau zeigt neue Termine, Duplikate und Konflikte. Konflikte entstehen bei gleicher Tonne am gleichen Tag oder bei geänderter Abholung mit gleicher UID. Bei Konflikten Überschreiben, Überspringen oder Ergänzen wählen. Die nächste Entscheidung kann auf alle Konflikte angewendet werden. Exakte Duplikate werden übersprungen. Import bestätigen übernimmt Termine in den Admin-Entwurf. Weitere Dateien können anschließend ergänzt werden. Erst „Speichern“ bzw. „Speichern und schließen“ im Admin schreibt dauerhaft in die Instanzkonfiguration.

„Termine / Korrekturen“ zeigt importierte und manuelle Termine gemeinsam, chronologisch sortiert. Hinzufügen, Bearbeiten/Verschieben und bestätigtes Löschen ändern ebenfalls zunächst nur den Entwurf. Nach 25 Zeilen kann zur nächsten Seite gewechselt werden; die Komponente erzeugt keinen eigenen Scrollbereich. Frühere manuelle Streichungen und Verschiebungen bleiben sichtbar und wirksam.

Alternativ zur Datei in „Allgemein / ICS“ die Kalenderquelle „ICS-Abonnement (URL)“ auswählen, die HTTPS-Adresse (auch `webcal://`, wird zu HTTPS) und das Aktualisierungsintervall (15–10080 Minuten, Standard 1440 = täglich) eintragen. Beim Speichern wird sofort geladen, anschließend automatisch im eingestellten Intervall. Bei Netzwerk-, HTTP- oder Formatfehlern bleiben für dieselbe URL die letzten gültigen Termine auch nach einem Neustart verfügbar. Eine gültige leere Kalenderdatei ist zulässig. Die Datenpunkte `feed.lastAttempt`, `feed.lastSuccess` und `feed.error` zeigen den Abrufstatus. Die gespeicherte ICS-Datei bleibt getrennt und kann durch Wechsel zurück auf „ICS-Datei“ wieder genutzt werden. Zugangstoken in privaten URLs nicht weitergeben.

Unter „Termine / Korrekturen“ nach dem Speichern der URL „Abonnierte Termine laden“ wählen. Bearbeiten/Verschieben oder Löschen eines Abonnementtermins erzeugt eine lokale manuelle Korrektur (Verschiebung oder Streichung); der Anbieter-Kalender bleibt unverändert. Korrekturen gelten für Tonnenart und ursprüngliches Datum, nicht für die UID des Anbieters. Sie bleiben bei späteren Abrufen erhalten.

Die automatische Bereinigung läuft beim Start und am ersten Minuten-Takt nach dem lokalen Kalenderwechsel. Standardwert 1 entfernt eine Abholung am Folgetag. 0 entfernt sie bereits am Abholtag, 7 nach sieben Kalendertagen. `autoCleanup=false` deaktiviert die Automatik. Der Datenpunkt `cleanup.trigger` ermöglicht eine ausdrücklich angeforderte sofortige Bereinigung. Die Bereinigung schreibt dauerhaft und erhält andere Einstellungen. Im Abonnementmodus wird nur die manuelle Liste bereinigt; die inaktive Datei und die Anbieter-Kopie bleiben unverändert. Vergangene Abholtermine werden nicht angezeigt.

ICS unterstützt einzelne VEVENT-Termine mit Datum oder Datum/Uhrzeit, gefaltete Zeilen und maskierte Texte. Die Abholung gehört immer zum in DTSTART angegebenen Kalendertag. Wiederholungsregeln (RRULE) werden mit einer verständlichen Importfehlermeldung abgewiesen; sie müssen als Einzeltermine exportiert werden. Maximal 5 MB je Datei.

## VIS 2

Das native Widget erscheint automatisch unter „Abfallmanager“. Es verwendet Module Federation mit einem ES-Modul-Einstieg und die bestehende VIS-Verbindung. Es liest weiterhin den Datenpunkt `wastemanager.N.display.json`; jede aktivierte Tonne erscheint mit ihrem eigenen nächsten Termin im konfigurierten Zeitfenster von 0 bis 30 Tagen. Auch bei mehreren Terminen derselben Tonne wird nur ihre nächste Abholung gezeigt. Die Ausblendung erfolgt weiterhin standardmäßig ab 18 Uhr am Abholtag. Die globalen Datenpunkte `next.*` bleiben auf den nächsten gemeinsamen Abfuhrtag bezogen.

Die vier transparenten Bilder skalieren im SVG proportional zum Rahmen. Breite, Höhe und Abstand bestimmen die Größenverhältnisse.

Die erste sichtbare Tonne beginnt links bei x=0, alle stehen auf derselben Grundlinie. Weitere sichtbare Tonnen folgen rechts mit dem eingestellten Abstand. Reihenfolge: Restabfall, Wertstoff, Bio, Papier. Ausgeblendete Tonnen belegen keinen Platz.

Neue Widgets erhalten über `visDefaultStyle` die Werte left/top 0 %, width 60 % und height 35 %. Bestehende Styles werden nicht migriert oder überschrieben. Auch vorhandene Pixelwerte bleiben erhalten. Die innere SVG-Darstellung verändert weder den äußeren Rahmen noch dessen Drag-/Resize-Verhalten.

Schatten, Beschriftung, Schriftgröße/-farbe, Abstand, Tonnenmaße, Instanz und Leerdarstellung bleiben konfigurierbar. Anzeigemodus: alle Tonnen im Zeitraum oder nur der nächste Abfuhrtag. Sprache: automatisch oder eine der elf vorhandenen Übersetzungen. Tonnenname, Datum und verbleibende Tage können einzeln ein- und ausgeblendet werden. Die in der Instanz eingestellte Farbe wird auf das vorhandene native Tonnenbild angewendet (Schattierung bleibt erhalten); bisherige PNG-URLs werden nicht verändert. Die bisherigen Datenpunkte bleiben bei erhaltener Altinstanz bestehen. Verweise auf die neue Instanz und deren Assets müssen gemäß [Migrationsplan](../../MIGRATION.md) angepasst werden.

## Changelog

### 0.21.11

- #21 und #22: Anzeige aller aktivierten Tonnen im eingestellten Zeitraum, jeweils mit eigenem nächsten Termin.
- Übernahme der Tonnenfarbe, einzeln schaltbare Beschriftung und Sprachauswahl im nativen VIS-2-Widget.
- Automatische ICS-Abonnements mit HTTPS/webcal, Aktualisierungsintervall, letztem gültigem Stand und lokalen manuellen Korrekturen.

### 0.21.10

- Admin und VIS 2 in elf Sprachen. Englische Standard-IDs und kompatible bisherige Datenpunkte.
- Korrigierte Objektdefinitionen, Schreibzugriff für die Bereinigung und sprachunabhängige Suche.

### 0.21.9

- js-controller 7.0.7 oder neuer voraussetzen.
- Repository-Metadaten und responsives Admin-Layout vervollständigen.
- Compact-Mode-Timer verwenden und npm-Provenance im Release-Workflow prüfen.

### 0.21.8

- Adapter, npm-Paket, Admin und VIS-2-Registrierung in `wastemanager` umbenannt (Englisch: Waste Manager; Deutsch: Abfallmanager), bei unveränderter Funktion und unverändertem Widget-Layout.
- Migration mit Erhalt der Kalender, manuellen Termine und Einstellungen sowie Rückweg dokumentiert; altes Paket bleibt verfügbar.

### 0.21.7

- `@iobroker/testing` auf `^6.3.0` aktualisiert (E0036).
- Unzulässiges Versionsfeld auf oberster Ebene der `io-package.json` entfernt (E1105).
- Veröffentlichung auf npm und GitHub per getaggtem GitHub-Actions-Workflow eingerichtet.

## Lizenz

Copyright (c) 2026 Andre Rudat <xbrrudi@gmx.de> and Abfallmanager contributors

[MIT](../../LICENSE)

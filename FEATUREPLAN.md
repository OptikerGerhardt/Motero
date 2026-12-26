# Motero: offener Featureplan

Stand: **26. Dezember 2026**. [Changelog](CHANGELOG.md) · [Build-Nachweise](BUILD_STATUS.md) · [Plan-Historie](docs/FEATUREPLAN_HISTORY.md)

## Prüfung auf Geräten

- Build 353 auf BOOX und einem schmalen Smartphone prüfen. Schwerpunkte sind Vorschaucache, Statusleiste, Markierlatenz und Wischen in der Farbleiste.

## Weitere optionale Erweiterungen

- [#140](https://github.com/OptikerGerhardt/Motero/issues/140) für die nächste Version vormerken. Die Tag-Leiste soll sich zu einer durchsuchbaren alphabetischen Liste hochziehen lassen.

Diese Ideen bleiben für spätere Updates vorgemerkt.

- **Druckabhängige Handschrift und Strichgruppen (F13 / Rest F03):** Breitenvariation so integrieren, dass Undo, Annotationen und Austausch mit Desktop erhalten bleiben; [Reader-PR #264](https://github.com/zotero/reader/pull/264) bleibt eine Forschungsreferenz, kein fertig übernommener Port.
- **EPUB-Lesekomfort:** Import eigener Schriften, Buchprofile, Kapitelstatistik und Restlesezeit; vorhandene Buch-/Serif-/Sans-Schriften und Fortschrittsanzeige nicht als fehlend führen.
- **Android-Vorlesen / TTS:** Auf eine offizielle Zotero-Android-Umsetzung warten und diese später gezielt übernehmen; keine eigene Umsetzung beauftragt.
- **Sync-Wiederholungen:** Auf die offizielle Zotero-Umsetzung warten; keine eigene Retry-/Backoff-Änderung beauftragt.
- **Weitere nachrangige Rechercheideen:** Formatierte Zitate aus dem Annotationsfenster ([#102](https://github.com/OptikerGerhardt/Motero/issues/102)), Bilder in Notizen und Farbnamen für E-Ink.

PDF-Gliederungen werden am Desktop erstellt, nicht als Android-Feature verfolgt. Die BOOX-Stift-SDK-Integration bleibt zurückgestellt. EPUB-Erweiterungen, druckabhängige Stiftbreite und die nachrangigen Export-/Notizideen bleiben vorgemerkt.

## Ausstehende Prüfungen, keine fehlenden Grundfunktionen

- **Lesemodus auf dem Gerät:** Auf Handy und BOOX mit den Originaldateien aus #127 die Ränder in langen Kapiteln bei 100 % und 400 % sowie die Übersicht großer Bücher, beide Blätterrichtungen und das Einrasten nach einem Sprung aus der Punktleiste prüfen. Auf BOOX bei wechselnder Schriftgröße, Rotation und mehrspaltigen PDFs die Lesestelle, die Stifttaste und die Rückkehr nach einer Freihandnotiz prüfen. Hilfslinie und erstes neu sichtbares Wort beim Seitenübergang mit #124 abgleichen.
- **Echte Geräte:** Auf dem BOOX Go Color 7 Gen II Vor- und Zurückblättern bei horizontaler fortlaufender Ansicht (#132), Reaktionszeit beim Markieren und Vollrefresh nach Seitentaste, Wischen und Scrollen in PDF und EPUB sowie das Zusammenspiel mit E InkWise und passiven Stiftkontakten prüfen (#114). Auswahlgriffe am Rand mit Android-Gestennavigation auf dem Zielgerät prüfen (#111). Auf BOOX Go Color 7 Gen II/InkSense und einem EMR-Gerät Stiftspitze, Direktmarkierung, Tastentipps und Werkzeugwechsel vor und während des Kontakts prüfen (#11, #47, #82). Auf Geräten mit Displayausschnitt die Fähnchenposition prüfen (#53). Im Launcher Bildwidgets mit PDF-Seiten sowie EPUBs mit und ohne Cover und den Jahresabstand im Shortcut und den mehrzeiligen Widget-Text mit verschiedenen Launchern prüfen (#84, #85, #99). Auf Pixel und Tablet Sidebar, Rotation und EPUB-Haptik prüfen (#86, #87).
- **Originaldateien:** Descartes (658 Seiten) und der Hobbes-Auszug (21 Seiten) sind in Chromium geprüft. Vollständige Leviathan-/Kant-Prüfung bleibt offen, insbesondere anhand der betroffenen Seiten außerhalb des Hobbes-Auszugs. Born wurde in Build 329 am Original geprüft und in Build 334 an drei Problemseiten gegengeprüft. Neue Fehler als Regression erfassen.
- **EPUB-Sonderfälle:** Kundera-Überschriften mit einer zweiten Datei gegenprüfen. Seitliche Ränder im betroffenen Original-EPUB gegenprüfen (#119). CJK-/vertikale Layouts und spezielle CFI/Pagebreak-Dateien anhand reproduzierbarer Originalfälle prüfen.
- **Echter Kontosync / externe Übergabe:** Live-Synchronisation und Öffnen geteilter Originaldateien und annotierter PDF-Kopien in einer zweiten App bestätigen.
- **Geräteoptionen (F10/F11):** BOOX-App-Optimierung und Handschrifttastatur bei Bedarf erproben; das sind keine noch fehlenden Motero-Einstellungen oder ein nachgewiesener SDK-Support.

## Pflege

Nach geprüfter Umsetzung den Punkt aus der offenen Liste entfernen und im Changelog mit Build-Nachweis festhalten. Bei Teilumsetzung nur den tatsächlich fehlenden Rest stehen lassen. Eine ausstehende Geräteprüfung als Prüfung führen, nicht die fertige Funktion wieder als offen markieren. Historische Quellen/Entscheidungen bleiben im [Archiv](docs/FEATUREPLAN_HISTORY.md).

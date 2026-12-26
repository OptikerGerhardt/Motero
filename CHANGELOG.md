# Änderungen

## 1.3.0 — Build 353

- Die Seitenübersicht lässt Platz für die Statusleiste und verwendet schmale Abstände. EPUB und PDF-Lesemodus zeigen den gewählten Hintergrund, Seitenschatten und farbige Lesezeichen. Bis zu vier kürzlich verlassene Vorschauen bleiben beim Zurückscrollen verfügbar (#134–#137).
- Im PDF-Lesemodus hat das Fähnchen dieselbe Form und Länge wie im EPUB. Markieren beginnt früher und aktuelle WebViews zeichnen die Auswahl direkt beim Ziehen.
- PDF-Miniaturen folgen dem Seitenformat, damit bei Sepia keine fremden Farbstreifen entstehen (#138).
- Die Farbfilter neben „Tags“ rücken bei wenig Platz zusammen. Bei Überbreite springt die Leiste nach dem Wischen an ein Ende (#139).

## 1.1.11-beta.352 — Motero Beta

- Im PDF-Lesemodus bleiben die Seitenränder auch bei gebrochenen Bildschirm-Skalierungsfaktoren über lange Kapitel hinweg gleich breit (#127).
- Die Übersicht von EPUB und Lesemodus übernimmt den Buchstil, verwendet schmalere Abstände und hält die aktive Seite in der Mitte. Bei geraden Rastern ist das die linke Seite der unteren mittleren Reihe. Auch die PDF-Übersicht hat kleinere Abstände.
- In horizontaler fortlaufender PDF-Ansicht wechseln die Lautstärketasten bei vollständig eingepassten Seiten zur nächsten oder vorherigen Seite (#132). Freies Wischen bleibt möglich.
- Beim Markieren zeigt der Lesemodus die Textauswahl direkt an und berechnet die PDF-Position erst beim Abschließen. Die normale PDF-Ansicht vermeidet erneutes Zeichnen bei unveränderter Wortauswahl.

## 1.1.11-beta.351 — Motero Beta

- Beim Herauszoomen in der Einzelseitenansicht rastet die Übersicht auf ganze Seiten ein. EPUB und Lesemodus zeigen bis zu 4×4 Seiten, PDF berücksichtigt das Papierformat. Die Ausgangsseite bleibt umrandet.
- Änderungen an Highlights im Lesemodus verwenden die vorhandenen Positionen der Lesezeichen weiter. Bei geänderten Lesezeichen und neuem Umbruch werden die Ziele erneut bestimmt.
- Der PDF-Lesemodus hält die Seitenränder auch nach Hunderten von Leseseiten symmetrisch (#127). Auf schmalen Bildschirmen bis 600 CSS-Pixel verwenden Lesemodus und EPUB standardmäßig die Ausrichtung am Zeilenanfang. Die eingestellte Ausrichtung hat Vorrang. Die Schriftgröße reicht bis 400 %.
- Die Dokumentaufbereitung aus Zotero 2.0.0-305 verbessert Gliederungen, Absatzfortsetzungen und Verweisziele. Beim ersten Öffnen nach dem Prozessorwechsel wird der Lesetext einmal neu erzeugt.
- Der Reader unterstützt fehlende Funktionen älterer Android-WebViews. Suchtreffer lassen sich erneut anspringen. Im Lesemodus führen Treffer auch bei als Bild dargestellten Abschnitten zur sichtbaren Stelle.
- Die Lesehilfe berücksichtigt Seitenzwischenräume, Zuschnitt und verzögert geladenen Text (#124). Im fortlaufenden PDF-Modus wartet die optionale BOOX-Aktualisierung auch auf die neu sichtbare Nachbarseite (#114).
- Das Updatebanner für die offizielle Zotero-App entfällt. Motero-Updates bleiben über GitHub und Obtainium verfügbar.

## 1.1.11-beta.350 — Motero Beta

- Der Lesemodus füllt Seiten über die ursprünglichen PDF-Seitengrenzen hinweg. Überschriften bleiben möglichst mit den ersten vier Zeilen des Folgeabsatzes zusammen.
- Beim Blättern im PDF-Lesemodus zeigt die Punktleiste die neu umbrochenen Bildschirmseiten. Kapitel und Lesezeichen führen zur passenden Leseseite. Randtipps und Wischgesten wechseln ganze Seiten.
- Im Lesemodus und in EPUBs öffnet das Zusammenziehen zweier Finger beim Blättern eine Seitenübersicht. Antippen öffnet die gewünschte Seite. Die Blätterrichtung ist unabhängig von der PDF einstellbar.
- Beim fortlaufenden Lesen im PDF-Lesemodus zeigen die Lautstärketasten bei aktivierter Lesehilfe die Lesekante und das erste neue Wort an.
- Lesezeichenfähnchen sind teiltransparent.

## 1.1.11-beta.349 — Motero Beta

- Der PDF-Lesemodus verwendet die Punktleiste der PDF mit Originalseiten, Gliederung und gemeinsamen Lesezeichen. Die Einstellungen bieten EPUB-Typografie, Ränder, Scrollen und Blättern ohne Zuschnitt.
- Die Stifttaste markiert direkt im Lesetext. Für Freihandstriche, Radieren, Textfelder und Bereiche erscheint die Originalseite. Nach Abwahl des Werkzeugs kehrt der Lesetext zurück.
- Beim fortlaufenden Scrollen orientieren sich Linie und Hilfskreis an der Seite unter der bisherigen Lesekante (#124).
- Der optionale BOOX-Vollrefresh wartet auf eine geänderte und stabil gezeichnete Ansicht (#114).

## 1.1.11-beta.348 — Motero Beta

- Der PDF-Lesemodus lädt seine Analyse aus dem jeweiligen App-Verzeichnis. Die Prozentanzeige lässt sich zum Abbrechen antippen. Bei einem Startfehler ist ein neuer Versuch möglich.
- Auf der PDF-Punktleiste haben Kapitel und Lesezeichen größere Trefferflächen. Die Pfeilmenüs enthalten auch farbige Lesezeichen. Ziehen wählt weiter einzelne Seiten.
- Die Farbauswahl schließt die Markierungsauswahl. Der aktive Pointer fängt passive Stiftkontakte ab. Die Stifttaste verwendet beim Werkzeugwechsel die eingestellten Stift- und Radiererwerte.
- BOOX kann nach dem Blättern per Taste und nach Wisch- oder Scrollgesten einen Vollrefresh anfordern. Motero fasst kurz aufeinanderfolgende Anfragen zusammen.

- Das Langdruckmenü eines PDF-Anhangs bietet neben „Dokument teilen“ auch „PDF mit Anmerkungen exportieren“. Motero erzeugt dafür eine separate PDF-Datei und öffnet den Android-Teilen-Dialog. Das Teilen-Symbol in den Reader-Einstellungen entfällt.

## 1.1.11-beta.347 — Motero Beta

- EPUBs behalten ihre seitlichen Ränder auch auf späten Seiten langer Kapitel und nach dem Drehen des Geräts. In der Doppelseitenansicht bleibt der Rand frei vom Text der Folgeseite (#119).
- Gespeicherte und neu gesetzte PDF-Lesezeichen erscheinen in ihrer Farbe am Punkt der richtigen Seite in der Dot-Leiste (#120).
- PDF-Suchtreffer springen direkt zur gewählten Stelle, auch im zugeschnittenen Einzelseitenmodus. Derselbe Treffer lässt sich erneut aufrufen.
- Web-Snapshots und der PDF-Lesemodus halten die Lesestelle beim Ändern der Ansichtsgröße oder beim Zoomen.
- Das Original-PDF lässt sich aus den Reader-Einstellungen teilen. Die Anmeldeschaltflächen bleiben bei niedriger Bildschirmhöhe erreichbar.

## 1.1.11-beta.346 — Motero Beta

- Aktive Quick Tags in der schwebenden Annotationsleiste haben dieselbe Hintergrundfarbe wie im Annotationsfenster. Mehrere Tags lassen sich nacheinander umschalten. Eine Farbwahl oder ein Tipp daneben schließt die Leiste.

- Ein Stifttipp neben einem ausgewählten Highlight löst die Auswahl auch nach einer Bereichsänderung. Die EPUB-Fortschrittsanzeige am unteren Rand ignoriert im Pointer-Modus Stifttipps.

- Der BOOX-Vollrefresh nach Seitentastendruck verwendet das aktive Android-Fenster. Der Reader wartet bei PDFs auf die sichtbaren Seiten der aktuellen Leseeinheit. In den eReader-Einstellungen lässt sich der Vollrefresh direkt testen (#114).

- PDF-Lesezeichen hängen an der Papieroberkante, solange sie sichtbar ist. Ist sie beim Lesen verdeckt, hängt das Ersatzfähnchen bündig am oberen Bildschirmrand und bleibt beim Öffnen der Farbpalette gleich breit (#53).
- Jeder Punkt der PDF-Dot-Bar steht für eine konkrete Seite. Kapitel und Lesezeichen sitzen auf ihren Seitenpunkten. Bei langen PDFs öffnen die Pfeile die Navigation zu Seiten und Kapiteln außerhalb des Ausschnitts. Bei kurzen PDFs wird die Leiste schmaler.

## 1.1.11-beta.345 — Motero Beta

- PDF-Lesezeichen verwenden die Darstellung aus Main mit Bildschirmanker beim Lesen und Seitenanker in der Zoomübersicht. Die Beta-Farbwahl bleibt verfügbar (#53).
- Nach dem Markieren mit der Stifttaste schließt ein Außentipp die schwebende Annotationsleiste in PDF und EPUB. Eine begonnene Markierung folgt dem Stift nach Loslassen der Taste bis zum Abheben.
- EPUB-Fähnchen sind etwas länger. Die Farbpalette in PDF und EPUB beginnt mit etwas mehr Abstand zur Oberkante.
- Die Sprungpfeile erscheinen nur bei sichtbarer Reader-Toolbar.
- Die Ziffernpaare im Homescreen-Shortcut haben mehr Abstand. Dokument-Widgets zeigen die größere Jahreszahl oder das Symbol im oberen Drittel und brechen Kurztitel, vollständigen Titel oder Autorenangabe darunter um.

## 1.1.11-beta.344 — Motero Beta

- PDF-Gliederung und Lesezeichen in der Dot-Bar verwenden die Reader-Navigation. Der Gliederungssprung bereitet die Zielseite auch im zugeschnittenen Einzelseitenmodus vor (#100, #117).
- Die PDF-Fahne behält bei seitlichem Zuschnitt ihren Abstand zur sichtbaren Papierkante (#53).
- Im Pointer-Modus wählt ein Stift-Langdruck mit gehaltener Taste vorhandene Highlights aus. Die Auswahlgriffe lassen sich anschließend mit der Stiftspitze ziehen (#82).
- Das Tablet-Annotationsfenster schließt beim Löschen seiner Annotation. Die EPUB-Auswahlgriffe berücksichtigen Satzzeichen an Inline-Grenzen. Fehlerhafte PDF-Tag-Daten lassen die bisherigen Tags bestehen (#71, #61, #22).

- Protect Reader berücksichtigt die sichtbaren Auswahlgriffe am Bildschirmrand und hält die Auswahl bei einem abgefangenen Android-Zurücksignal während der Bearbeitung.
- Die PDF-Übersicht hält die Ausgangsseite beim Herauszoomen in der Mitte, soweit der Scrollbereich das zulässt.
- Die schwebende Annotationsleiste kann die farbigen Quick Tags der Bibliothek anzeigen.
- BOOX bietet einen optionalen Vollrefresh nach Navigation per Taste. Die Freigabe auf echter Hardware steht aus.

- Die Lupe zeigt vorhandene farbige Markierungen in PDF beim Erstellen und Verändern einer Auswahl sowie in EPUB beim Ziehen der Auswahlgriffe.

- Beim fortlaufenden PDF-Lesen füllt Motero automatisch verfügbare Zeilen oder Spalten. Vertikal und Horizontal wählen die Scrollrichtung. Bisherige „Wrapped“-Einstellungen werden als Vertikal übernommen.

- Die PDF-Fortschrittsleiste zeigt die Gliederung und farbige Lesezeichen. Beim Öffnen liegt die aktuelle Position möglichst bei einem Drittel. Anfang und Ende des Dokuments bleiben direkt erreichbar.
- PDF-Lesezeichen-Fähnchen sind länger. Wenn ein seitlicher Zuschnitt das Fähnchen verdeckt, rückt es entlang der sichtbaren PDF-Oberkante nach innen.

## 1.1.11-beta.343 — Motero Beta

- PDF-Lesezeichen hängen oben rechts an ihrer Seite. Wenn der Zuschnitt oder Scrollen das Fähnchen verdeckt, zeigt die Leseansicht ein Ersatzfähnchen für den sichtbaren Leseabschnitt. Die EPUB-Farbpalette gibt beim Öffnen alle Farbfelder frei (#53, #98).
- Vertikal fortlaufende PDFs behalten beim Nachladen von Zuschnitten ihre gemeinsame Mittelachse. Der automatische Zuschnitt unterscheidet Randmarker von eingebetteten Akademie-Zitaten auf dünn gesetzten Seiten (#70, #101).
- Unter „eReader Controls“ lässt sich für PDFs die Fortschrittsleiste anstelle der Seitenvorschau wählen. Die Seitenzählung bleibt sichtbar, und die Kapitelübersicht liegt darüber (#100).
- Die EPUB-Fortschrittsanzeige hält das Sprungziel nach dem Ziehen und friert den Inhalt beim Ausblenden ein. Die obere Navigation erhält Vorrang vor den Dokumentgesten. Das Annotationsfenster übernimmt die gespeicherte Farbe nach einer Änderung über die schwebende Leiste (#94–#97).
- Das Dokument-Widget kann das eingebettete EPUB-Cover zeigen. EPUB-Cover und PDF-Seiten füllen das Widget mit mittigem Zuschnitt. Startbildschirm-Verknüpfungen zeigen größere, ausgefüllte rote Jahresziffern (#84, #85, #99).

## 1.1.11-beta.342 — Motero Beta

- Bei grauem Stiftsymbol navigiert der Stift. Bei blauem Symbol ohne ausgewähltes Werkzeug bleibt der Dokumentkontakt passiv. Die gedrückte Taste markiert in beiden Modi in der Standardfarbe. Ein kurzer Tastentipp öffnet die vorhandene Markierung oder die Fähnchenpalette. Expliziter Stift und Radierer tauschen bei gehaltener Taste ab dem ersten Kontakt (#11, #47, #82).
- Lesezeichen hängen am oberen Ansichtsrand mit 32 dp Abstand zur rechten Kante. In der PDF-Übersicht folgen sie der Größe und Kante ihrer Seite. Die kompaktere Palette färbt das Fähnchen beim Tippen vor dem Einrollen um (#53).
- Die EPUB-Fortschrittsleiste verwendet Bildschirmseiten des aktuellen Layouts. Beim Öffnen liegt die aktuelle Position möglichst bei einem Drittel. Langdruck und Ziehen wählen eine Seite mit dezenter Haptik. Kapitel und Lesezeichen behalten ihre Textziele und öffnen die Menüs im Reader-Stil (#41, #86, #88).
- EPUB speichert unabhängige obere und untere Ränder. Ein Rücksprung nach internen Links stellt die vorherige Textstelle wieder her (#87, #89).
- Das Anhangsmenü zeigt ein konturiertes Haus. Dokument-Widgets können PDF-Seite eins oder zwei darstellen. Die Jahresziffern auf Verknüpfungen sind größer (#83, #84, #85).

## 1.1.11-beta.341 — Motero Beta

- Das PDF-Fähnchen der gerade gelesenen Seite hängt am oberen Ansichtsrand. In der Zoomübersicht folgt jedes Fähnchen der zugehörigen PDF-Seitenkante. Im EPUB bleibt das Fähnchen unabhängig vom Textabstand am oberen Leserahmen. Der Langdruck öffnet die Farbpalette im Fähnchen.
- Die zuletzt gespeicherte Fähnchenfarbe gilt für neue Lesezeichen. Die Farbauswahl der Annotationsleiste steuert im neutralen Modus die Textmarkierungen.
- Die EPUB-Leiste springt zum Kapiteltext oder zum gespeicherten Lesezeichenanfang. Bei deckungsgleichen Einträgen öffnet sie eine Auswahl.
- Die Stifttaste unterdrückt im neutralen Modus die WebView-Textauswahl und steuert die Direktmarkierung. Der automatisch gewählte PDF-Stift wechselt beim Drücken vorübergehend zum Radierer. BOOX-Geräteprüfung steht aus.
- Neue Dokument-Widgets belegen 1×1 Felder. Sie zeigen gefüllte Symbole oder das Jahr als vier Ziffern im 2×2-Raster. Im Anhangsmenü kennzeichnet ein Haus die Startbildschirm-Verknüpfung. Diese zeigt das Jahresraster und den Autorennamen, sofern vorhanden.
- Beim EPUB-Langdruck bleibt die Farbpalette im Fähnchen. Das Fähnchen liegt in PDF und EPUB deckend über Markierungen.
- Ein Außentipp schließt die Annotationsleiste und hebt die Auswahl auf. PDF-Auswahlgriffe behalten Satzzeichen an Wortgrenzen bei. PDF-Vorschau, Lupe und gespeicherte Markierung verwenden dieselbe Farbe.
- Der automatische PDF-Zuschnitt erkennt auch gestückelte Editionsmarker in wechselnden Randspalten. Einbeziehen und Ausschließen ändern die Randanzeige, während Fußnoten erhalten bleiben.

## 1.1.11-beta.339 — Motero Beta

- Schrift und Seite bleiben beim Stiftkontakt ohne aktives Werkzeug an Ort und Stelle. Beim Ziehen mit gedrückter Stifttaste markiert Motero in der gewählten Standardfarbe. Androids natives Signal ergänzt die Erkennung der Radierertaste (#10, #47, #52).
- Breitere PDF- und EPUB-Lesezeichen folgen der sichtbaren Dokumentkante. Das Fähnchen rollt bei gleicher Breite aus. Mit `Bookmark` getaggte Notizen zeigen in der Seitenleiste ihre eigene Fähnchenfarbe (#53).
- Für lange EPUBs zeigt die Fortschrittsleiste einen Kapitelausschnitt mit Sprüngen an beiden Rändern und einer flüssigeren Trefferauswahl (#54).
- Das Anhangsmenü zeigt ein Symbol für die Startbildschirm-Verknüpfung. Im Launcher lassen sich Motero-Dokument-Widgets mit eigenem Symbol und Beschriftung für heruntergeladene PDFs und EPUBs konfigurieren (#55, #56).

## 1.1.11-beta.338 — Motero Beta

- Erster separater Beta-Build mit den Reader-Änderungen aus Build 337, einschließlich der Farbauswahl direkt im PDF-Lesezeichen-Fähnchen. Motero Beta verwendet das eigene Paket `org.zotero.android.beta` und eigene lokale Daten.

## 1.1.11 — Build 337

- Ein langer Druck oben rechts verlängert das PDF-Lesezeichen-Fähnchen und zeigt darin die neun Zotero-Farben. Die Auswahl ändert das Lesezeichen auf der aktuellen Seite. Im E-Reader-Modus öffnet und schließt das Fähnchen sofort (#7).

## 1.1.10 — Build 336

- EPUBs bleiben im Querformat zwischen Navigationsleiste und Displayausschnitt mittig. Die PDF-Vorschauleiste verteilt Vorschaubilder bündig über die verfügbare Breite (#46, #18).
- Die Stifttaste wechselt vorübergehend zwischen Stift und Radierer. Bei geöffneter Werkzeugleiste ohne aktives Werkzeug zeigt der Stift auf den Text und markiert beim Ziehen mit gedrückter Taste direkt. Die erste Stifteingabe im PDF kann den gespeicherten Zeichenstift aktivieren (#47, #11).
- Lesezeichen erkennen das Tag `Bookmark` und ältere Notizen. Neue Lesezeichen verwenden die gespeicherte Standardfarbe. Vorhandene Lesezeichen behalten ihre eigene Farbe (#4).
- Der EPUB-Fortschrittsstreifen zeigt Kapitel und Lesezeichen. PDF- und EPUB-Dokumente lassen sich an den Startbildschirm heften. Auf Wunsch öffnet Motero beim Start das letzte verfügbare Dokument (#41, #13, #14).

## 1.1.9 — Build 335

- PDF- und EPUB-Annotationen speichern Quick Tags und gewöhnliche Tags bei Bearbeitungen in derselben Datenbanktransaktion.
- PDF-Einzelseiten und Spreads lassen bei echtem Überstand eine begrenzte Bewegung quer zur Leserichtung zu.
- Ein erneuter Tipp auf eine ausgewählte Annotation öffnet das Popup. Beim Ziehen der Griffe helfen Lupe und Wortgrenzen; Satz- und Sonderzeichen bleiben einzeln wählbar.
- Die Stiftradierer-Logik verarbeitet Loslassen und Abbruch auch über Bedienelementen. Geräteprüfung auf BOOX steht aus.
- Der automatische Zuschnitt erkennt getrennte Teile gescannter Kopfzeilen, nahe Randsterne sowie mit dem Text verschmolzene römische Randzahlen besser.

## 1.1.8 — Build 334

- Automatischer PDF-Zuschnitt mit getrennten Breitenprofilen für Fließtext, Kapitelanfänge, Listen, Scans und Spalten. Unsichere Seitenränder bleiben geschützt; bereits sichtbare Rahmen bleiben beim Nachlernen stabil.
- Lokale Papierhelligkeit bei Textscans berücksichtigen. Ein dunkler, vom Inhalt getrennter Buchfalz wird entfernt. Kurze Trennlinien und schwache Randzeichen werden bei Bedarf in einem kleinen Streifen genauer geprüft.
- In der manuellen Crop-Vorschau lassen sich der erkannte Inhalt, Kopf- und Fußzeilen, Randverweise und der automatische Rahmen einblenden. Manuelle Zuschnitte und automatische Geometrie werden weiterhin separat gespeichert.
- Laufende Seitenzahlen auch an der Textkante erkennen. PDF.js-Speicherbereinigung und Analyse-Rendering zeitlich trennen.
- Beim Vergrößern oder Verkleinern einer PDF-Markierung oder Unterstreichung den Zitattext zusammen mit dem markierten Bereich speichern.

## 1.1.7 — Build 333

- Schwarzes Reading-Assist-Oval mit Zeicheneffekt, besserer Zeilenwahl und globalem Schalter. Die Markierung erscheint bei teilweise sichtbaren Fit-to-Width-Seiten.
- PDF- und EPUB-Zentrierung, kleinere PDF-Seitenabstände, achsentreues Finger-Scrollen, stabile Spread-Fähnchen und ausgerichteter Stiftbreitenregler.
- Seitenvorschau mit begrenzter Navigation, zuverlässiger Abschluss von WebView-Aufrufen bei Renderer-Verlust und sofortige Vorschau-Aktualisierung beim Themewechsel.
- Falsches Aufklappen von Tablet-Kollektionen behoben. Download-Fortschrittsmeldungen und Prüfsummenberechnung reduziert.

[Details und Prüfgrenzen](docs/READER_333.md)

## 1.1.6 — Build 332

- Zotero-Trennlinie zwischen Quick Tags und Kommentar bei Highlights/Underlines wiederherstellen.
- Dokumentauswahl nach einer Sidebar-Auswahl nicht erneut zentrieren; verbrauchtes Sprungziel entfernen. Quickbars bei verspäteten Layout-Scrollereignissen anhand ihrer sichtbaren Ankerposition erhalten. Echte Navigation und Bearbeitung behalten das bisherige Ausblendverhalten.
- Seitenwechselpfeil durch ein kurzes Oval um das erste sichtbare Wort unter der Scroll-Hilfslinie bzw. auf der neuen Seite ersetzen. Keine neue Zeichenfläche oder gespeicherte Annotation; im E-Reader-Modus ohne Animation. Alter Pfeilcode bleibt in der Git-Historie von Build 331 erreichbar. [Details](docs/READER_332.md).

## 1.1.5 — Build 331

- Toolbar-Hüllen gemeinsam aus sichtbaren Werkzeugen berechnen: PDF 344/392 dp, EPUB 248/296 dp, jeweils ohne/mit Redo und auf den verfügbaren Platz begrenzt. Werkzeuge vertikal zentrieren; Farben und Regler derselben Breite zuordnen. Redo erst zeigen, wenn die animierte Breite ausreicht.
- Seitenwechselpfeil oben auf 72 dp vergrößern, mit 40 % Deckkraft über PDF-Highlights zeichnen und weiterhin ohne eigene Tippfläche belassen.
- Bookmark-Fähnchen weiter einrücken und unter dem Statusleistenbereich halten, einschließlich sicherem Startabstand vor Ankunft der Insets. Tippbereich auf kurzen Querformaten einschließen; verdeckte Seitenfähnchen durch den Bildschirmindikator ersetzen.
- Öffnen der Werkzeugleiste synchronisiert den Zeiger-Modus, sodass Stift-Drag-Highlighting ohne ausgewähltes Zeichenwerkzeug möglich bleibt.
- Tablet-Popups: Farben/Quick Tags vor dem Kommentarfeld zeigen, Vorschauhöhe an den tatsächlichen Dialog anpassen und Zitatstrich in der aktuellen Markierungsfarbe zeichnen. Suchlupe nur bei aktiver Suche blau.
- Sidebar mit einmaliger WebView-Größenänderung und anschließender Positionsanimation öffnen/schließen. Reader-Unterbaum bei Rotation erhalten, um vermeidbare Renderer-Neustarts zu verhindern.
- Auswahl und Jump zu Annotationen zuerst über die zugeschnittene Seitensteuerung führen; verzögerte/veraltete Sprünge nicht nachträglich auf eine andere Seite anwenden. Jump wartet bei geschlossener Tablet-Sidebar auf die neue Viewportgröße. [Details und Grenzen](docs/READER_331.md).

## 1.1.4 — Build 330

- Reader-Navigationsgraph über Rotation erhalten und globale Öffnungssperre durch den tatsächlichen Backstack ersetzen; neue Reader lassen sich nach Graph-/Activity-Wechseln wieder öffnen.
- Protect reader zusätzlich auf Hardware-Back/Escape anwenden, einschließlich gepaarter Tastenausgaben; Tastatur und modale Einstellungen behalten ihre Bedienung. Der ausdrückliche Toolbar-Ausgang bleibt frei.
- EPUB-Textausrichtung mit Blocksatz und einstellbarer Schriftdicke; Buchschrift und vorhandene Fett-/Kursiv-Auszeichnungen erhalten. Verbleibenden Zeilenplatz symmetrisch auf den Seitenrahmen verteilen.
- Auf breiteren Werkzeugleisten direkten Redo-Button und alle Zeichenfarben anzeigen. Stiftgrößen unten in 0,1-/0,25-Schritten, oben gröber abstufen; vorhandene Striche nicht umschreiben.
- Stift-Tipps in PDF-/EPUB-Quickbars vom Zeichnen trennen. Sichtbaren PDF-Zuschnitt mit eigenem Rahmen/Schatten abheben; enger Spread-Abstand und größere Continuous-Zwischenräume bleiben erhalten.
- Größeres Bookmark-Fähnchen am physischen PDF-Seiteneck darstellen; zusätzlich einen passiven Bildschirmindikator zeigen, wenn es außerhalb des sichtbaren Zuschnitts liegt. Gespeicherte Positionen bleiben unverändert.
- In Jumped am letzten Scrollstopp einen transparenten Pfeil zum nächsten PDF-Blatt zeigen; weder vor einer weiteren Textspalte noch am Dokumentende. [Umfang und Grenzen](docs/READER_330.md).

## 1.1.3 — Build 329

- Kopfzeilen auch über Bibliografien, Registern und Bildseiten an Schrift, Seitenzahl und dünner Trennlinie erkennen; römische Kopf-Folios von Randreferenzen unterscheiden.
- Randsterne und Punkte auch bei verbundenen Textläufen und fehlender OCR erkennen. Include/Exclude steuert Randreferenzen; echte Fußnoten und große Randabbildungen bleiben erhalten. Abgeleiteten Geometriecache erneuern.
- Lila zwischen Blau und Pink in die gemeinsame Farbleiste einordnen. Stiftstärke in festen 0,5-Punkt-Schritten von 0,5 bis 25 speichern.
- Born-Original direkt geprüft; Leviathan-/Kant-Originale überschreiten die 32-MiB-Übertragungsgrenze. Dafür gezielte Strukturregressionen, keine Behauptung vollständiger Originalprüfung. [Details](docs/READER_329.md).

## 1.1.2 — Build 328

- Filter-Downloadleiste an die Sammlungsleiste angleichen; Crop-Bedienung auch ohne Notch unter der Statusleiste halten.
- Stylus-Einstellungen bildschirmfüllend mit passenden Systemleisten; Page Turning direkt in Reader Controls statt auf einer Unterseite.
- Vollbreite Stiftpalette mit allen Farben und separater Größenregelung.
- Doppeltipp aktiviert die gewählte Textspalte in Jumped; SmartScroll behält den Fokus. Begrenztes stabiles Seitenraster vermeidet Detail-Nachzeichnen im Spaltenmodus.
- In Continuous einen klaren Hintergrundstreifen zwischen Seiten vorsehen, ohne den inneren Spread-Abstand zu verändern. [Umfang und Grenzen](docs/READER_328.md).

## 1.1.1 — Build 327

- Zurück-Pfeil im Reader schließt auf Telefonen und Tablets wieder das Dokument, auch wenn Protect reader aktiviert ist. Der ausdrückliche Ausgang umgeht den Android-System-Zurück-Dispatcher; Schutz und das gezielte Schließen von Suche/Sidebar/Auswahl bleiben bestehen.
- Regression mit aktivem Android-Zurück-Callback und ohne Dispatcher; Update-Prüfungen von Build 326. Reader, PDF.js, Datenformate und Signatur unverändert.

## 1.1 — Build 326

- Gemeinsame PDF-/EPUB-Haltezeit 200 ms; Page Turning unter Reader Controls und Reader-/Stylus-Einstellungen mit vorhandenen Zotero-UI-Komponenten.
- Optionaler Schutz fängt System-Zurück im Reader ab; Dialoge, Suche und Auswahl bleiben gezielt schließbar. Größerer oberer rechter EPUB-Bookmark-Bereich.
- Untere Leiste: erst verbreitern, dann Inhalte wechseln; beim Verkleinern erst Inhalte wechseln. Reihenfolge folgt den tatsächlichen Gerätebreiten.
- Schnellpalette oberhalb von Markierungen; EPUB-Notizen an der tatsächlichen Tippstelle verankern, auch ohne Hover.
- Kopftext mit Trennlinie, Autorenlisten, eng anliegende Randsterne und Download-/Lizenzhinweise besser erkennen. Sichtbare Leserahmen nach Hintergrundlernen nicht neu zoomen/verschieben.
- Nach Zwei-Finger-Gesten den tatsächlichen Kontaktzustand übernehmen, auch wenn ein Touch-Ende beim Layoutwechsel verloren geht; nach Übersichtssprüngen genau das Lese-Seitenpaar wiederherstellen.
- README und Featureplan für Motero 1.1 aktualisiert; bestehende Engine, Signatur und Datenformate erhalten. [Umfang und Grenzen](docs/READER_326.md).

## 1.0.10 — Build 325

- Rechte Spalte stabil halten; Spaltenlesen auf Jumped begrenzen und Continuous-Wischen auf die Leserichtung beschränken.
- Wechselnde Kopfzeilen mit Seitenzahl/Trennlinie besser erkennen; leere Seiten an benachbarte physische Leserahmen anpassen, auch bei manuellen Zuschnitten.
- Gemeinsame Appearance-Auswahl Light/Snow/Sepia/Dark/Black/Automatic mit getrennt gemerkten hellen/dunklen Varianten und passenden Seitenzwischenräumen.
- Notiz-Farbpalette nach Platzieren/Löschen erhalten; größere unsichtbare Highlight-Endpunktziele für PDF/EPUB.
- EPUB-Fortschritt als reine Einblendung unter der Schnellpalette; größere, eingerückte Bookmarks, feinere Zeilenhöhe und brauchbarer negativer Randbereich.
- Bestehende Engine, Signatur und Datenformate erhalten. [Umfang und Prüfgrenzen](docs/READER_325.md).

## 1.0.9 — Build 324

- Kürzere gemeinsame PDF-/EPUB-Haltegeste; Stylus-Einstellungen per langem Druck auf den oberen Stift statt in Appearance.
- EPUB-Ränder mit sicherem Standard und negativen Werten bis zum Bildschirmrand; größere, unverdeckte Bookmark-Fähnchen und vom Textfeld unabhängige obere rechte Ecke.
- Desktop-Seitenfarben Default/Snow/Sepia/Dark/Black für PDF/EPUB, im E-Reader-Modus ausgenommen.
- Spreads mit allen Page-Fitting-Optionen; direktes Rendern beim Umschalten und zuverlässige Zentrierung auch nach Rückkehr aus der Übersicht.
- Continuous-Volume-Scrolling über Seitengrenzen; Jumped behält SmartScroll.
- Konservative Spaltenerkennung für Text und klare Scans; Fit to Width und Leserichtung links → rechts → nächste Seite, ohne die PDF zu verändern.
- Bestehende Engine, Signatur und Synchronisationsformate erhalten. [Umfang und Grenzen](docs/READER_324.md).

## 1.0.8 — Build 323

- Stabile EPUB-Auswahl über Zeilenabstände, getrennte Halte-/Werkzeuggesten und automatisch ausgeblendete Bearbeitungspalette mit runderen Griffen.
- Gemeinsame Leseeinheit für Odd-/Even-Spreads: Zuschnitt, Zentrierung, Jumped/Hardware-Wechsel und Übersicht in allen Scrollrichtungen.
- Gebündelte Vorschau-Aktualisierung, gezielte WebView-Updates, Raster-Crop-Worker und kompakte, ergebnisgleiche Bildanalyse.
- Kleinere E-Reader-/Low-RAM-Budgets, Speicherwarnungen, priorisierte Hintergrundarbeit und weniger unnötige EPUB-Layouts.
- PDF.js, Daten-/Synchronisationsformate und Signatur unverändert. [Prüfumfang](docs/READER_323.md).


## 1.0.7-322 — 2026-11-11

- Restore EPUB page swipes beginning on text: the pending drag-highlight gesture releases navigation rather than consuming pointer-up. Annotation handles, long holds and palette dismissal retain their priority.
- EPUB has independent top/bottom margins, a stable symmetric reading frame outside system/cutout areas, and a sidebar positioned below the shared toolbar so its bookmark filter is accessible.
- Limit Android's JavaScript thumbnail images to 32 entries and an 8 MiB budget (a single oversized requested image may exceed that budget). Metadata and render IDs survive eviction; missing images render again on demand.
- Learn crop models from text first, then process raster samples sequentially. Reuse unchanged whole-document page layouts, retain all frame/viewport invalidations, and yield between background samples.
- In E-Reader mode, use immediate top-toolbar visibility and a smaller adjacent-page preparation radius; pause background crop work during touch input and briefly afterward while foreground navigation stays available.
- PDF.js, production signing identity, annotation formats and stored manual crops are unchanged. [Scope and measurements](docs/READER_322.md).

- Published and independently verified: 382 reader tests, 43 engine pixel cases, 145 Android tests and 20 browser suites pass. Signed API 31/35 updates from 303/321 retain data and UID; old-key updates are rejected. APK signature, embedded sources, complete source archive, tag and checksums match. [Evidence](qa/build322/).

## 1.0.6-321 — 2026-11-10

- Touch editing of existing PDF highlights, underlines, area boxes and notes; EPUB range editing and anchored note movement, preserving annotation IDs and Undo.
- EPUB drag highlighting with the shared PDF quick palette, upper-right black bookmark flags and floating controls that do not reflow text.
- EPUB margins slider and font choices; remove the redundant progress settings section while retaining footer-tap cycling. Clear stale resize blur/scale on resume, preserve anchors during font reflow and cancel disposed work.
- Move E-Reader and text-selection controls into global Reader controls; keep Stylus at the end of Appearance. Add optional reader-only Back edge protection and ordinary hardware-key scrolling in library lists.
- Respect gesture-navigation clearance below Downloaded Files.
- Include/Exclude recognizes isolated marginal stars and dots. Text fitting retains the full non-fitting page axis; Text + crop clips both axes. The PDF.js pin and production signing identity are unchanged.


- Published and independently verified: 378 reader tests, 43 engine pixel cases, 144 Android tests and 18 browser suites passed. Signed API 31/35 updates from 303/320 retain data and UID; old-key updates are rejected. APK signature, embedded sources, source archive, immutable tag and checksums match. [Evidence](qa/build321/).

## 1.0.5-320 — 10. November 2026 — Motero 1.0.5

- PDF.js auf den von Zotero Reader verwendeten Stand `5f95f712` (5.7.330) aktualisiert. Eingebettete Schriften erhalten keine zusätzliche künstliche Fett-/Kursivzeichnung; semantische Schriftmerkmale bleiben für die Textanalyse verfügbar.
- Offizielle Unterstützung für bereichsweise Textfärbung einschließlich Theme-Kontrast, Überlagerungen und abgebrochener Renderaufträge übernommen. Keine neue Farbautomatik für vorhandene Annotationen aktiviert.
- Client, Worker und Viewer gemeinsam gepinnt; Build verhindert gemischte Versionen, abweichende Quellstände und fehlende Android-WebView-Kompatibilität. Schrift-/WASM-/CMap-Pakete und andere Laufzeitdateien unverändert.
- Zusätzliche Engine-Pixeltests und Browserprüfungen für eingebettete Schriften, Light/Dark Mode, Textauswahl und Renderabbrüche. Bestehende Cropping-, Jump-/SmartScroll-, Bookmark-, Toolbar-, EPUB- und Stiftregressionen bleiben Teil der Freigabeprüfung.

- Veröffentlicht und unabhängig geprüft: 365 Reader-, 43 Engine-Pixel-, 141 native Tests und 16 Browser-Suiten einschließlich 19 offizieller Viewer-Fälle bestanden. API-31/35-Updates von 303/319 erhalten Daten und UID, alte Schlüssel abgewiesen; Signatur, Quellen, Tag und Prüfsummen stimmen. [Nachweise](qa/build320/).

## 1.0.4-319 — 10. November 2026 — Motero 1.0.4

- Lokales E-Reader-Profil für die App und den Reader mit stärkeren Kontrasten und sofortigen Übergängen; vorhandene Theme-Auswahl bleibt bestehen.
- Tragbare Stifteingabe mit Pointer-Eigentum, Handballenschutz, Finger-Navigation oder explizitem Finger-Zeichnen; Hold/Toggle-Radierertasten und Eingabediagnose. Abgebrochene gemischte Stift-/Fingergesten können den Berührungsschutz nicht festhalten; normale Finger-Abbrüche bekommen keine Zusatzverzögerung.
- Gezielte offizielle Zotero-Korrekturen für Undo/Redo, Auswahlgriffe, Stifterkennung, fertige Ink-Pfade und Schriftinitialisierung. Hintergrundanalyse pausiert beim Schreiben.
- Bestehende Cropping-, Jump-/SmartScroll-, Bookmark-, Toolbar-, Theme- und EPUB-Funktionen bleiben regressionsgeprüft; PDF.js/Runtime unverändert.
- BOOX-Vorschau-Schnittstelle vorbereitet, echte SDK-Anbindung bis zur Lizenz-/Hardwareprüfung deaktiviert. Details: [E-Reader und Stift](docs/E_READER_AND_STYLUS.md).

- Veröffentlicht und unabhängig geprüft: 365 Reader-, 141 native Tests und 15 Browser-Suiten bestanden; API-31/35-Updates von 303/318 erhalten Daten und UID, alte Schlüssel abgewiesen. Signatur, Quellen, Tag und Prüfsummen geprüft. [Nachweise](qa/build319/).

## 1.0.3-318 — 9. November 2026 — Motero 1.0.3

- Neue Randmaskierungen gepufferter Seiten werden auch bei unverändertem Seitenrahmen sofort gezeichnet. Die Layout-Optimierung behält ihre gezielten Stiländerungen; der inkrementelle Renderer erhält weiterhin die erforderliche Aktualisierung.
- Veröffentlicht und unabhängig geprüft: 333 Reader-Tests, 125 native Tests und 14 Browser-Suiten bestanden. Signatur, Quellen und Prüfsummen stimmen; beide API-31/35-Gates erhalten Daten und UID bei Updates von 303 und 317. Alle Cropping-, Performance- und Bedienungsänderungen aus 317 enthalten.

## 1.0.2-317 — 9. November 2026 — Motero 1.0.2

- Jumped: kurze Seiten bleiben zentriert; lange Seiten beginnen vorwärts oben und rückwärts unten. SmartScroll und erneutes Fitting behalten den Lesebereich statt die Mitte der nächsten Seite zu übernehmen.
- Zuschnitt erkennt Kopf-/Fußzeilen anhand Position, Schriftmerkmalen, Abständen und Seitenfolgen; römische Folien und lokale Kapitelwechsel ergänzt. Fußnoten und größere Überschriften bleiben geschützt. Neue Geometrie-Cachegeneration verwirft veraltete Automatik-Ergebnisse.
- Reine Textseiten umgehen die zusätzliche Rasteranalyse, sobald PDF.js-Zeichenoperationen Grafiken, Scans und komplexe Inhalte ausschließen. Bei fehlenden optionalen Randverweisen genügt ein gemeinsames Analyseergebnis. Raster-Fallback und Pixelgrenzen bleiben erhalten.
- Aktuelle/sichtbare Seiten vor Nachbarn vorbereiten, einen Analyseplatz für Vordergrundarbeit freihalten und vorhandene gültige Zuschnitte bei neuer Layout-Erkennung erhalten. Unveränderte Seiten benötigen keine erneuten Stiländerungen; Positionskorrektur vermeidet erzwungene Layout-Lesezugriffe.
- Manueller Editor berücksichtigt gemessene Bedienelemente, Systemabstände und seitliche Ausschnitte, bricht schmale Bedienzeilen um und begrenzt Vorschaupixel auch bei ungewöhnlichen Formaten.
- PDF-Tipp bei offener Drag-Highlight-Leiste schließt ausschließlich diese Leiste; keine zusätzliche Toolbar-, Bookmark- oder Blätteraktion. Gemeinsame Symbolspalte richtet alle Annotations-Seitenlabels gleich aus.
- Zusätzliche Regressionen und lokale, begrenzte Performance-Messwerte. Details und Quellen: [Cropping and scrolling](docs/CROPPING_AND_SCROLLING.md). Physische BOOX-/Pixel-Prüfung und Kontosync bleiben separat.

## 1.0.1-316 — 9. November 2026 — Motero 1.0.1

- Veröffentlicht und unabhängig geprüft: 314 Reader-Tests, 125 Android-Tests, 13 Browser-Suiten und beide API-31/35-Updates bestanden. Signatur, Quellen und Prüfsummen stimmen. Zusätzlicher nativer Eingabetest durch Emulator-Start-/Grafikprobleme blockiert; physische UI-Prüfung und Kontosync separat.

- Jumped zentriert die Leseseite nach Wischen, Randtippen, direktem Seitensprung und Rückkehr aus der Übersicht. Breitenanpassung richtet nicht mehr am oberen Rand aus; ohne Zuschnitt erhalten erste/letzte kurze Seiten genügend Darstellungsraum zum Zentrieren.
- Jump-to im Kopf aller Annotationskarten, ausgewählt und nicht ausgewählt, direkt links neben den drei Punkten. Sprung schließt Sidebar, Werkzeugleisten und Annotationsdialoge und erhält die Fit-Einstellung.
- Im Bookmark-Schnellfilter ersetzt bei nicht ausgewählten Bookmarks der rote Löschknopf die drei Punkte; nach Auswahl stehen wieder Jump-to und die drei Punkte bereit. Löschberechtigungen bleiben wirksam.
- Menüaktionen richten sich ausdrücklich an die angeklickte Karte, auch wenn eine andere Annotation ausgewählt ist. Lange Seitenlabels lassen beide Aktionen sichtbar.
- Die freie Fläche im Sidebar-Kopf fängt Berührungen ab; darunterliegende PDFs erhalten dort keine Klicks. Im schwebenden Reader-Kopf bleiben die freien Zwischenräume unverändert.
- Patch-Release mit unveränderter Paket- und Signieridentität, höherem Android-Code 316 und Update-Prüfung von Build 315.

## 1.0.0-315 — 9. November 2026 — Motero 1.0

- Veröffentlicht und unabhängig geprüft: 314 Reader-Tests, 123 Android-Tests, 13 Browser-Suiten und beide API-31/35-Updates bestanden. Prüfsummen, Quellen und Produktionssignatur stimmen; physische Sicht-/Animations- und Kontosync-Prüfung separat.

- „Jumped“ und „Continuous“ direkt unter Scrolling: freie Bewegung wie bisher oder vollständige Seitenwechsel per Wischgeste, mit einer sichtbaren Leseseite. Zwei-Finger-Zoom und antippbare Seitenübersicht bleiben erhalten, unabhängig von Scrollrichtung und Zuschnitt.
- Undo ganz links im Annotationsdock, Redo per langem Druck und barrierefreier Langdruck-Aktion. Verlauf und Redo-Verfügbarkeit werden zwischen Reader und Android übertragen.
- Runde Farbfeld-Rückmeldung und weißer Auswahlring wie im Annotationsdialog; keine zusätzlichen Haken auf den Hashtag-Kürzeln. Vier verschiebbare Farben und ein dauerhaft erreichbares violettes Feld, mit einrastender Palette und adaptiver Breite.
- Dock-Breite wird vor dem Werkzeugwechsel angepasst, auch beim Verkleinern auf breiten E-Readern. Statusleisten-Abdeckung folgt Reader-Theme und Toolbars; im Vollbild bleibt kein reservierter oder abgedeckter PDF-Streifen zurück.
- Erster stabil benannter Release „Motero 1.0“. Ältere Releases werden als Alpha gekennzeichnet; bestehende Tags, APK-Dateien und Signaturen bleiben erhalten. Android-Buildnummer steigt auf 315, aktuelle Update-Basis ist Build 314.

## 1.0.0-314 — 9. November 2026

- Veröffentlicht und unabhängig heruntergeladen geprüft: 312 Reader-Tests, 122 native Tests, zwölf Browser-Suites und beide API-31/35-Update-Prüfungen bestanden. Signatur, Quellen und Prüfsummen stimmen überein; native Sichtprüfung wegen lokaler Emulator-Grafikprobleme begrenzt.

- Vollständig radierte Striche werden sofort im lokalen Annotationsmodell und Undo-Verlauf entfernt; die Rückmeldung aus Android ist keine Voraussetzung mehr für die sichtbare Löschung.
- Reihenfolge im Dock: Notiz, Text, Undo, Bereich, Stift, Radierer, Farbe. Bereich direkt links vom Stift; Stift/Radierer/Farbe bilden eine zusammenhängende Gruppe.
- Vorschau bleibt beim Werkzeugwechsel montiert; Breite und Unterkante bleiben beim Zurückwechseln stabil.
- Obere Symbolgruppen gleiten beim Öffnen/Schließen der Sidebar in derselben Komponentenstruktur zum Rand; Hintergrund und Ecken werden mitgeführt.
- „Fit relative to“ direkt unter „Content cropping“ und vor „Page fitting“, nur bei Automatic und Breiten-/Höhenanpassung. Manual verwendet immer den gewählten Rahmen; die automatische Bezugswahl bleibt gespeichert.
- Appearance-Menü mit Systemabstand und zusätzlichem unteren Scrollraum.
- Bookmark-Sprung mit oberem Kreisbogen; Spiegelung an einer vertikalen Achse kehrt die Richtung um und lässt den Bogen oben.
- Bookmark-Fähnchen etwas größer, bei gleichen PDF-/Sync-Koordinaten und bisheriger Deckkraft.
- PDF-Vollbild ohne reservierten Statusleistenbereich; native Bedienelemente behalten ihre sicheren Abstände.
- Unteres Dock fährt mit festem Navigationsleistenabstand direkt an die endgültige Position.
- Dark-Mode-Miniaturen: weißes Originalpapier wird genau einmal durch den PDF.js-Theme-Blender eingefärbt; Browserprüfung misst Textkontrast.
- Gestrichelte Scroll-Hilfslinie verschwindet nach fünf Sekunden; ein neuer Hinweis startet eine neue Frist.
- Farbauswahl im Schnellmenü mit hervorgehobener Farbkachel nach Zotero Desktop, ohne fontabhängigen Haken im Farbkreis.


## 1.0.0-313 — 9. November 2026

- Veröffentlicht und unabhängig heruntergeladen geprüft: 308 Reader-Tests, 122 native Tests, zwölf Browser-Suites und beide API-31/35-Update-Prüfungen bestanden; Produktionssignatur, Quellen und Prüfsummen stimmen überein.

- „Fit relative to“ bei Breiten-/Höhenanpassung wieder sichtbar und wirksam; explizite Bezugsfläche wird gespeichert. Bestehende Fit-Einstellungen bleiben bis zu einer neuen Auswahl erhalten.
- Manual-Cropping-Auswahl zeigt beim erneuten Öffnen den gespeicherten Dokumentmodus; veraltete Einstellungswerte werden nicht erneut angewendet.
- Die aktuelle Seite erhält auch nach normalen Seitenwechseln ein Vorschaubild und wird bevorzugt gerendert. Feste Vorschauplätze verhindern nachträgliche Breitenänderungen.
- Gemeinsames unteres Dock mit fester Höhe und Unterkante, abgestimmtem Breitenwechsel und vertikalem Austausch von Seitenvorschau und Annotationswerkzeugen.
- Farbfeld öffnet eine zweite Werkzeugzeile mit Zotero-Palette und Größenreglern. Flächen- und Strichradierer sind direkt umschaltbar; Strichradierer erfasst auch schnell gezeichnete Segmente und erhält andere Striche.
- Neuer schräg gebogener Sprungpfeil für Bookmarks. Paketkennung und Produktionssignatur unverändert; aktuelle Update-Basis ist Build 312.

## 1.0.0-312 — 8. November 2026

- Veröffentlicht und unabhängig geprüft: 305 Reader-Tests, 119 native Tests, zwölf Browser-Suites und beide echten API-31/35-Updates bestanden; Signatur, Quellen und Prüfsummen stimmen überein.
- Entfernte PDF-Miniaturseiten werden nach einem Neustart des Readers oder seines Renderers erneut angefordert. Die gewünschten Seitenindizes bleiben erhalten, während alte Bilddaten weiterhin verworfen werden. Eine native Regression reproduziert den Fehler vor der Korrektur.
- Enthält alle Reader-UI-, Zuschnitt-, Speicher- und Stiftverbesserungen aus Build 311. Die Update-Prüfung verwendet Build 311 als aktuelle Vorgängerversion; Signierer und Paketkennung bleiben unverändert.

## 1.0.0-311 — 8. November 2026

- Gespeichertes Reader-Theme gilt vor dem ersten HTML-Bild; explizites Light/Dark wird nicht mehr vom System-Theme überschrieben. Status- und Navigationssymbole folgen dem Reader, Vorschaubilder werden bei Themewechsel zuverlässig erneuert.
- Unteres PDF-Werkzeug-Dock ersetzt bei aktiviertem Stift Seitenvorschau und Seitenzahl: Notiz, Text, Stift, Radierer, Bereich, Undo und Farbfeld. Einheitliche Außenrundung und erreichbare Touchflächen.
- Content-Cropping-Auswahl im Stil der übrigen Einstellungen. Kompakter nativer Crop-Kopf, neutraler Hintergrund und auf die PDF-Seite begrenzte Abdunklung; größere unsichtbare Greifflächen am Rahmen.
- Bookmark-Sprung mit gebogenem Rechtspfeil. Nur schwarze semantische Bookmarks erhalten das Fähnchen, auf der PDF mit 70 % und in der Liste mit voller Deckkraft. Normale Notizen und vorhandene andere Bookmark-Farben bleiben erhalten.
- Zuschnitt lernt aus verteilten und lokalen Seiten. Geometrie und numerisches Modell werden begrenzt zwischengespeichert. Analyse-Pixel, Vorschau-Speicher und Warteschlangen sind begrenzt; gültige Ergebnisse bleiben beim Nachlernen erhalten.
- Zuschnitt-Regressionsprüfungen schützen unterschiedliche Seitenformate und später eintreffende lokale Evidenz; bei Stiftkontakt wird nicht neu positioniert.
- Stifteingabe erhält kurze Striche, Endpunkte und gesammelte Eingabe bei Abbruch; veränderte Zeichenobjekte werden pro Frame aktualisiert und unveränderte wiederverwendet. Forschungsstand und weitere gerätespezifische Schritte: [Reader-Review](docs/READER_OPTIMIZATIONS.md).

## 1.0.0-310 — 8. November 2026

- Verhindert einen verzögerten, künstlichen Pointer-down nach priorisierten Randtipps oder Lesezeichen-Shortcuts bei sichtbarer Reader-Leiste. Der wartende Toolbar-Tap wird dabei vollständig abgebrochen; er startet nach dem Seitenwechsel keine neue Geste.
- Zusätzliche Timer-Regression reproduziert den Fehler vor der Korrektur und verhindert ein Wiederauftreten. Die Funktionen aus Build 309 bleiben enthalten.
- Update-Prüfungen umfassen nun Build 309 als aktuelle Vorgängerversion; Signierer und Paketkennung bleiben unverändert.
- Veröffentlicht und unabhängig heruntergeladen geprüft: 290 Reader-Tests, 118 native Tests, elf Browserprüfungen und beide API-31/35-Update-Prüfungen erfolgreich. Signatur, Quellen und Prüfsummen stimmen überein.

## 1.0.0-309 — 8. November 2026

- Neue Lesezeichen sind schwarz. Bestehende Farben bleiben erhalten. Der obere rechte Shortcut schaltet das Lesezeichen der zentrierten Leseseite um, auch wenn Fragmente anderer Seiten sichtbar sind.
- Im Lesezeichenfilter bieten nicht ausgewählte Karten einen direkten Seitensprung und einen roten Löschknopf. Ausgewählte Karten behalten das normale Bearbeitungsmenü. Die untere Filterleiste sitzt etwas tiefer.
- Schmalere Blätterbereiche: 12 % der Breite, maximal 64 CSS-Pixel. Randtipps haben vor Highlights Vorrang; Links und längere Auswahlgesten bleiben bedienbar.
- Zwei Finger zeigen die Originalseiten. Nach dem Herauszoomen bleibt eine Übersicht mit mindestens zwei vollständig sichtbaren Seiten offen; sonst kehrt der Reader zum Lesefit zurück. Ein Seitentipp stellt den Fit wieder her.
- „Content cropping“ trennt Automatic und Manual vom Seiten-Fitting. Manuelle Rahmen bleiben beim Wechsel zur Automatik gespeichert. Speichern verändert weder Fit noch Scrollmodus; Off zeigt das unbeschnittene Papier.
- Manueller Zuschnitt mit nativen Zotero-Material-Bedienelementen, gemessenen Vorschauabständen und denselben funktionierenden Ziehgriffen. Auswahl-Lupe mit größerem Kontext.
- Verbesserte Erkennung getrennter Kant-Randfolien und isolierter unterer Seitenzahlen; Fußnoten und zentrale Überschriften bleiben geschützt.
- EPUB-Fortschritt durch Antippen oder im Menü umschaltbar: Position und Prozent, ausgeblendet, Position, Prozent. Gespeicherte Darstellung; stabiler Viewport ohne alten Toolbar-Abstand. Gespeichertes Theme gilt beim Öffnen, zusätzliche WebView-Verdunkelung deaktiviert.
- Aktuelle Seiten warten nicht auf acht Nachbaranalysen. Priorisierte, deduplizierte Analyse mit maximal zwei laufenden Aufgaben, begrenztem Cache und zusammengefassten Layout-Aktualisierungen. Schnelle Blätterfolgen behalten ihr Endziel.
- Bei beendetem WebView-Renderer einmal kontrolliert an der gespeicherten Lesestelle neu laden, bei wiederholtem Ausfall manueller Neustart. Der gemeldete Geräteabsturz ist ohne Geräteprotokoll keiner einzelnen Ursache sicher zuzuordnen.
- Release prüft zusätzlich das Update von Build 308 samt Datenerhalt. Die bisherigen API-31/35-Migrations- und Signaturprüfungen bleiben bestehen.

## 1.0.0-308 — 7. November 2026

- PDF-Zuschnitt bleibt beim Ein-Finger-Scrollen erhalten. Sichtbare Seiten und ihr Puffer werden vorbereitet; zugeschnittene Inhaltsrahmen bestimmen den Seitenabstand, statt die unsichtbaren Papierränder mitzuscrollen. Das gilt für Vertical, Horizontal und Wrapped.
- Zwei Finger zeigen vorübergehend die vollständigen PDF-Seiten. Nach dem letzten Loslassen werden Lesestelle, Zentrierung und eingestellter Zuschnitt/Zoom wiederhergestellt.
- Seitliche römische Kant-Verweise sowie zusammenhängende Verlags-/Download-Wasserzeichen werden besser erkannt. Fußnoten bleiben durch Regressionen geschützt.
- Manueller Zuschnitt: echte Touch-Klicks auf Übernehmen, Abbrechen, Zurücksetzen und Vorschauseiten repariert; native Reader-Leisten während des Editors ausgeblendet. Überarbeitete Oberfläche mit Zotero-Farben, kompaktem Kopf und klarer Seitenbereichsauswahl; Android-Zurück bricht den Editor ab.
- Eigener Lesezeichenfilter neben der Annotationssuche, unabhängig von der Lesezeichenfarbe. Bestehende graue Lesezeichen bleiben erkennbar, neue sind blau; Karten zeigen Seite sowie Datum und weitere gespeicherte Angaben ohne redundanten Lesezeichen-Präfix.
- Größere Annotationsfilterleiste mit Abstand zur Android-Gestenleiste.
- Übersicht: Seitentipp stellt den Lesefit auch in Vertical und Horizontal wieder her.
- Schriftgrößenregler mit Prozentanzeige für EPUB und Text-Lesemodus; Einstellung wird gespeichert und tatsächlicher Textzoom zurückgemeldet.
- Prüfung: 282 Reader-Tests, 113 native Tests, zehn Browserprüfungen und elf Veröffentlichungs-/Signierprüfungen lokal bestanden; vollständige Original-Plessner-Prüfung über 116 Seiten. APK-Identität und eingebettete Quellen geprüft.
- Erfolgreiche Installation von Build 307 auf Pixel 8 mit GrapheneOS durch den Nutzer bestätigt. Die neuen Reader-Funktionen und BOOX-Bedienung benötigen weiterhin Rückmeldung vom Gerät.

## 1.0.0-307 — 7. November 2026

- Update-Konflikt beim Wechsel vom öffentlichen Testschlüssel zum privaten Motero-Schlüssel behoben: eigene neue Receiver-Berechtigung statt erneuter Deklaration der alten Signaturberechtigung.
- AndroidX-Receiver prüfen dieselbe neue Berechtigung auch auf Android 9–12. Der alte Schlüssel erhält weiterhin keine Signaturberechtigungs- oder Rollback-Rechte.
- APK-Prüfung kontrolliert gemeinsam Manifest, Schutzstufe und tatsächliche AndroidX-Strings im DEX-Code.
- Veröffentlichung setzt jetzt echte Android-Updateprüfungen auf API 31 und 35 voraus: ursprüngliches 303 installieren, 306-Konflikt reproduzieren, Update samt privatem Testdatensatz/UID prüfen und Updates/Berechtigungszugriff mit dem alten Schlüssel zurückweisen.
- Browser-Randtap-Prüfung wartet auf stabilen Readerzustand und abgeschlossene Navigation; Gesten- und Bookmark-Prüfungen bleiben erhalten. Lokal normal und mit zweifach gedrosselter CPU bestanden.
- Build 307 mit erfolgreichen echten Updateprüfungen auf Android API 31 und 35 veröffentlicht; Datenerhalt, unveränderte UID, App-Start und Abweisung alter Schlüssel geprüft. 276 Reader-Tests, 109 native Tests, zehn Browserprüfungen und sieben Veröffentlichungs-/Signierprüfungen bestanden. Physische Bestätigung auf GrapheneOS/BOOX steht aus.

## 1.0.0-306 — 7. November 2026

- Öffentliche Variante mit privatem Motero-Signierer, V3-Zertifikatsrotation, Android 9+ und deaktiviertem Debugging/Crash-Reporting; alter Testschlüssel ohne Rollback-Recht.
- GitHub baut ohne Signiersecret, prüft Quellen und veröffentlicht nur nach geschützter Signierung. Fehlende oder falsche Schlüssel stoppen den Release.
- Alte Test-Releases als private Entwürfe archiviert und das alte CI-Test-APK-Artefakt entfernt.
- Historie und Release-Anhänge auf bekannte Geheimnisse/persönliche Dateien geprüft; wiederholbare Veröffentlichungskontrolle ergänzt.
- ChatGPT-/Codex-Unterstützung offengelegt, übernommene Original-PRs eingeordnet und Zotero/Community ausdrücklich gewürdigt.
- Private GitHub-Signierung eingerichtet und Build 306 erfolgreich veröffentlicht; heruntergeladene APK erneut geprüft. 276 Reader-Tests, 109 native Tests, zehn Browserprüfungen und fünf Veröffentlichungs-/Signierprüfungen bestanden. Physischer Update-Test steht noch aus.

## 1.0.0-305 — 7. November 2026

- Tag-Vorschläge nach Häufigkeit im Dokument und in der Bibliothek; graue Ergänzung, einheitliches Bestätigen und ausdrückliche Neuanlage.
- Manueller PDF-Zuschnitt für alle, ungerade und gerade Seiten mit lokaler Speicherung pro Anhang.
- Randtippen in vertikalem, horizontalem und Wrapped-PDF-Modus; Bookmark-, Annotations- und Gestenvorrang bleiben erhalten.
- 276 Reader-Tests, 109 Android-Tests und zehn Browserprüfungen bestanden.
- Vollständigen Android-/Reader-Quellstand und nachvollziehbare Commits nach GitHub übernommen; Build-/Release-Workflow und Fork-Dokumentation vorbereitet.

## 1.0.0-304 — 6. November 2026

- Isolierte Footer samt Trennlinie erkennen, ohne Anmerkungen zu verlieren.
- Vollständigen Annotationstext per Tipp kopieren.
- EPUB-Restabschnitte und Kapitelgrenzen beim Blättern korrekt erreichen.
- Bookmarks durch erneutes Tippen entfernen.
- Aktuelle und beide Nachbarseiten gemeinsam für den Zuschnitt vorbereiten.
- Nach Fingerzoom zum gewählten Fit zurückkehren; vorübergehendes Verschieben bleibt möglich.

Ältere Funktionen und Prüfnachweise stehen in `FEATUREPLAN.md` und `qa/`. Physische Geräte- und echte Kontosync-Tests sind gesondert zu betrachten.

# KatiCAD

Rhino-Dateien (.3dm) im Browser öffnen, bearbeiten, als Layout drucken und speichern. Läuft auf iPhone, Android und PC, nach dem ersten Öffnen auch ohne Internet.

**App öffnen: https://katimur94.github.io/katicad/**

## Installieren
- **iPhone/iPad:** Link in Safari öffnen, Teilen, „Zum Home-Bildschirm“
- **Android:** Link in Chrome öffnen, Menü ⋮, „App installieren“
- **PC:** Link in Chrome oder Edge öffnen, Installieren-Symbol in der Adresszeile

Deine Dateien bleiben auf deinem Gerät. Es wird nichts hochgeladen.

## Aufbau
| Datei | Aufgabe |
|---|---|
| `app.js` | Dokument, Auswahl, Rückgängig, Eingabe, Bedienfelder, Layout, Druckdialog |
| `commands.js`, `commands2.js` | alle Befehle, Menüs und Symbole |
| `geo.js` | Rhino-Geometrie in Linien und Dreiecke umrechnen |
| `view.js` | Kameras und Zeichnen |
| `layout3dm.js` | Layouts und Details im Rhino-Dateiformat |
| `print.js` | Druckvorschau und PDF |
| `sw.js` | macht die App offline-fähig |

## Verwendete Bibliotheken
[rhino3dm](https://github.com/mcneel/rhino3dm) (MIT), [three.js](https://github.com/mrdoob/three.js) (MIT), [manifold](https://github.com/elalish/manifold) (Apache 2.0).

Kein Produkt von Robert McNeel & Associates. Rhino und Rhinoceros sind deren Marken.

## Rendern

KatiCAD hat einen eigenen Raytracer (Path Tracing auf der Grafikkarte, WebGL2): Sonnenstand nach Ort, Datum und Uhrzeit,
Wolken, Glas, Spiegelungen, leuchtende Lampen, Schnitte durchs Modell, Schärfentiefe. Über 50 Materialien mit echten Maßen,
die an den Ebenennamen erkannt oder von Hand zugewiesen werden. Bilder bis A3 in Druckqualität. Alles rechnet auf dem eigenen Gerät.

// ============================================================================
// commands.js – alle Befehle. Ein Befehl ist einfach eine Funktion, die
// nacheinander Fragen stellt und am Ende Geometrie erzeugt oder ändert:
//
//   run: async c => {
//     const a = await c.pt('Anfang der Linie');            // wartet auf Klick
//     const b = await c.pt('Ende der Linie', { base: a.p });
//     c.add('Linie', new c.R.LineCurve(P(a.p), P(b.p)));   // Objekt anlegen
//   }
//
// Neuen Befehl bauen: unten in makeCommands() eintragen, dann den Namen in
// MENUS / TABS aufnehmen und bei Bedarf in IC ein Symbol zeichnen.
// ============================================================================
import { V, P, A, sampleCurve } from './geo.js';
import { svg, fmt } from './app.js';
import { addMore } from './commands2.js';

// --- Symbole (24 x 24). Klassen: a = blau, r = rot, f = gefüllt, p = Punkt ---
const dot = (x, y) => `<circle class="p" cx="${x}" cy="${y}" r="1.9"/>`;
const cube = '<path class="f" d="M4 8l7-4 9 3v9l-7 5-9-4z"/><path d="M4 8l9 4 7-5M13 12v9"/>';
const IC = {
  Rendern: '<circle class="f" cx="12" cy="12" r="8.500"/><path class="a" d="M7.500 10a5 5 0 0 1 4-3.500"/><path d="M4.500 21h15"/>',
  Material: '<path class="f" d="M12 3a9 9 0 1 0 0 18c1.700 0 2-1.200 1.300-2.200-.9-1.300 0-2.800 1.700-2.800h2.500A3.500 3.500 0 0 0 21 12.500C21 7 17 3 12 3z"/><circle class="p" cx="8" cy="11" r="1.400"/><circle class="p" cx="11.500" cy="7.500" r="1.400"/><circle class="p" cx="16" cy="9.500" r="1.400"/>',
  Sonne: '<circle class="f" cx="12" cy="12" r="4"/><path class="a" d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100"/>',
  Kamera: '<path class="f" d="M3 7h11v10H3z"/><path class="a" d="M14 11l7-4v10l-7-4"/>',
  AnsichtSpeichern: '<path class="f" d="M3 6h18v12H3z"/><path class="a" d="M12 3v9M8.500 8.500L12 12l3.500-3.500"/>',
  Drucken: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3"/><path class="f" d="M7 14h10v7H7z"/>',
  Layout: '<path class="f" d="M3 5h18v14H3z"/><path d="M6 8h7v5H6zM13 15h6M13 17h6"/>',
  Detail: '<path d="M3 5h18v14H3z" opacity=".5"/><path class="f a" d="M7 8h9v7H7z"/>',
  Schriftfeld: '<path d="M3 5h18v14H3z"/><path class="f" d="M11 13h10v6H11z"/><path d="M11 16h10M16 13v6"/>',
  LayoutKopieren: '<path class="f" d="M3 8h14v11H3z"/><path d="M7 8V4h14v11h-4"/>',
  LayoutLöschen: '<path class="f" d="M3 5h18v14H3z"/><path class="r" d="M8 8l8 8M16 8l-8 8"/>',
  ExportierenAuswahl: '<path class="f" d="M4 14v6h16v-6"/><path class="a" d="M12 14V3M8 7l4-4 4 4"/>',
  BildSpeichern: '<path class="f" d="M3 5h18v14H3z"/><circle cx="8" cy="10" r="1.6"/><path d="M4 18l6-6 4 4 3-3 4 4"/>',
  Vollbild: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  Technisch: '<path d="M4 8l7-4 9 3v9l-7 5-9-4zM4 8l9 4 7-5M13 12v9" fill="none"/><path class="a" d="M4 8l9 4v9"/>',
  KurveDurchPunkte: '<path d="M3 17C5 6 9 6 12 12s6 6 9-5"/>',
  Trimmen: '<path d="M3 12h8"/><path class="r" d="M15 12h6" stroke-dasharray="2 2"/><path d="M13 3v18"/>',
  Splitten: '<path d="M3 12h7M16 12h5"/><path class="a" d="M13 4v16"/>',
  Verlängern: '<path d="M3 17l8-6"/><path class="a" d="M11 11l8-6M15 5h4v4"/>',
  Verrunden: '<path d="M4 20V12a8 8 0 0 1 8-8h8"/><path class="a" d="M4 12a8 8 0 0 1 8-8"/>',
  Fasen: '<path d="M4 20v-9l7-7h9"/><path class="a" d="M4 11l7-7"/>',
  EckenVerrunden: '<rect class="f" x="4" y="5" width="16" height="14" rx="5"/>',
  Teilen: '<path d="M4 18C8 4 14 20 20 6"/><circle class="p" cx="4" cy="18" r="1.9"/><circle class="p" cx="9" cy="11" r="1.9"/><circle class="p" cx="14.5" cy="12.5" r="1.9"/><circle class="p" cx="20" cy="6" r="1.9"/>',
  Umkehren: '<path d="M4 9h14l-4-4"/><path class="a" d="M20 15H6l4 4"/>',
  RohrUmKurve: '<path d="M4 20C4 9 9 7 20 6" stroke-width="6" opacity=".3"/><path class="a" d="M4 20C4 9 9 7 20 6"/>',
  Rotieren: '<path class="r" d="M12 2v20" stroke-dasharray="3 2"/><path class="f" d="M12 5c6 1 7 5 4 8s1 5 1 6h-5z"/><path class="a" d="M5 17c-3-2 0-4 3-4M8 11v4"/>',
  BoolescheVereinigung: '<path class="f" d="M4 4h10v6h6v10H10v-6H4z"/>',
  BoolescheDifferenz: '<path class="f" d="M4 4h10v6h-4v4H4z"/><path class="r" d="M10 10h10v10H10z" stroke-dasharray="2 2"/>',
  BoolescheSchnittmenge: '<path d="M4 4h10v10H4zM10 10h10v10H10z" opacity=".5"/><path class="f a" d="M10 10h4v4h-4z"/>',
  Drehen3D: '<path class="r" d="M5 21L19 3" stroke-dasharray="3 2"/><path class="a" d="M7 8a8 5 40 1 0 11 3M18 7v4h-4"/>',
  Orientieren: '<rect class="f" x="3" y="13" width="7" height="7"/><rect x="13" y="4" width="7" height="7" transform="rotate(25 16 8)"/><path class="a" d="M8 11c0-4 1-5 4-6"/>',
  Ausrichten: '<path class="a" d="M4 3v18"/><path class="f" d="M7 5h12v5H7zM7 14h8v5H7z"/>',
  AufKEbeneProjizieren: '<path class="f" d="M2 19l5-5h15l-5 5z"/><path d="M6 8c4-6 8 4 12-3"/><path class="a" d="M12 8v7M10 13l2 2 2-2"/>',
  Isolieren: '<circle class="f a" cx="12" cy="12" r="4"/><path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4"/>',
  EigenschaftenAnpassen: '<path class="f" d="M4 14l8-8 5 5-8 8H4z"/><path class="a" d="M14 4l6 6"/>',
  KEbene: '<path class="f" d="M3 17l5-7h13l-5 7z"/><path class="r" d="M3 17h9"/><path d="M3 17l4-6"/>',
  KEbeneHöhe: '<path d="M3 20l4-4h14l-4 4z" opacity=".5"/><path class="f" d="M3 10l4-4h14l-4 4z"/><path class="a" d="M12 18V9M10 11l2-2 2 2"/>',
  KEbene3Punkt: '<path class="f" d="M3 17l5-9h13l-5 9z"/><circle class="p" cx="3" cy="17" r="1.9"/><circle class="p" cx="16" cy="17" r="1.9"/><circle class="p" cx="8" cy="8" r="1.9"/>',
  KEbeneZurücksetzen: '<path class="f" d="M3 17l5-7h13l-5 7z"/><path class="a" d="M9 6a4 4 0 1 1 4 4M9 2v4h4"/>',
  ZoomFenster: '<path d="M3 3h13v10H3z" stroke-dasharray="3 2"/><circle class="f" cx="15" cy="14" r="4"/><path d="M18 17l4 4"/>',
  Bemaßung: '<path d="M4 20V7M20 20V7"/><path class="a" d="M4 9h16M7 6.500L4 9l3 2.500M17 6.500L20 9l-3 2.500"/>',
  BemaßungAusgerichtet: '<path d="M3 13l5 8M14 3l7 5"/><path class="a" d="M5 16L18 5M5 12v4h4M14 5h4v4"/>',
  BemaßungRadius: '<circle cx="12" cy="12" r="8.500"/><path class="a" d="M12 12l6-6M14 6h4v4"/>',
  Hinweislinie: '<path class="a" d="M4 20l7-10h9M4 20l1-5M4 20l4-3"/><path d="M13 6h7"/>',
  Schraffur: '<path class="f" d="M4 5h16v14H4z"/><path d="M4 12l7-7M4 18L17 5M10 19l10-10M16 19l4-4"/>',
  TextAuswählen: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="3 2" opacity=".6"/><path class="a" d="M8 8h8M12 8v9"/>',
  BemaßungenAuswählen: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="3 2" opacity=".6"/><path class="a" d="M7 8v8M17 8v8M7 12h10"/>',
  EbeneAuswählen: '<path class="f" d="M3 9l9-5 9 5-9 5z"/><path d="M3 14l9 5 9-5"/>',
  FarbeAuswählen: '<path class="f" d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
  TypAuswählen: '<rect class="f" x="3" y="3" width="8" height="8"/><circle cx="17" cy="7" r="4"/><rect class="f" x="3" y="13" width="8" height="8"/><path d="M13 21l4-8 4 8z"/>',
  NameAuswählen: '<path class="f" d="M3 4h9l9 9-8 8-10-9z"/><circle cx="8" cy="8.500" r="1.500"/>',
  DuplikateAuswählen: '<rect x="4" y="4" width="11" height="11"/><rect class="f a" x="9" y="9" width="11" height="11"/>',
  Winkel: '<path d="M20 19H4L15 5"/><path class="a" d="M13 19a9 9 0 0 0-3.500-7"/>',
  Radius: '<circle cx="12" cy="12" r="8.500"/><path class="a" d="M12 12h8.500"/>',
  PunktAuswerten: '<circle class="p" cx="8" cy="15" r="2.200"/><path d="M12 8h8M12 12h6" /><path class="a" d="M8 3v5M3 15h2"/>',
  Schwerpunkt: '<path class="f" d="M4 8l8-5 8 5v9l-8 4-8-4z"/><circle class="p" cx="12" cy="12.500" r="2.500"/>',
  Prüfen: '<circle class="f" cx="10" cy="10" r="6.500"/><path d="M15 15l6 6"/><path class="a" d="M7 10l2.500 2.500L13.500 8"/>',
  Neu: '<path class="f" d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>', Öffnen: '<path class="f" d="M3 19V5h6l2 3h8v3"/><path d="M3 19l3-8h16l-3 8z"/>', Speichern: '<path class="f" d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h8V4M7 20v-7h10v7"/>', Importieren: '<path class="f" d="M4 14v6h16v-6"/><path class="a" d="M12 3v11M8 10l4 4 4-4"/>',
  Rückgängig: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 0 1 0 10H8"/>', Wiederherstellen: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 0 0 0 10h6"/>',
  Punkt: dot(12, 12) + '<path d="M12 4v4M12 16v4M4 12h4M16 12h4" opacity=".5"/>', Linie: '<path d="M5 19L19 5"/>' + dot(5, 19) + dot(19, 5), Polylinie: '<path d="M4 18l5-11 5 8 6-10"/>' + dot(4, 18) + dot(9, 7) + dot(14, 15) + dot(20, 5), Kurve: '<path d="M4 18C6 4 14 22 20 6"/><path class="a" d="M4 18L7 7l8 11 5-12" opacity=".5"/>' + dot(4, 18) + dot(20, 6),
  Kreis: '<circle cx="12" cy="12" r="8"/>' + dot(12, 12) + dot(20, 12), Bogen: '<path d="M4 17a9 9 0 0 1 16 0"/>' + dot(4, 17) + dot(20, 17) + dot(12, 12.2), Rechteck: '<rect x="4" y="6" width="16" height="12"/>' + dot(4, 18) + dot(20, 6), Polygon: '<path d="M8 4.5h8l4 7.5-4 7.5H8L4 12z"/>' + dot(12, 12), Ellipse: '<ellipse cx="12" cy="12" rx="9" ry="5.5"/>' + dot(12, 12), Text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>', Textpunkt: '<rect class="f" x="3" y="7" width="18" height="10" rx="5"/><path d="M8 12h8"/>',
  Quader: cube, Kugel: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M3.5 12c3 4 14 4 17 0M12 3.5c-4 3-4 14 0 17"/>', Zylinder: '<path class="f" d="M5 6v12c0 4 14 4 14 0V6"/><ellipse cx="12" cy="6" rx="7" ry="2.8"/>', Kegel: '<path class="f" d="M12 3L4 18c1 4 15 4 16 0z"/><path d="M4 18c1-3 15-3 16 0"/>', Rohr: '<path class="f" d="M5 6v12c0 4 14 4 14 0V6"/><ellipse cx="12" cy="6" rx="7" ry="2.8"/><ellipse class="a" cx="12" cy="6" rx="3.8" ry="1.3"/>', Torus: '<ellipse class="f" cx="12" cy="12" rx="9.5" ry="6.5"/><path d="M8 11.5c1.5 2 6.500 2 8 0M9 12.500c1-1.300 5-1.300 6 0"/>',
  Extrudieren: '<path class="f" d="M5 19V9l7-3 7 3v10l-7 2z"/><path d="M5 9l7 2 7-2M12 11v10"/><path class="a" d="M12 5V1M10 3l2-2 2 2"/>', PlanareFläche: '<path class="f" d="M3 16L8 6h13l-4 10z"/>' + dot(3, 16) + dot(21, 6), RegelFläche: '<path class="f" d="M4 19C8 12 14 22 20 16V6C14 12 9 3 4 9z"/><path class="a" d="M9 6v10M15 9v10"/>', Vernetzen: '<path class="f" d="M4 5h16v14H4z"/><path d="M4 12h16M9 5v14M15 5v14M4 12l5-7M9 12l6-7M15 12l5-7M4 19l5-7M9 19l6-7M15 19l5-7" opacity=".8"/>',
  Verschieben: '<rect class="f" x="3" y="12" width="8" height="8"/><path class="a" d="M12 12l8-8M14 4h6v6"/>', Kopieren: '<rect class="f" x="3" y="10" width="10" height="10"/><rect x="10" y="4" width="10" height="10"/>', Drehen: '<path class="a" d="M19 12a7 7 0 1 1-3-5.700M16 2v5h-5"/>' + dot(12, 12), Skalieren: '<rect class="f" x="3" y="13" width="8" height="8"/><path d="M3 9V3h18v18h-6" opacity=".7"/><path class="a" d="M12 12l6-6M14 6h4v4"/>', Skalieren1D: '<rect class="f" x="3" y="8" width="7" height="8"/><path class="a" d="M12 12h9M18 9l3 3-3 3"/>', Spiegeln: '<path class="f" d="M9 6v12H3z"/><path d="M15 6v12h6z"/><path class="r" d="M12 3v18" stroke-dasharray="3 2"/>',
  Anordnung: [3, 10, 17].map(x => [3, 10, 17].map(y => `<rect class="f" x="${x}" y="${y}" width="4" height="4"/>`).join('')).join(''), AnordnungPolar: [0, 60, 120, 180, 240, 300].map(a => `<rect class="f" x="10" y="2" width="4" height="4" transform="rotate(${a} 12 12)"/>`).join('') + dot(12, 12), Versetzen: '<path d="M4 20V10a6 6 0 0 1 6-6h10"/><path class="a" d="M9 20v-9a2 2 0 0 1 2-2h9"/>',
  Verbinden: '<path d="M3 17l7-7"/><path class="a" d="M10 10l11 5"/><circle cx="10" cy="10" r="3"/>', Zerlegen: '<path class="f" d="M3 9l6-3v6l-6 3zM15 4l6 2v6l-6-2zM10 15l6-1 2 5-6 2z"/>', Gruppieren: '<path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4"/><rect class="f" x="6" y="7" width="7" height="6"/><circle class="f" cx="15" cy="15" r="3.500"/>', GruppierungAufheben: '<rect class="f" x="3" y="4" width="8" height="7"/><circle class="f" cx="17" cy="17" r="4"/><path class="r" d="M4 20L20 4"/>', Löschen: '<path class="f" d="M6 7l1 14h10l1-14"/><path d="M4 7h16M9 7V4h6v3"/>',
  Ausblenden: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><path class="r" d="M4 20L20 4"/>', Einblenden: '<path class="f" d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', Sperren: '<rect class="f" x="5" y="11" width="14" height="9"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', Entsperren: '<rect class="f" x="5" y="11" width="14" height="9"/><path d="M8 11V7a4 4 0 0 1 7.700-1.500"/>', PunkteEin: '<path d="M4 18C6 4 14 22 20 6"/><path class="p" d="M2 16h4v4H2zM5 4h4v4H5zM14 16h4v4h-4zM18 4h4v4h-4z"/>', PunkteAus: '<path d="M4 18C6 4 14 22 20 6"/><path class="r" d="M4 4l16 16"/>',
  AllesAuswählen: '<rect class="f" x="4" y="4" width="16" height="16" stroke-dasharray="3 2"/><path class="a" d="M8 12l3 3 5-6"/>', KeineAuswählen: '<rect x="4" y="4" width="16" height="16" stroke-dasharray="3 2"/>', AuswahlUmkehren: '<path class="f" d="M4 4h16L4 20z"/><path d="M4 4h16v16H4z"/>', KurvenAuswählen: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="3 2" opacity=".6"/><path class="a" d="M6 17c2-10 8 4 12-10"/>', FlächenAuswählen: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="3 2" opacity=".6"/><path class="f" d="M6 15l4-7h8l-3 7z"/>', PunkteAuswählen: '<rect x="3" y="3" width="18" height="18" stroke-dasharray="3 2" opacity=".6"/>' + dot(9, 9) + dot(15, 14), LetzteAuswählen: '<rect class="f" x="8" y="8" width="8" height="8"/><path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4"/>',
  ZoomGrenzen: '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><rect class="f" x="7" y="8" width="10" height="8"/>', ZoomAusgewählt: '<circle class="f" cx="10" cy="10" r="6.500"/><path d="M15 15l6 6"/><path class="a" d="M7 10h6M10 7v6"/>', ZoomAlles: '<path d="M3 3h18v18H3zM12 3v18M3 12h18"/><path class="a" d="M6 6h3v3H6zM15 6h3v3h-3zM6 15h3v3H6zM15 15h3v3h-3z"/>', '4Ansichten': '<path class="f" d="M3 3h18v18H3z"/><path d="M12 3v18M3 12h18"/>', MaxAnsicht: '<rect class="f" x="3" y="3" width="18" height="18"/><path class="a" d="M8 12V8h4M16 12v4h-4"/>',
  Drahtmodell: cube.replace('class="f" ', ''), Schattiert: cube.replace('class="f"', 'fill="currentColor" fill-opacity=".45"'), Gerendert: '<circle fill="currentColor" fill-opacity=".45" cx="12" cy="12" r="8.500"/><circle class="p" cx="9" cy="8.500" r="2"/>', Geistmodus: cube.replace('class="f"', 'class="f" stroke-dasharray="2 2"'), RasterUmschalten: '<path d="M3 8h18M3 16h18M8 3v18M16 3v18"/>',
  Abstand: '<path d="M4 6v12M20 6v12"/><path class="a" d="M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3"/>', Länge: '<path d="M4 16c4-14 9 6 16-8"/><path class="a" d="M4 21h16M6 19l-2 2 2 2M18 19l2 2-2 2"/>', Flächeninhalt: '<path class="f" d="M4 6h16v12H4z"/><path class="a" d="M9 15l3-6 3 6M10 13h4"/>', Volumen: cube + '<path class="a" d="M6 13l2 4 2-5"/>', BegrenzungsBox: '<path d="M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9" stroke-dasharray="3 2"/><circle class="f" cx="12" cy="12" r="3"/>', Hilfe: '<circle class="f" cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.300-1 .8-1 1.700M12 17v.1"/>',
};
export const icon = n => svg(IC[n] || cube);

// --- Menüs, Werkzeugleisten, Seitenleiste -----------------------------------
export const MENUS = [
  ['Datei', ['Neu', 'Öffnen', 'Importieren', '-', 'Speichern', 'ExportierenAuswahl', 'BildSpeichern', '-', 'Drucken', 'PDFExportieren', '-', 'Notizen', 'DokumentEigenschaften', 'Beispiel']],
  ['Bearbeiten', ['Rückgängig', 'Wiederherstellen', '-', 'InZwischenablage', 'Einfügen', 'Löschen', '-', 'Trimmen', 'Splitten', 'Verbinden', 'Zerlegen', '-', 'Gruppieren', 'GruppierungAufheben', '-', 'PunkteEin', 'PunkteAus', '-', 'Ausblenden', 'Einblenden', 'Isolieren', 'Sperren', 'Entsperren', '-', 'EigenschaftenAnpassen', 'Eigenschaften', 'Ebenen']],
  ['Auswahl', ['AllesAuswählen', 'KeineAuswählen', 'AuswahlUmkehren', 'LetzteAuswählen', '-', 'KurvenAuswählen', 'FlächenAuswählen', 'PunkteAuswählen', 'TextAuswählen', 'BemaßungenAuswählen', '-', 'EbeneAuswählen', 'FarbeAuswählen', 'TypAuswählen', 'NameAuswählen', 'DuplikateAuswählen']],
  ['Ansicht', ['Vollbild', '4Ansichten', 'MaxAnsicht', '-', 'ZoomFenster', 'ZoomGrenzen', 'ZoomAlles', 'ZoomAusgewählt', '-', 'Drahtmodell', 'Schattiert', 'Gerendert', 'Geistmodus', 'Röntgen', 'Technisch', 'Arktisch', '-', 'Oben', 'Vorne', 'Rechts', 'Perspektive', '-', 'KEbene', 'KEbeneHöhe', 'KEbene3Punkt', 'KEbeneZurücksetzen', '-', 'RasterUmschalten']],
  ['Kurve', ['Punkt', 'Linie', 'Polylinie', 'Kurve', 'KurveDurchPunkte', 'Kreis', 'Bogen', 'Ellipse', 'Rechteck', 'Polygon', '-', 'Versetzen', 'Verrunden', 'Fasen', 'EckenVerrunden', 'Verlängern', 'Teilen', 'Umkehren', 'AufKEbeneProjizieren']],
  ['Fläche', ['PlanareFläche', 'Extrudieren', 'RegelFläche', 'Rotieren', '-', 'Vernetzen']],
  ['Volumenkörper', ['Quader', 'Kugel', 'Zylinder', 'Kegel', 'Rohr', 'Torus', 'RohrUmKurve', '-', 'Extrudieren', 'Rotieren', '-', 'BoolescheVereinigung', 'BoolescheDifferenz', 'BoolescheSchnittmenge']],
  ['Transformieren', ['Verschieben', 'Kopieren', 'Drehen', 'Drehen3D', 'Skalieren', 'Skalieren1D', 'Spiegeln', 'Orientieren', '-', 'Ausrichten', 'Anordnung', 'AnordnungPolar']],
  ['Bemaßen', ['Bemaßung', 'BemaßungAusgerichtet', 'BemaßungRadius', 'Hinweislinie', '-', 'Text', 'Textpunkt', 'Schraffur']],
  ['Layout', ['Layout', 'Detail', 'Schriftfeld', '-', 'LayoutKopieren', 'LayoutLöschen', '-', 'Drucken', 'Modell']],
  ['Rendern', ['Rendern', '-', 'Material', 'Sonne', '-', 'Kamera', 'AnsichtSpeichern', '-', 'Gerendert', 'Arktisch', 'BildSpeichern']],
  ['Analysieren', ['Abstand', 'Winkel', 'Länge', 'Radius', 'PunktAuswerten', '-', 'Flächeninhalt', 'Volumen', 'Schwerpunkt', 'BegrenzungsBox', '-', 'Prüfen']],
  ['Hilfe', ['Hilfe', 'Beispiel']]];
const F = ['Neu', 'Öffnen', 'Speichern', 'Drucken', 'Rückgängig', 'Wiederherstellen'], Z = ['ZoomFenster', 'ZoomGrenzen', 'ZoomAlles', 'ZoomAusgewählt', '4Ansichten', 'MaxAnsicht', 'Vollbild'], M = ['Drahtmodell', 'Schattiert', 'Gerendert', 'Geistmodus', 'Technisch', 'RasterUmschalten'], KE = ['KEbene', 'KEbeneHöhe', 'KEbene3Punkt', 'KEbeneZurücksetzen'];
const TR = ['Verschieben', 'Kopieren', 'Drehen', 'Drehen3D', 'Skalieren', 'Skalieren1D', 'Spiegeln', 'Orientieren', 'Ausrichten', 'Anordnung', 'AnordnungPolar', 'AufKEbeneProjizieren'], CU = ['Punkt', 'Linie', 'Polylinie', 'Kurve', 'KurveDurchPunkte', 'Kreis', 'Bogen', 'Ellipse', 'Rechteck', 'Polygon'], CE = ['Trimmen', 'Splitten', 'Verlängern', 'Verrunden', 'Fasen', 'EckenVerrunden', 'Versetzen', 'Verbinden', 'Zerlegen', 'Teilen', 'Umkehren', 'PunkteEin', 'PunkteAus'], SO = ['Quader', 'Kugel', 'Zylinder', 'Kegel', 'Rohr', 'Torus', 'RohrUmKurve', 'Extrudieren', 'Rotieren', 'PlanareFläche', 'RegelFläche', 'BoolescheVereinigung', 'BoolescheDifferenz', 'BoolescheSchnittmenge', 'Vernetzen'];
const RE = ['Rendern', 'Material', 'Sonne', 'Kamera', 'AnsichtSpeichern', 'Gerendert', 'Arktisch', 'BildSpeichern'];
const SE = ['AllesAuswählen', 'KeineAuswählen', 'AuswahlUmkehren', 'KurvenAuswählen', 'FlächenAuswählen', 'PunkteAuswählen', 'TextAuswählen', 'BemaßungenAuswählen', 'EbeneAuswählen', 'FarbeAuswählen', 'TypAuswählen', 'NameAuswählen', 'DuplikateAuswählen', 'LetzteAuswählen'], ED = ['Löschen', 'Gruppieren', 'GruppierungAufheben', 'Ausblenden', 'Einblenden', 'Isolieren', 'Sperren', 'Entsperren', 'EigenschaftenAnpassen'], AN = ['Abstand', 'Winkel', 'Länge', 'Radius', 'PunktAuswerten', 'Flächeninhalt', 'Volumen', 'Schwerpunkt', 'BegrenzungsBox', 'Prüfen'], BE = ['Bemaßung', 'BemaßungAusgerichtet', 'BemaßungRadius', 'Hinweislinie', 'Text', 'Textpunkt', 'Schraffur'], LA = ['Layout', 'Detail', 'Schriftfeld', 'Drucken', 'LayoutKopieren', 'LayoutLöschen', 'Modell'];
export const TABS = [['Standard', [...F, 'Löschen', ...Z, ...M, 'Ausblenden', 'Einblenden', 'Sperren', 'Entsperren', 'Material', 'Rendern', 'Layout', 'Abstand', 'Hilfe']], ['Ansicht', [...Z, ...M, ...KE]], ['Rendern', RE], ['Auswählen', SE], ['Kurven', CU], ['Kurven bearbeiten', CE], ['Volumenkörper', SO], ['Transformieren', TR], ['Bearbeiten', ED], ['Bemaßen', BE], ['Layout und Druck', LA], ['Analyse', AN]];
export const SIDE = ['Punkt', 'Linie', 'Polylinie', 'Kurve', 'KurveDurchPunkte', 'Kreis', 'Bogen', 'Ellipse', 'Rechteck', 'Polygon', 'Trimmen', 'Splitten', 'Verrunden', 'Verlängern', 'Versetzen', 'Verbinden', 'Zerlegen', 'PunkteEin', 'PlanareFläche', 'Extrudieren', 'Quader', 'Kugel', 'Zylinder', 'Rohr', 'RohrUmKurve', 'Rotieren', 'BoolescheVereinigung', 'BoolescheDifferenz', 'Verschieben', 'Kopieren', 'Drehen', 'Skalieren', 'Spiegeln', 'Anordnung', 'Gruppieren', 'GruppierungAufheben', 'Bemaßung', 'Hinweislinie', 'Text', 'Schraffur', 'Abstand', 'Löschen'];
export const MOBILE = [['Kurven', CU], ['Bearbeiten', [...CE, ...ED]], ['Körper', SO], ['Transformieren', TR], ['Bemaßen', BE], ['Rendern', RE], ['Layout', LA], ['Auswählen', SE], ['Ansicht', [...Z, ...M, ...KE]], ['Messen', AN], ['Datei', ['Neu', 'Öffnen', 'Importieren', 'Speichern', 'Drucken', 'ExportierenAuswahl', 'BildSpeichern', 'Hilfe']]];

// --- Hilfen für Geometrie ---------------------------------------------------
const TAU = Math.PI * 2;
const circPts = (pl, o, r, n = 72, r2 = r) => Array.from({ length: n + 1 }, (_, i) => V.mad(V.mad(o, pl.x, r * Math.cos(i / n * TAU)), pl.y, r2 * Math.sin(i / n * TAU)));
// Achsenweise Zerlegung von (b - a) in der KEbene
const uvw = (pl, a, b) => { const d = V.sub(b, a); return [V.dot(d, pl.x), V.dot(d, pl.y), V.dot(d, pl.z)]; };
const rect4 = (pl, a, w, d) => { const b = V.mad(a, pl.x, w), c = V.mad(b, pl.y, d); return [a, b, c, V.mad(a, pl.y, d), a]; };

export function makeCommands(api) {
  const R = api.R, plane = (pl, o) => new R.Plane(P(o), P(pl.x), P(pl.y)), circle = (pl, o, r) => new R.ArcCurve(new R.Circle(plane(pl, o), r));
  const solid = b => { if (b && b.solidOrientation.value === R.BrepSolidOrientation.Inward.value) b.flip(); return b; };   // Normalen nach außen drehen
  const L = [], def = (n, en, run, o = {}) => L.push({ n, en, run, ...o }), now = { now: true };
  const CANCELLED = r => r.enter;
  // Radius abfragen: Zahl tippen oder Punkt zeigen
  const radius = async (c, o, prompt, prev, d) => { const pl = c.vp.pl, r = await c.pt(prompt, { base: o, num: true, def: d, preview: p => prev(V.dist(p, o)) }); return r.num ?? V.dist(r.p, o); };
  // Höhe abfragen: entlang der z-Achse der KEbene
  const height = async (c, pl, o, prompt, prev, extra = {}) => c.pt(prompt, { base: o, num: true, axis: { o, d: pl.z }, preview: p => prev(V.dot(V.sub(p, o), pl.z)), ...extra });
  const hv = (r, pl, o) => r.num ?? V.dot(V.sub(r.p, o), pl.z);

  // ---- Datei -------------------------------------------------------------
  def('Neu', 'New', c => c.fresh(), { ...now, key: 'Strg+N' }); def('Öffnen', 'Open', c => c.open(), { ...now, key: 'Strg+O', t: 'Öffnen …' }); def('Importieren', 'Import', c => c.import(), { ...now, t: 'Importieren …' }); def('Speichern', 'SaveAs', c => c.save(), { ...now, key: 'Strg+S', t: 'Speichern unter …' }); def('Beispiel', 'Sample', c => c.sample(), { ...now, t: 'Beispielmodell laden' }); def('Hilfe', 'Help', c => c.help(), { ...now, t: 'Bedienung' });
  def('Rückgängig', 'Undo', c => c.undo(), { key: 'Strg+Z' }); def('Wiederherstellen', 'Redo', c => c.redo(), { key: 'Strg+Y', s: 'Wiederh.' });

  // ---- Kurven ------------------------------------------------------------
  def('Punkt', 'Point', async c => { const r = await c.pt('Position des Punkts'); c.add('Punkt', new R.Point(P(r.p))); });
  def('Linie', 'Line', async c => { const a = await c.pt('Anfang der Linie'), b = await c.pt('Ende der Linie', { base: a.p, preview: p => [[a.p, p]] }); c.add('Linie', new R.LineCurve(P(a.p), P(b.p))); });
  const chain = async (c, first, min, prev, more = {}) => {  // gemeinsame Punkt-Schleife für Polylinie und Kurve
    const q = [(await c.pt(first)).p];
    for (; ;) {
      const opts = { ...(q.length >= 3 ? { Schließen: null } : {}), ...(q.length > 1 ? { Rückgängig: null } : {}), ...more };
      const r = await c.pt(q.length < min ? 'Nächster Punkt' : 'Nächster Punkt. Enter zum Beenden', { base: q[q.length - 1], own: q.length >= 3 ? [q[0]] : [], enter: q.length >= min, opts, preview: p => prev([...q, p]) });
      if (r.enter) return { q, closed: false }; if (r.opt === 'Rückgängig') { q.pop(); continue; } if (r.opt === 'Schließen') return { q, closed: true };
      if (V.dist(r.p, q[q.length - 1]) < 1e-9) continue; if (q.length >= 3 && V.dist(r.p, q[0]) < 1e-9) return { q, closed: true }; q.push(r.p);
    }
  };
  def('Polylinie', 'Polyline', async c => { const { q, closed } = await chain(c, 'Anfang der Polylinie', 2, p => [p]); if (closed) q.push(q[0]); c.add('Polylinie', q.length === 2 ? new R.LineCurve(P(q[0]), P(q[1])) : new R.PolylineCurve(q.map(P))); });
  def('Kurve', 'Curve', async c => {
    const mk = (q, cl) => R.NurbsCurve.create(cl, Math.min(3, q.length - 1), q.map(P));
    const { q, closed } = await chain(c, 'Anfang der Kurve (Kontrollpunkte)', 2, p => p.length < 3 ? [p] : [sampleCurve(mk(p, false))[0].p, p]);
    c.add('Kurve', mk(q, closed && q.length > 3));
  });
  def('Kreis', 'Circle', async c => { const o = (await c.pt('Mittelpunkt des Kreises')).p, pl = c.vp.pl; let dia = false; for (; ;) { const r = await c.pt(dia ? 'Durchmesser' : 'Radius', { base: o, num: true, opts: { [dia ? 'Radius' : 'Durchmesser']: null }, preview: p => [circPts(pl, o, V.dist(p, o)), [o, p]] }); if (r.opt) { dia = !dia; continue; } const x = r.num !== undefined ? r.num / (dia ? 2 : 1) : V.dist(r.p, o); if (!(x > 0)) throw Error('Radius muss größer als 0 sein.'); return c.add('Kreis', circle(pl, o, x)); } });
  def('Bogen', 'Arc', async c => {
    const a = (await c.pt('Anfang des Bogens')).p, b = (await c.pt('Ende des Bogens', { base: a, preview: p => [[a, p]] })).p, mk = p => { const n = V.cross(V.sub(b, a), V.sub(p, a)); return V.len(n) < 1e-9 ? null : new R.ArcCurve(new R.Arc(P(a), P(p), P(b))); };
    const r = await c.pt('Punkt auf dem Bogen', { preview: p => { const k = mk(p); return [k ? sampleCurve(k)[0].p : [a, b]]; } }), k = mk(r.p); if (!k) throw Error('Die drei Punkte liegen auf einer Geraden.'); c.add('Bogen', k);
  });
  def('Ellipse', 'Ellipse', async c => { const o = (await c.pt('Mittelpunkt der Ellipse')).p, pl = c.vp.pl, a = (await c.pt('Ende der ersten Achse', { base: o })).p, x = V.norm(V.sub(a, o)), y = V.cross(pl.z, x), r1 = V.dist(a, o), q = { x, y }; const r = await c.pt('Ende der zweiten Achse', { base: o, num: true, preview: p => [circPts(q, o, r1, 72, Math.abs(V.dot(V.sub(p, o), y)) || 1e-6)] }), r2 = r.num ?? Math.abs(V.dot(V.sub(r.p, o), y)); if (!(r1 > 0 && r2 > 0)) throw Error('Achsen müssen länger als 0 sein.'); c.add('Ellipse', R.NurbsCurve.createFromEllipse(new R.Ellipse(new R.Plane(P(o), P(x), P(y)), r1, r2))); });
  // Rechteck in der KEbene; Zahl tippen = Länge, danach Breite
  const rectangle = async (c, prompt1) => {
    const a = (await c.pt(prompt1)).p, pl = c.vp.pl, r = await c.pt('Andere Ecke oder Länge', { base: a, num: true, preview: p => { const d = uvw(pl, a, p); return [rect4(pl, a, d[0], d[1])]; } });
    let w, d; if (r.num !== undefined) { w = r.num; const q = await c.pt('Breite', { base: a, num: true, def: Math.abs(w), preview: p => [rect4(pl, a, w, uvw(pl, a, p)[1])] }); d = q.num ?? uvw(pl, a, q.p)[1]; } else [w, d] = uvw(pl, a, r.p);
    if (Math.abs(w) < 1e-9 || Math.abs(d) < 1e-9) throw Error('Länge und Breite müssen größer als 0 sein.'); return { a, w, d, pl };
  };
  def('Rechteck', 'Rectangle', async c => { const { a, w, d, pl } = await rectangle(c, 'Erste Ecke des Rechtecks'); c.add('Rechteck', new R.PolylineCurve(rect4(pl, a, w, d).map(P))); });
  let sides = 6; def('Polygon', 'Polygon', async c => { let o; for (; ;) { const r = await c.pt('Mittelpunkt des Polygons', { num: true, opts: { SeitenAnzahl: sides } }); if (r.p) { o = r.p; break; } if (r.num >= 3) sides = Math.round(r.num); else { const n = await c.num('Anzahl der Seiten', { def: sides, min: 3 }); sides = Math.round(n.num); } } const pl = c.vp.pl, mk = p => { const [u, v] = uvw(pl, o, p), r = Math.hypot(u, v), a = Math.atan2(v, u); return Array.from({ length: sides + 1 }, (_, i) => V.mad(V.mad(o, pl.x, r * Math.cos(a + i % sides * TAU / sides)), pl.y, r * Math.sin(a + i % sides * TAU / sides))); }; const r = await c.pt('Ecke des Polygons', { base: o, num: true, preview: p => [mk(p)] }); c.add('Polygon', new R.PolylineCurve(mk(r.p || V.mad(o, pl.x, r.num)).map(P))); });
  def('Text', 'Text', async c => { const t = await c.str('Text eingeben'); if (!t) return; const h = (await c.num('Texthöhe', { def: c.page ? c.D.textP || 3.5 : c.D.textH || c.D.grid * 5, min: 1e-9 })).num; c.page ? c.D.textP = h : c.D.textH = h; const r = await c.pt('Position des Texts'), f = new R.File3dm(), id = f.objects.addText(t, plane(c.vp.pl, r.p), h, 'Arial', false, false, R.TextJustification.BottomLeft, null); c.keep = f; c.add('Text', f.objects.findId(id).geometry.duplicate()); });
  def('Textpunkt', 'Dot', async c => { const t = await c.str('Text des Textpunkts'); if (!t) return; const r = await c.pt('Position des Textpunkts'); c.add('Textpunkt', new R.TextDot(t, P(r.p))); });

  // Versetzen (Offset) für Linien, Polylinien, Kreise und Bögen
  let off = null; def('Versetzen', 'Offset', async c => {
    const e = (await c.obs('Kurve zum Versetzen auswählen', c.isCurve, { single: true }))[0]; let d = off ?? c.D.grid, side;
    for (; ;) { const r = await c.pt('Seite zeigen', { num: true, opts: { Abstand: fmt(d) }, preview: p => { const g = offset(e.geo, c.vp.pl, d, p); return g ? sampleCurve(g).map(k => k.p) : []; } }); if (r.p) { side = r.p; break; } d = r.num > 0 ? r.num : (await c.num('Abstand', { def: d, min: 1e-9 })).num; }
    off = d; const g = offset(e.geo, c.vp.pl, d, side); if (!g) throw Error('Versetzen geht hier nur für ebene Linien, Polylinien, Kreise und Bögen.'); c.add('Versetzen', g, e.attr);
  });
  function offset(g, pl, d, side) {
    const arc = !g.isLinear(1e-9) && g.degree > 1 && g.constructor.name !== 'PolyCurve' ? g.tryGetArc(1e-4) : null;
    if (arc?.[0]) { const a = arc[1], r = a.Radius + (V.dist(side, A(a.Plane.Origin)) > a.Radius ? d : -d); if (r <= 0) return null; const p = a.Plane, k = t => V.mad(V.mad(A(p.Origin), A(p.XAxis), r * Math.cos(t)), A(p.YAxis), r * Math.sin(t)), { T0, T1 } = a.AngleDomain; return T1 - T0 > TAU - 1e-6 ? new R.ArcCurve(new R.Circle(p, r)) : new R.ArcCurve(new R.Arc(P(k(T0)), P(k((T0 + T1) / 2)), P(k(T1)))); }
    const seg = sampleCurve(g); if (seg.some(s => s.kind === 'curve')) return null; let q = seg.flatMap((s, i) => i ? s.p.slice(1) : s.p); q = q.filter((p, i) => !i || V.dist(p, q[i - 1]) > 1e-9); if (q.length < 2) return null; const closed = q.length > 3 && V.dist(q[0], q[q.length - 1]) < 1e-9; if (closed) q.pop();
    // Ebene: aus der Kurve selbst, bei einer einzelnen Linie die KEbene
    let n = pl.z; for (let i = 2; i < q.length; i++) { const k = V.cross(V.sub(q[1], q[0]), V.sub(q[i], q[0])); if (V.len(k) > 1e-9) { n = V.norm(k); break; } } if (q.some(p => Math.abs(V.dot(V.sub(p, q[0]), n)) > 1e-5 * (1 + V.dist(p, q[0])))) return null;
    const m = closed ? q.length : q.length - 1, dir = i => V.norm(V.sub(q[(i + 1) % q.length], q[i % q.length])), nor = i => V.cross(n, dir(i)); let best = 1e300, sg = 1; for (let i = 0; i < m; i++) { const a = q[i], b = q[(i + 1) % q.length], u = V.sub(b, a), t = Math.max(0, Math.min(1, V.dot(V.sub(side, a), u) / V.dot(u, u))), k = V.sub(side, V.mad(a, u, t)); if (V.len(k) < best) { best = V.len(k); sg = V.dot(V.sub(side, a), nor(i)) >= 0 ? 1 : -1; } }
    const out = q.map((p, i) => { if (!closed && (i === 0 || i === q.length - 1)) return V.mad(p, nor(i ? i - 1 : 0), sg * d); const a = nor((i - 1 + m) % m), b = nor(i), h = V.add(a, b), k = V.dot(h, h); return k < 1e-6 ? V.mad(p, a, sg * d) : V.mad(p, h, sg * d * 2 / k); }); if (closed) out.push(out[0]); return out.length === 2 ? new R.LineCurve(P(out[0]), P(out[1])) : new R.PolylineCurve(out.map(P));
  }

  // ---- Volumenkörper -----------------------------------------------------
  def('Quader', 'Box', async c => {
    const { a, w, d, pl } = await rectangle(c, 'Erste Ecke der Grundfläche'), base = rect4(pl, a, w, d), o = V.mad(V.mad(a, pl.x, w), pl.y, d);
    const r = await height(c, pl, o, 'Höhe', z => { const t = base.map(p => V.mad(p, pl.z, z)); return [base, t, ...[0, 1, 2, 3].map(i => [base[i], t[i]])]; }, { def: Math.abs(w) }), z = hv(r, pl, o); if (Math.abs(z) < 1e-9) throw Error('Höhe muss größer als 0 sein.');
    const b = base.slice(0, 4); c.add('Quader', solid(R.Brep.createFromBox([...b, ...b.map(p => V.mad(p, pl.z, z))].map(P))));
  });
  def('Kugel', 'Sphere', async c => { const o = (await c.pt('Mittelpunkt der Kugel')).p, pl = c.vp.pl, r = await radius(c, o, 'Radius', x => [circPts(pl, o, x), circPts({ x: pl.x, y: pl.z }, o, x), circPts({ x: pl.y, y: pl.z }, o, x)]); if (r > 0) c.add('Kugel', solid(R.Brep.createFromSphere(new R.Sphere(P(o), r)))); });
  const side4 = (pl, o, r, z) => [0, 1, 2, 3].map(i => { const p = circPts(pl, o, r, 4)[i]; return [p, V.mad(p, pl.z, z)]; });
  def('Zylinder', 'Cylinder', async c => { const o = (await c.pt('Mittelpunkt der Grundfläche')).p, pl = c.vp.pl, r = await radius(c, o, 'Radius', x => [circPts(pl, o, x)]), h = await height(c, pl, o, 'Höhe', z => [circPts(pl, o, r), circPts(pl, V.mad(o, pl.z, z), r), ...side4(pl, o, r, z)]), z = hv(h, pl, o); if (!(r > 0) || Math.abs(z) < 1e-9) throw Error('Radius und Höhe müssen größer als 0 sein.'); c.add('Zylinder', cyl(pl, o, r, z)); });
  const cyl = (pl, o, r, z) => { if (z < 0) { o = V.mad(o, pl.z, z); z = -z; } return extrude([circle(pl, o, r)], { o, ...pl }, z, true); };   // wie Rhino: als Extrusion, das spart Platz
  def('Kegel', 'Cone', async c => { const o = (await c.pt('Mittelpunkt der Grundfläche')).p, pl = c.vp.pl, r = await radius(c, o, 'Radius', x => [circPts(pl, o, x)]), h = await height(c, pl, o, 'Höhe', z => [circPts(pl, o, r), ...side4(pl, o, r, 0).map(s => [s[0], V.mad(o, pl.z, z)])]), z = hv(h, pl, o); if (!(r > 0) || Math.abs(z) < 1e-9) throw Error('Radius und Höhe müssen größer als 0 sein.'); const s = V.mad(o, pl.z, z); c.add('Kegel', solid(R.Brep.createFromCone(new R.Cone(plane(z > 0 ? { x: pl.x, y: V.mul(pl.y, -1) } : pl, s), Math.abs(z), r), true))); });
  def('Rohr', 'Tube', async c => { const o = (await c.pt('Mittelpunkt des Rohrs')).p, pl = c.vp.pl, r1 = await radius(c, o, 'Erster Radius', x => [circPts(pl, o, x)]), r2 = await radius(c, o, 'Zweiter Radius', x => [circPts(pl, o, r1), circPts(pl, o, x)]), h = await height(c, pl, o, 'Höhe', z => [r1, r2].flatMap(r => [circPts(pl, o, r), circPts(pl, V.mad(o, pl.z, z), r)]).concat(side4(pl, o, Math.max(r1, r2), z))); c.add('Rohr', tube(pl, o, r1, r2, hv(h, pl, o))); });
  const tube = (pl, o, r1, r2, z) => { if (!(Math.min(r1, r2) > 0) || Math.abs(r1 - r2) < 1e-9 || Math.abs(z) < 1e-9) throw Error('Zwei verschiedene Radien und eine Höhe größer 0 nötig.'); return extrude([circle(pl, o, Math.max(r1, r2)), circle(pl, o, Math.min(r1, r2))], { o, ...pl }, z, true); };
  def('Torus', 'Torus', async c => { const o = (await c.pt('Mittelpunkt des Torus')).p, pl = c.vp.pl, r = await radius(c, o, 'Ringradius', x => [circPts(pl, o, x)]), q = await c.pt('Rohrradius', { base: V.mad(o, pl.x, r), num: true, preview: p => { const s = Math.abs(V.dist(p, o) - r); return [circPts(pl, o, r + s), circPts(pl, o, Math.abs(r - s)), circPts({ x: pl.x, y: pl.z }, V.mad(o, pl.x, r), s)]; } }), s = q.num ?? Math.abs(V.dist(q.p, o) - r); if (!(s > 0 && s < r)) throw Error('Der Rohrradius muss kleiner als der Ringradius sein.'); c.add('Torus', solid(R.Brep.createFromTorus(new R.Torus(plane(pl, o), r, s)))); });
  // Profil(e) entlang der Ebenennormalen ziehen; erstes Profil außen, weitere sind Löcher
  function extrude(cs, pl, h, cap) { const p = new R.Plane(P(pl.o), P(pl.x), P(pl.y)), e = R.Extrusion.create(cs[0], p, h, cap); 
    // Löcher erwartet Rhino in den 2D-Koordinaten des Profils: also erst dorthin zurückrechnen und flach legen
    if (e) for (const c of cs.slice(1)) { const k = c.duplicate(), [ok, inv] = R.Transform.tryGetInverse(e.getProfileTransformation(0)); if (!ok) continue; k.transform(inv); k.translate(P([0, 0, -k.pointAtStart.Z])); e.addInnerProfile(k); }
    return e;
  }
  const curvePlane = g => { const r = g.isLinear(1e-9) ? null : g.tryGetPlane(1e-4); return r?.[0] ? { o: A(r[1].Origin), x: A(r[1].XAxis), y: A(r[1].YAxis), z: A(r[1].ZAxis) } : null; };
  // Geschlossene Kurven sortieren: Kurve in Kurve = Loch
  function nest(es) {
    const it = es.map(e => { const pl = curvePlane(e.geo), q = sampleCurve(e.geo).flatMap(s => s.p); return { e, pl, q }; }); const inn = (q, pl, poly) => { let k = false; const U = p => [V.dot(V.sub(p, pl.o), pl.x), V.dot(V.sub(p, pl.o), pl.y)], [x, y] = U(q), a = poly.map(U); for (let i = 0, j = a.length - 1; i < a.length; j = i++) if ((a[i][1] > y) !== (a[j][1] > y) && x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) k = !k; return k; };
    const same = (a, b) => Math.abs(V.dot(a.pl.z, b.pl.z)) > .99999 && Math.abs(V.dot(V.sub(a.pl.o, b.pl.o), a.pl.z)) < 1e-4; for (const a of it) a.in = it.filter(b => b !== a && same(a, b) && inn(a.q[0], b.pl, b.q)); return it.filter(a => a.in.length % 2 === 0).map(a => ({ ...a, holes: it.filter(b => b.in.includes(a) && b.in.length === a.in.length + 1) }));
  }
  let capOn = true, both = false; def('Extrudieren', 'ExtrudeCrv', async c => {
    const es = await c.obs('Kurven zum Extrudieren auswählen', c.isCurve), vz = c.vp.pl.z; const flat = es.filter(e => curvePlane(e.geo) || e.geo.isLinear(1e-9)); if (!flat.length) throw Error('Nur ebene Kurven können extrudiert werden.'); if (flat.length < es.length) c.log(`${es.length - flat.length} nicht ebene Kurven übersprungen.`);
    const pls = flat.map(e => { let pl = curvePlane(e.geo); if (!pl) { const a = A(e.geo.pointAtStart), x = V.norm(V.sub(A(e.geo.pointAtEnd), a)); let y = V.cross(vz, x); if (V.len(y) < 1e-6) y = V.cross([1, 0, 0], x); y = V.norm(y); pl = { o: a, x, y, z: V.cross(x, y) }; } if (V.dot(pl.z, vz) < -1e-6 || (Math.abs(V.dot(pl.z, vz)) < 1e-6 && Math.max(...pl.z) < 1e-6)) pl = { o: pl.o, x: pl.y, y: pl.x, z: V.mul(pl.z, -1) }; return pl; });
    const main = pls[0], o = V.mid(...c.bbox(flat)), pre = flat.flatMap(e => sampleCurve(e.geo).map(s => s.p)); let h;
    for (; ;) { const r = await c.pt('Extrusionshöhe', { base: o, num: true, axis: { o, d: main.z }, def: c.D.exH, opts: { Volumenkörper: capOn ? 'Ja' : 'Nein', BeideSeiten: both ? 'Ja' : 'Nein' }, preview: p => { const z = V.dot(V.sub(p, o), main.z); return [...pre.map(q => q.map(k => V.mad(k, main.z, z))), ...(both ? pre.map(q => q.map(k => V.mad(k, main.z, -z))) : []), ...pre.map(q => [V.mad(q[0], main.z, both ? -z : 0), V.mad(q[0], main.z, z)])]; } }); if (r.opt === 'Volumenkörper') { capOn = !capOn; continue; } if (r.opt === 'BeideSeiten') { both = !both; continue; } h = r.num ?? V.dot(V.sub(r.p, o), main.z); break; }
    if (Math.abs(h) < 1e-9) throw Error('Höhe muss größer als 0 sein.'); c.D.exH = h; const closed = flat.filter(e => e.geo.isClosed && curvePlane(e.geo)), open = flat.filter(e => !closed.includes(e)), geos = [];
    const go = (cs, i) => { let pl = pls[i], H = h; const g = extrude(cs, pl, both ? 2 * H : H, capOn); if (g && both) g.translate(P(V.mul(pl.z, -H))); geos.push(g); };
    if (capOn) for (const n of nest(closed)) go([n.e.geo, ...n.holes.map(x => x.e.geo)], flat.indexOf(n.e)); else closed.forEach(e => go([e.geo], flat.indexOf(e))); open.forEach(e => go([e.geo], flat.indexOf(e))); c.add('Extrudieren', geos);
  });
  def('PlanareFläche', 'PlanarSrf', async c => {
    const es = (await c.obs('Geschlossene, ebene Kurven auswählen', e => c.isCurve(e) && e.geo.isClosed)).filter(e => curvePlane(e.geo)); if (!es.length) throw Error('Keine geschlossene ebene Kurve dabei.');
    c.add('PlanareFläche', nest(es).map(n => { const p = new R.Plane(P(n.pl.o), P(n.pl.x), P(n.pl.y)), b = R.Brep.createTrimmedPlane(p, n.e.geo); if (b) for (const h of n.holes) { const k = h.e.geo.duplicate(); if (k.closedCurveOrientation(p)?.value === n.e.geo.closedCurveOrientation(p)?.value) k.reverse(); b.loops.addPlanarFaceLoop(0, R.BrepLoopType.Inner, [k]); } return b; }));
  }, { s: 'Pl. Fläche' });
  def('RegelFläche', 'Loft', async c => { const es = await c.obs('Zwei Kurven auswählen', c.isCurve); if (es.length !== 2) throw Error('Genau zwei Kurven auswählen.'); const a = es[0].geo.toNurbsCurve(), b = es[1].geo.toNurbsCurve(), s = [A(a.pointAtStart), A(a.pointAtEnd), A(b.pointAtStart), A(b.pointAtEnd)]; if (!a.isClosed && V.dist(s[0], s[2]) + V.dist(s[1], s[3]) > V.dist(s[0], s[3]) + V.dist(s[1], s[2])) b.reverse(); c.add('RegelFläche', R.NurbsSurface.createRuledSurface(a, b)?.toBrep()); }, { s: 'Regelfl.' });
  def('Vernetzen', 'Mesh', async c => { const es = await c.obs('Flächen oder Körper zum Vernetzen auswählen', e => ['Brep', 'Extrusion', 'SubD'].includes(e.type)); for (const e of es) { const m = c.parts(e).filter(p => p.idx.length).map(p => R.Mesh.createFromThreejsBuffers({ position: new Float32Array(p.pos), index: new Uint32Array(p.idx), normal: new Float32Array(p.nrm) })); const g = m.shift(); if (!g) continue; m.forEach(x => g.append(x)); c.add('Vernetzen', g, e.attr); } c.log('Netze erzeugt. Die Originale sind noch da.'); });

  // ---- Transformieren ----------------------------------------------------
  const T1 = v => R.Transform.translation(v[0], v[1], v[2]);
  def('Verschieben', 'Move', async c => { const es = await c.obs('Objekte zum Verschieben auswählen'); const a = (await c.pt('Punkt, von dem verschoben wird')).p; c.ghost(es); const b = await c.pt('Punkt, zu dem verschoben wird', { base: a, noSelf: true, xf: p => T1(V.sub(p, a)) }); c.xform('Verschieben', es, T1(V.sub(b.p, a))); });
  def('Kopieren', 'Copy', async c => { const es = await c.obs('Objekte zum Kopieren auswählen'); const a = (await c.pt('Punkt, von dem kopiert wird')).p; let n = 0; for (; ;) { c.ghost(es); const b = await c.pt('Punkt, zu dem kopiert wird. Enter zum Beenden', { base: a, enter: true, xf: p => T1(V.sub(p, a)) }); if (b.enter) return c.log(n ? `${n} × kopiert.` : 'Nichts kopiert.'); c.xform('Kopieren', es, T1(V.sub(b.p, a)), true); n++; } });
  const ang = (pl, o, p) => { const [u, v] = uvw(pl, o, p); return Math.atan2(v, u); };
  def('Drehen', 'Rotate', async c => {
    const es = await c.obs('Objekte zum Drehen auswählen'); let copy = false, o, a0, w; const O = () => ({ Kopieren: copy ? 'Ja' : 'Nein' });
    for (; ;) { const r = await c.pt('Drehmittelpunkt', { opts: O() }); if (r.opt) { copy = !copy; continue; } o = r.p; break; } const pl = c.vp.pl, X = t => R.Transform.rotation(t, P(pl.z), P(o));
    for (; ;) { const r = await c.pt('Winkel oder erster Referenzpunkt', { base: o, num: true, opts: O() }); if (r.opt) { copy = !copy; continue; } if (r.num !== undefined) w = r.num * Math.PI / 180; else a0 = ang(pl, o, r.p); break; }
    if (w === undefined) { c.ghost(es); const r = await c.pt('Zweiter Referenzpunkt', { base: o, num: true, xf: p => X(ang(pl, o, p) - a0) }); w = r.num !== undefined ? r.num * Math.PI / 180 : ang(pl, o, r.p) - a0; } c.xform('Drehen', es, X(w), copy);
  });
  const scaler = one => async c => {
    const es = await c.obs('Objekte zum Skalieren auswählen'), o = (await c.pt('Ursprung')).p, pl = c.vp.pl; let f, ax = pl.x; const X = k => one ? R.Transform.scale(new R.Plane(P(o), P(ax), P(Math.abs(V.dot(ax, pl.z)) > .9 ? pl.x : V.cross(pl.z, ax))), k, 1, 1) : R.Transform.scale(P(o), k);
    const r = await c.pt('Skalierungsfaktor oder erster Referenzpunkt', { base: o, num: true }); if (r.num !== undefined) f = r.num; else { const d0 = V.dist(r.p, o); if (d0 < 1e-9) throw Error('Referenzpunkt liegt auf dem Ursprung.'); ax = V.norm(V.sub(r.p, o)); c.ghost(es); const F = p => (one ? V.dot(V.sub(p, o), ax) : V.dist(p, o)) / d0; const q = await c.pt('Zweiter Referenzpunkt', { base: o, num: true, xf: p => X(F(p) || 1e-6) }); f = q.num ?? F(q.p); }
    if (!f) throw Error('Faktor 0 geht nicht.'); c.xform('Skalieren', es, X(f)); c.log('Faktor ' + fmt(f, 4));
  };
  def('Skalieren', 'Scale', scaler(false)); def('Skalieren1D', 'Scale1D', scaler(true), { s: 'Skal. 1D' });
  let mirCopy = true; def('Spiegeln', 'Mirror', async c => { const es = await c.obs('Objekte zum Spiegeln auswählen'); let a; for (; ;) { const r = await c.pt('Anfang der Spiegelachse', { opts: { Kopieren: mirCopy ? 'Ja' : 'Nein' } }); if (r.opt) { mirCopy = !mirCopy; continue; } a = r.p; break; } const pl = c.vp.pl, X = p => { const d = V.sub(p, a), n = V.cross(d, pl.z); return V.len(n) < 1e-9 ? null : R.Transform.mirror(P(a), P(V.norm(n))); }; c.ghost(es); const b = await c.pt('Ende der Spiegelachse', { base: a, xf: X, preview: p => [[a, p]] }), m = X(b.p); if (!m) throw Error('Die Achse hat keine Länge.'); c.xform('Spiegeln', es, m, mirCopy); });
  def('Anordnung', 'Array', async c => { const es = await c.obs('Objekte für die Anordnung auswählen'), N = async t => Math.round((await c.num('Anzahl in ' + t, { def: 1, min: 1 })).num), n = [await N('X'), await N('Y'), await N('Z')], b = c.bbox(es), s = []; if (n[0] * n[1] * n[2] > 5000) throw Error('Zu viele Kopien (höchstens 5000).'); for (let k = 0; k < 3; k++) s.push(n[k] > 1 ? (await c.num('Abstand in ' + 'XYZ'[k], { def: +((b ? b[1][k] - b[0][k] : 0) * 1.5 || c.D.grid * 5).toFixed(3) })).num : 0); const pl = c.vp.pl, ch = []; for (let x = 0; x < n[0]; x++) for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) if (x || y || z) ch.push(...c.xchanges(es, T1(V.mad(V.mad(V.mul(pl.x, x * s[0]), pl.y, y * s[1]), pl.z, z * s[2])), true)); if (ch.length) c.commit('Anordnung', ch); });
  def('AnordnungPolar', 'ArrayPolar', async c => { const es = await c.obs('Objekte für die polare Anordnung auswählen'), o = (await c.pt('Mittelpunkt der Anordnung')).p, pl = c.vp.pl, n = Math.round((await c.num('Anzahl der Elemente', { def: 6, min: 2 })).num), w = (await c.num('Füllwinkel', { def: 360 })).num; if (n > 5000) throw Error('Zu viele Kopien (höchstens 5000).'); const st = Math.abs(w) >= 360 ? w / n : w / (n - 1), ch = []; for (let i = 1; i < n; i++) ch.push(...c.xchanges(es, R.Transform.rotation(i * st * Math.PI / 180, P(pl.z), P(o)), true)); c.commit('AnordnungPolar', ch); }, { s: 'Anord. pol.' });

  // ---- Bearbeiten --------------------------------------------------------
  def('Löschen', 'Delete', async c => { const es = await c.obs('Objekte zum Löschen auswählen'); c.commit('Löschen', es.map(b => ({ b, a: null }))); c.log(`${es.length} ${es.length === 1 ? 'Objekt' : 'Objekte'} gelöscht.`); }, { key: 'Entf' });
  let clip = null; def('InZwischenablage', 'CopyToClipboard', c => { clip = c.selected().filter(e => !e.det); c.log(clip.length ? `${clip.length} Objekte gemerkt.` : 'Nichts ausgewählt.'); }, { ...now, key: 'Strg+C', t: 'In Zwischenablage' }); def('Einfügen', 'Paste', c => { if (!clip?.length) return c.log('Zwischenablage ist leer.'); const ch = clip.filter(e => c.D.layers[e.layer]).map(e => { const a = c.toSpace(c.newAttr(e.attr)); return { b: null, a: c.mkEntry(e.geo, a) }; }); c.commit('Einfügen', ch); c.select(ch.map(x => x.a.id)); c.log(`${ch.length} Objekte am selben Ort eingefügt.`); }, { key: 'Strg+V' });
  def('Verbinden', 'Join', async c => {
    const es = await c.obs('Kurven zum Verbinden auswählen', c.isCurve); if (es.length < 2) throw Error('Mindestens zwei Kurven auswählen.'); const left = es.filter(e => !e.geo.isClosed).slice(), tol = 1e-3, ch = []; let made = 0;
    while (left.length) {                                 // eine Kurve nehmen und an beiden Enden passende Nachbarn anhängen
      const run = [{ e: left.shift(), f: false }]; const S = r => A(r.f ? r.e.geo.pointAtEnd : r.e.geo.pointAtStart), E = r => A(r.f ? r.e.geo.pointAtStart : r.e.geo.pointAtEnd); let hit = true;
      while (hit) { hit = false; for (let i = 0; i < left.length; i++) for (const f of [false, true]) { const r = { e: left[i], f }; if (V.dist(E(run[run.length - 1]), S(r)) < tol) run.push(r); else if (V.dist(S(run[0]), E(r)) < tol) run.unshift(r); else continue; left.splice(i, 1); hit = true; break; } }
      if (run.length < 2) continue; const geo = run.map(r => { const g = r.e.geo.duplicate(); if (r.f) g.reverse(); return g; }), seg = geo.flatMap(g => sampleCurve(g)); let g; if (seg.every(s => s.kind !== 'curve')) { const q = seg.flatMap((s, i) => i ? s.p.slice(1) : s.p); if (V.dist(q[0], q[q.length - 1]) < tol) q[q.length - 1] = q[0]; g = new R.PolylineCurve(q.map(P)); } else { g = new R.PolyCurve(); geo.forEach(k => g.append(k)); }
      const [first, ...rest] = run.map(r => r.e); ch.push({ b: first, a: c.mkEntry(g, first.attr.duplicate()) }, ...rest.map(b => ({ b, a: null }))); made++;
    }
    if (!made) throw Error('Keine Endpunkte berühren sich.'); c.commit('Verbinden', ch); c.log(`${made} verbundene ${made === 1 ? 'Kurve' : 'Kurven'} erzeugt.`);
  });
  def('Zerlegen', 'Explode', async c => {
    const es = await c.obs('Objekte zum Zerlegen auswählen'), ch = []; let n = 0;
    for (const e of es) { let g = []; if (e.type === 'PolyCurve') for (let i = 0; i < e.geo.segmentCount; i++) g.push(e.geo.segmentCurve(i).duplicate()); else if (e.type === 'PolylineCurve') for (let i = 1; i < e.geo.pointCount; i++) g.push(new R.LineCurve(e.geo.point(i - 1), e.geo.point(i))); else if (e.type === 'Brep' || e.type === 'Extrusion') { const b = e.type === 'Brep' ? e.geo : e.geo.toBrep(); if (b.faces.count > 1) for (let i = 0; i < b.faces.count; i++) g.push(b.faces.get(i).duplicateFace(false)); }
      let out = g.map(k => ({ b: null, a: c.mkEntry(k, c.newAttr(e.attr)) })); if (e.type === 'InstanceReferenceGeometry') out = (c.D.idefs.get(e.geo.parentIdefId)?.ids || []).map(i => c.D.child.get(i)).filter(Boolean).map(k => { const q = k.geo.duplicate(); q.transform(e.geo.xform); const a = c.newAttr(k.attr); a.mode = R.ObjectMode.Normal; return { b: null, a: c.mkEntry(q, a) }; }); if (out.length) { ch.push({ b: e, a: null }, ...out); n += out.length; } }
    if (!n) throw Error('Hier gibt es nichts zu zerlegen.'); c.commit('Zerlegen', ch); c.log(`In ${n} ${n === 1 ? 'Teil' : 'Teile'} zerlegt.`);
  });
  def('Gruppieren', 'Group', async c => { const es = await c.obs('Objekte zum Gruppieren auswählen'), g = c.D.groups++; c.commit('Gruppieren', es.map(b => ({ b, a: c.withAttr(b, a => { a.removeFromAllGroups(); a.addToGroup(g); }) }))); }, { key: 'Strg+G' });
  def('GruppierungAufheben', 'Ungroup', async c => { const es = await c.obs('Gruppen auswählen', e => e.groups.length > 0); c.commit('GruppierungAufheben', es.map(b => ({ b, a: c.withAttr(b, a => a.removeFromAllGroups()) }))); }, { s: 'Gruppe auf', t: 'Gruppierung aufheben' });
  const mode = (m, es, l, c) => c.commit(l, es.map(b => ({ b, a: c.withAttr(b, a => { a.mode = R.ObjectMode[m]; }) })));
  def('Ausblenden', 'Hide', async c => { const es = await c.obs('Objekte zum Ausblenden auswählen'); c.select([]); mode('Hidden', es, 'Ausblenden', c); }, { key: 'Strg+H' }); def('Einblenden', 'Show', c => { const es = c.list().filter(e => e.mode === 1); es.length ? mode('Normal', es, 'Einblenden', c) : c.log('Nichts ausgeblendet.'); }); def('Sperren', 'Lock', async c => { const es = await c.obs('Objekte zum Sperren auswählen'); c.select([]); mode('Locked', es, 'Sperren', c); }, { key: 'Strg+L' }); def('Entsperren', 'Unlock', c => { const es = c.list().filter(e => e.mode === 2); es.length ? mode('Normal', es, 'Entsperren', c) : c.log('Nichts gesperrt.'); });
  def('PunkteEin', 'PointsOn', async c => { const es = await c.obs('Kurven für Kontrollpunkte auswählen', c.isCurve); c.cvOn.clear(); c.select([]); es.forEach(e => c.cvOn.add(e.id)); c.touch(); c.log('Gelbe Kontrollpunkte ziehen. Esc oder PunkteAus beendet.'); }, { key: 'F10' }); def('PunkteAus', 'PointsOff', c => { c.cvOn.clear(); c.touch(); }, { key: 'F11' });

  // ---- Auswählen (laufen auch innerhalb anderer Befehle) -------------------
  const pickAll = f => c => { c.select(c.list().filter(e => c.pickable(e) && f(e)).map(e => e.id), 'add'); c.log(`${c.selected().length} Objekte ausgewählt.`); };
  def('AllesAuswählen', 'SelAll', pickAll(() => true), { ...now, key: 'Strg+A', s: 'Alles' }); def('KeineAuswählen', 'SelNone', c => c.select([]), { ...now, s: 'Nichts' }); def('AuswahlUmkehren', 'Invert', c => { const s = new Set(c.selected().map(e => e.id)); c.setSel(new Set(c.list().filter(e => c.pickable(e) && !s.has(e.id)).map(e => e.id))); }, { ...now, s: 'Umkehren' });
  def('KurvenAuswählen', 'SelCrv', c => pickAll(c.isCurve)(c), { ...now, s: 'Kurven' }); def('FlächenAuswählen', 'SelSrf', pickAll(e => ['Brep', 'Extrusion', 'SubD', 'Mesh'].includes(e.type)), { ...now, s: 'Flächen' }); def('PunkteAuswählen', 'SelPt', pickAll(e => e.type === 'Point' || e.type === 'PointCloud'), { ...now, s: 'Punkte' }); def('LetzteAuswählen', 'SelLast', c => { const l = c.list().filter(c.pickable).pop(); l && c.select([l.id]); }, { ...now, s: 'Letztes' });

  // ---- Ansicht -------------------------------------------------------------
  def('ZoomGrenzen', 'ZoomExtents', c => c.fit(false), { ...now, s: 'Zoom' }); def('ZoomAlles', 'ZoomExtentsAll', c => c.fit(true), { ...now, s: 'Zoom alle' }); def('ZoomAusgewählt', 'ZoomSelected', c => c.fit(true, c.selected()), { ...now, s: 'Z. Auswahl' }); def('4Ansichten', '4View', c => c.four(), { ...now, s: '4 Fenster' }); def('MaxAnsicht', 'MaxViewport', c => c.max(), { ...now, key: 'Strg+M', s: 'Max.' });
  for (const [k, n, en] of [['wire', 'Drahtmodell', 'Wireframe'], ['shade', 'Schattiert', 'Shaded'], ['render', 'Gerendert', 'Rendered'], ['ghost', 'Geistmodus', 'Ghosted'], ['xray', 'Röntgen', 'XRay'], ['arctic', 'Arktisch', 'Arctic']]) def(n, en, c => c.mode(k), now);
  for (const [k, n, en] of [['top', 'Oben', 'Top'], ['front', 'Vorne', 'Front'], ['right', 'Rechts', 'Right'], ['persp', 'Perspektive', 'Perspective']]) def(n, en, c => c.viewType(k), now); def('RasterUmschalten', 'Grid', c => c.grid(), { ...now, key: 'F7', s: 'Raster' });

  // ---- Analysieren ---------------------------------------------------------
  def('Abstand', 'Distance', async c => { const a = (await c.pt('Erster Punkt für Abstand')).p, pl = c.vp.pl, b = (await c.pt('Zweiter Punkt für Abstand', { base: a, preview: p => [[a, p]] })).p, d = uvw(pl, a, b); c.log(`Abstand = ${fmt(V.dist(a, b), 4)} ${c.unit()}   dx = ${fmt(d[0])}, dy = ${fmt(d[1])}, dz = ${fmt(d[2])}   Winkel in KEbene = ${fmt(Math.atan2(d[1], d[0]) * 180 / Math.PI, 2)}°`); });
  def('Länge', 'Length', async c => { const es = await c.obs('Kurven zum Messen auswählen', c.isCurve), s = es.reduce((x, e) => x + c.curveLength(e.geo), 0); c.log(`${es.length > 1 ? 'Gesamtlänge von ' + es.length + ' Kurven' : 'Länge'} = ${fmt(s, 4)} ${c.unit()}`); });
  const poly = e => { const pl = curvePlane(e.geo), q = sampleCurve(e.geo).flatMap(s => s.p); let s = [0, 0, 0]; for (let i = 0; i < q.length; i++) s = V.add(s, V.cross(V.sub(q[i], q[0]), V.sub(q[(i + 1) % q.length], q[0]))); const a = e.geo.tryGetCircle?.(1e-4); return a?.[0] ? Math.PI * a[1].Radius ** 2 : pl ? V.len(s) / 2 : 0; };
  def('Flächeninhalt', 'Area', async c => { const es = await c.obs('Flächen, Körper oder geschlossene ebene Kurven auswählen', e => ['Brep', 'Extrusion', 'SubD', 'Mesh'].includes(e.type) || (c.isCurve(e) && e.geo.isClosed)); const s = es.reduce((x, e) => x + (c.isCurve(e) ? poly(e) : c.meshAreaVolume(c.parts(e)).area), 0); c.log(`Fläche ≈ ${fmt(s, 3)} ${c.unit()}²`); }, { s: 'Fläche' });
  def('Volumen', 'Volume', async c => { const es = await c.obs('Geschlossene Körper auswählen', e => ['Brep', 'Extrusion', 'SubD'].includes(e.type) ? e.geo.isSolid : e.type === 'Mesh' && e.geo.isClosed); const s = es.reduce((x, e) => x + c.meshAreaVolume(c.parts(e)).vol, 0); c.log(`Volumen ≈ ${fmt(s, 3)} ${c.unit()}³`); });
  def('BegrenzungsBox', 'BoundingBox', async c => { const es = await c.obs('Objekte auswählen'), b = c.bbox(es); if (!b) return; const s = V.sub(b[1], b[0]); c.log(`Größe X × Y × Z = ${s.map(x => fmt(x)).join(' × ')} ${c.unit()}   von (${b[0].map(x => fmt(x)).join(', ')}) bis (${b[1].map(x => fmt(x)).join(', ')})`); }, { s: 'Box' });
  addMore(api, def, { curvePlane, nest, plane, uvw, circPts, solid });
  api.build = { cyl, tube, plane, circle }; return L;
}

// --- Beispielmodell: Schacht mit Haltung und seitlichem Zulauf (Maße in mm) --
export function beispiel(api) {
  const R = api.R, f = new R.File3dm(), { tube, cyl } = api.build; f.settings.modelUnitSystem = R.UnitSystem.Millimeters;
  const lay = (n, r, g, b) => f.layers.addLayer(n, { r, g, b, a: 255 }), at = (l, n) => { const a = new R.ObjectAttributes(); a.layerIndex = l; a.name = n; a.objectId = crypto.randomUUID(); return a; };
  const beton = lay('Schacht', 84, 92, 102), haupt = lay('Haltung DN 300', 176, 96, 62), zu = lay('Zulauf DN 150', 226, 134, 38), hut = lay('Hutprofil', 40, 122, 200), achse = lay('Achsen', 190, 30, 40);
  const Z = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, Y = { x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, w = Math.PI / 4, d = [Math.cos(w), 0, Math.sin(w)], S = { x: [0, 1, 0], y: [-d[2], 0, d[0]], z: d };
  const add = (g, l, n) => f.objects.add(g, at(l, n));
  add(cyl(Z, [0, 0, -400], 750, 200), beton, 'Schachtsohle'); add(tube(Z, [0, 0, -200], 620, 500, 1500), beton, 'Schachtring'); add(tube(Z, [0, 0, 1300], 420, 312, 260), beton, 'Schachthals');
  add(tube(Y, [0, 3200, 0], 180, 150, 2500), haupt, 'Haltung 1'); add(tube(Y, [0, -700, 0], 180, 150, 2500), haupt, 'Haltung 2');
  add(tube(S, [130, -2100, 130], 80, 72, 1100), zu, 'Zulauf'); add(tube(S, [100, -2100, 100], 71, 66, 330), hut, 'Hutprofil Rohrteil');
  add(new R.LineCurve(P([0, -3600, 0]), P([0, 3600, 0])), achse, 'Rohrachse'); add(new R.LineCurve(P([0, -2100, 0]), P([1000, -2100, 1000])), achse, 'Zulaufachse'); add(new R.TextDot('Zulauf', P([1060, -2100, 1060])), achse, ''); add(new R.TextDot('Haltung', P([0, 3650, 0])), achse, '');
  return api.v8(f);
}

// Lärmkartierung als Nachweis (Besprechung 28.11.2026): Kartenbild mit Standortmarke, Quelle und Datum als PNG im
// Projektordner. Grundkarte und Lärm-Ebenen holt die Edge Function standort-analyse; hier wird nur zusammengesetzt.
// An die Kartendienste gehen nur Koordinaten.

import type { LaermKarteAntwort } from "../../../supabase/functions/standort-analyse/logic";
import { KARTE } from "../../../supabase/functions/standort-analyse/logic";

export type { LaermKarteAntwort } from "../../../supabase/functions/standort-analyse/logic";
export { KARTE, kartenBbox, laermKarte, parseKarte } from "../../../supabase/functions/standort-analyse/logic";

/** Deckkraft der Lärm-Ebenen über der Grundkarte (Straßen und Gebäude bleiben lesbar). */
export const EBENEN_DECKKRAFT = 0.7;
/** Höhe des Textfelds unter der Karte in Pixeln */
export const FUSS_HOEHE = 150;

const zwei = (n: number) => String(n).padStart(2, "0");

/** Dateiname: "Laermkartierung_<Bauherr>_<JJJJ-MM-TT_HHMM>.png" */
export function nachweisDateiname(bauherrLabel: string, jetzt = new Date()): string {
  const name = bauherrLabel.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "Projekt";
  return `Laermkartierung_${name}_${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}_${zwei(jetzt.getHours())}${zwei(jetzt.getMinutes())}.png`;
}

export interface NachweisAngaben {
  /** Bauadresse, wie sie im Protokoll steht */
  adresse: string;
  lat: number;
  lon: number;
  /** Ergebnis der Lärmkartierung am Standort („Straße: LDEN 55 bis 60 dB(A)“ oder „Kein kartierter Straßenlärm am Standort“) */
  ergebnis: string | null;
  /** true: Die Adresse wurde nur auf Straßenebene gefunden */
  ungenau: boolean;
}

/** Textzeilen unter der Karte. */
export function nachweisZeilen(k: Pick<LaermKarteAntwort, "ebenenText" | "quelle" | "grundkarteQuelle" | "abgerufenAm">, a: NachweisAngaben): string[] {
  const d = new Date(k.abgerufenAm);
  const datum = `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}.${d.getFullYear()}`;
  const koord = `${a.lat.toFixed(5).replace(".", ",")}° N, ${a.lon.toFixed(5).replace(".", ",")}° O`;
  return [
    `Lärmkartierung am Standort: ${a.adresse}`,
    `Standortmarke in der Bildmitte (${koord})${a.ungenau ? ", Adresse nur auf Straßenebene gefunden" : ""}. Ausschnitt etwa ${Math.round((2 * KARTE.halbeBreiteM) / 100) / 10} km breit.`,
    `Dargestellt: ${k.ebenenText}. ${a.ergebnis ? `Wert am Standort: ${a.ergebnis}.` : "Wert am Standort: nicht ermittelt."}`,
    `Quelle: ${k.quelle}. Abgerufen am ${datum}.`,
    k.grundkarteQuelle,
  ];
}

/** Bild zusammensetzen (nur im Browser): Grundkarte, Lärm-Ebenen, Standortmarke, Textfeld. */
export async function nachweisBild(k: LaermKarteAntwort, a: NachweisAngaben): Promise<Blob> {
  const laden = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Ein Kartenbild ließ sich nicht lesen."));
      img.src = src;
    });
  const [grund, ...ebenen] = await Promise.all([k.grundkarte, ...k.ebenen].map(laden));
  const legende = await Promise.all(k.legende.map(async (e) => ({ text: e.text, bild: await laden(e.bild) })));
  const canvas = document.createElement("canvas");
  canvas.width = KARTE.breite;
  canvas.height = KARTE.hoehe + FUSS_HOEHE;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Das Bild ließ sich nicht erzeugen.");
  // Das PNG ist ein Dokument zum Weitergeben, kein Teil der Oberfläche: feste Druckfarben statt der Tokens des Dark Mode
  const [papier, tinte, marke] = ["rgb(255, 255, 255)", "rgb(20, 20, 20)", "rgb(200, 0, 0)"];
  c.fillStyle = papier;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(grund, 0, 0, KARTE.breite, KARTE.hoehe);
  c.globalAlpha = EBENEN_DECKKRAFT;
  for (const e of ebenen) c.drawImage(e, 0, 0, KARTE.breite, KARTE.hoehe);
  c.globalAlpha = 1;
  // Standortmarke: Ring mit Fadenkreuz in der Bildmitte
  const [x, y] = [KARTE.breite / 2, KARTE.hoehe / 2];
  for (const [farbe, breite] of [[papier, 7], [marke, 3]] as const) {
    c.strokeStyle = farbe;
    c.lineWidth = breite;
    c.beginPath();
    c.arc(x, y, 16, 0, 2 * Math.PI);
    c.moveTo(x - 28, y);
    c.lineTo(x - 8, y);
    c.moveTo(x + 8, y);
    c.lineTo(x + 28, y);
    c.moveTo(x, y - 28);
    c.lineTo(x, y - 8);
    c.moveTo(x, y + 8);
    c.lineTo(x, y + 28);
    c.stroke();
  }
  // Legende oben links auf weißem Feld: Farbfelder mit Text, oder das fertige Legendenbild des Dienstes
  if (legende.length) {
    // Ein einzelnes großes Bild ohne Text ist die fertige Legende eines WMS; kleine Farbfelder ohne Text bekommen einen Standardtext
    const fertig = legende.length === 1 && !legende[0].text && legende[0].bild.width > 40 ? legende[0].bild : null;
    const zeile = 24;
    const b = fertig ? Math.min(fertig.width, 320) + 20 : legende.some((e) => !e.text) ? 300 : 190;
    const h = 34 + (fertig ? (fertig.height * (b - 20)) / fertig.width : legende.length * zeile) + 8;
    c.fillStyle = papier;
    c.fillRect(12, 12, b, h);
    c.strokeStyle = tinte;
    c.lineWidth = 1;
    c.strokeRect(12.5, 12.5, b, h);
    c.fillStyle = tinte;
    c.textBaseline = "top";
    c.font = "bold 14px Inter, Arial, sans-serif";
    c.fillText("LDEN in dB(A)", 22, 20, b - 20);
    if (fertig) c.drawImage(fertig, 22, 44, b - 20, (fertig.height * (b - 20)) / fertig.width);
    else {
      c.font = "14px Inter, Arial, sans-serif";
      legende.forEach((e, i) => {
        c.globalAlpha = EBENEN_DECKKRAFT;
        c.drawImage(e.bild, 22, 44 + i * zeile, 20, 20);
        c.globalAlpha = 1;
        c.fillText(e.text || "kartierte Lärmfläche, Pegel siehe Text", 52, 47 + i * zeile, b - 50);
      });
    }
  }
  c.fillStyle = tinte;
  c.textBaseline = "top";
  nachweisZeilen(k, a).forEach((zeile, i) => {
    c.font = `${i === 0 ? "bold 18px" : "15px"} Inter, Arial, sans-serif`;
    c.fillText(zeile, 16, KARTE.hoehe + 14 + i * 26, KARTE.breite - 32);
  });
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Das Bild ließ sich nicht erzeugen."))), "image/png"));
}

// Was nach „Planungsprotokoll erstellen“ leer bleibt, mit Grund und dem Ort, an dem es sich ergänzen lässt (Wunsch ABM
// 03.12.2026: ein Knopf, alles Fehlende in einem Fenster). Genannt wird nur, was die App befüllen könnte: Seite 1 und die
// Kreuze, für die es in der Vorlage ein Feld gibt. Planungsentscheidungen im Rest des Formulars gehören nicht dazu.

import type { PartyRole, ProtokollVorlage, StandortWert } from "../types";
import type { ProtokollDaten } from "./daten";
import { STANDORT_KOPF, SUCH_LABEL } from "./seite1";
import { ANGABE_LABEL, THEMA_LABEL, type AngabeThema } from "./standort";
import { HAERTE_LABEL, HAERTE_THEMA } from "./versorger";
import { ANKREUZ, ankreuzWerte, leereFelder } from "./zuordnung";

/** Wo sich die Angabe ergänzen lässt (Sprungziel im Reiter) */
export type OffenOrt = "angaben" | "standort" | "bauvorhaben" | "uebersicht";
export const ORT_TEXT: Record<OffenOrt, string> = {
  angaben: "Angaben für Seite 1",
  standort: "Standortangaben",
  bauvorhaben: "Angaben zum Bauvorhaben",
  uebersicht: "Übersicht, Projektdaten",
};

export interface OffenerPunkt {
  was: string;
  grund: string;
  ort: OffenOrt;
}

export interface OffenePunkte {
  /** Leere Felder auf Seite 1, die ins Protokoll gehören */
  seite1: OffenerPunkt[];
  /** Kreuze, die nicht gesetzt wurden */
  kreuze: OffenerPunkt[];
  /** Meldungen der Suche ohne eigenes Feld (z. B. „Suche abgebrochen“) */
  hinweise: string[];
  /** Felder, die oft zu Recht leer sind (nur zur Kenntnis, lösen kein Fenster aus) */
  nebenbei: string[];
}

/** Felder, die häufig zu Recht leer bleiben: genannt, aber ohne Aufforderung. */
const NEBENBEI = new Set(["Hausbau-Nr.", "Mobil des Bauherrn", "Gemarkung", "Ortsteil", "Flur/Flurstück"]);

const KREUZ_GRUND: Record<string, { grund: string; ort: OffenOrt }> = {
  laermpegel: { grund: "Die Lärmkartierung nennt am Standort keinen Pegel. Bestehen Anforderungen, den Bereich von Hand wählen.", ort: "bauvorhaben" },
  bplan: { grund: "Noch nicht gewählt.", ort: "bauvorhaben" },
  haustyp: { grund: "Noch nicht gewählt.", ort: "bauvorhaben" },
  gebaeudeklasse: { grund: "Noch nicht gewählt (wird mit dem Haustyp vorgeschlagen).", ort: "bauvorhaben" },
  [HAERTE_THEMA]: { grund: "Die Websuche hat den Härtebereich für diesen Ort nicht sicher gefunden. Bitte von Hand wählen.", ort: "standort" },
};
const STANDORT_GRUND = "Nicht ermittelt oder nicht übernommen. In den Standortangaben prüfen und übernehmen.";

const themaLabel = (thema: string): string =>
  thema === HAERTE_THEMA ? HAERTE_LABEL : ((ANGABE_LABEL as Record<string, string>)[thema as AngabeThema] ?? (THEMA_LABEL as Record<string, string>)[thema] ?? thema);

/**
 * `sucheOffen`: die Zeilen „Rolle: Grund“ der letzten Suche (seite1.ts). Sie liefern den Grund zu einer leeren Rolle; Zeilen
 * ohne passendes leeres Feld kommen als Hinweis mit.
 */
export function offenePunkte(vorlage: ProtokollVorlage, daten: ProtokollDaten, angaben: Record<string, StandortWert> | undefined, sucheOffen: string[] = []): OffenePunkte {
  const benutzt = new Set<string>();
  const sucheZu = (rolle: PartyRole): string | null => {
    const kopf = `${SUCH_LABEL[rolle] ?? ""}: `;
    const zeile = SUCH_LABEL[rolle] ? sucheOffen.find((x) => x.startsWith(kopf)) : undefined;
    if (!zeile) return null;
    benutzt.add(zeile);
    return zeile.slice(kopf.length);
  };

  const seite1: OffenerPunkt[] = [];
  const nebenbei: string[] = [];
  for (const f of leereFelder(vorlage, daten)) {
    if (NEBENBEI.has(f.was)) nebenbei.push(f.was);
    else if (f.rolle) {
      // FB-22 fragt eine Genehmigungsbehörde ab: Grund vom Bauamt, sonst von der Gemeinde
      const grund = sucheZu(f.rolle as PartyRole) ?? (f.rolle === "bauamt" ? sucheZu("gemeinde") : null);
      seite1.push({ was: f.was, grund: grund ?? (f.rolle === "architekt" ? "Die Bürodaten fehlen (Einstellungen)." : "Am Projekt nicht eingetragen."), ort: "angaben" });
    } else seite1.push({ was: f.was, grund: "Am Projekt nicht eingetragen.", ort: f.was.startsWith("Bauort") || f.was === "Bundesland" ? "uebersicht" : "angaben" });
  }

  // Gescheiterte Standortanalyse: ihre Meldung (z. B. „Adresse nicht gefunden“) ist der Grund für die Standort-Kreuze
  const standortZeile = sucheOffen.find((x) => x.startsWith(STANDORT_KOPF));
  if (standortZeile) benutzt.add(standortZeile);
  const standortGrund = standortZeile ? standortZeile.slice(STANDORT_KOPF.length) : STANDORT_GRUND;

  const kreuze: OffenerPunkt[] = [];
  for (const thema of Object.keys(ANKREUZ[vorlage])) {
    if (angaben?.[thema]) continue;
    const g = KREUZ_GRUND[thema] ?? { grund: standortGrund, ort: "standort" as const };
    kreuze.push({ was: themaLabel(thema), ...g });
  }
  for (const wert of ankreuzWerte(vorlage, angaben).offen) kreuze.push({ was: wert, grund: "Für diesen Wert hat die Vorlage kein Kästchen. Bitte im PDF von Hand vermerken.", ort: "standort" });

  // Suchzeilen zu Rollen, die diese Vorlage nicht abfragt oder die inzwischen gefüllt sind, entfallen
  const rollenKoepfe = Object.values(SUCH_LABEL).map((l) => `${l}: `);
  const hinweise = sucheOffen.filter((x) => !benutzt.has(x) && !rollenKoepfe.some((k) => x.startsWith(k)));
  return { seite1, kreuze, hinweise, nebenbei };
}

/** Anzahl der Punkte, die ein Fenster rechtfertigen. */
export const offenAnzahl = (o: OffenePunkte) => o.seite1.length + o.kreuze.length + o.hinweise.length;

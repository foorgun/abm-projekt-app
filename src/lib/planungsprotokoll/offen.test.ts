// Was nach „Planungsprotokoll erstellen“ leer bleibt: Liste mit Grund und Ort (erfundene Daten).
import { describe, expect, it } from "vitest";
import { createDemoRepo } from "../demoRepo";
import type { Dataset, StandortWert } from "../types";
import { protokollDaten } from "./daten";
import { offenAnzahl, offenePunkte } from "./offen";

const admin = { name: "Mehmet Cetin", role: "admin" as const };
const wert = (w: string): StandortWert => ({ wert: w, anzeige: w, quelle: null, abgerufenAm: null, geaendert: false });

async function daten(ohne: string[] = []) {
  const repo = createDemoRepo("2026-12-03", { delayMs: 0 });
  const d = await repo.load(admin);
  const p = d.projects[0];
  const data: Dataset = { ...d, parties: d.parties.filter((x) => x.projectId !== p.id || !ohne.includes(x.role)) };
  return protokollDaten(data, p.id);
}

describe("offenePunkte", () => {
  it("leere Rolle: Grund aus der Suche, sonst „nicht eingetragen“; Suchzeilen ohne Feld werden Hinweise", async () => {
    const d = await daten(["strom", "wasser"]);
    const o = offenePunkte("bien-zenker", d, {}, ["Stromnetzbetreiber: unsicherer Treffer („Beispielwerke“), bitte prüfen.", "PLZ des Bauorts: nicht eindeutig ermittelt.", "Gemeinde: nicht gefunden."]);
    expect(o.seite1.find((x) => x.was === "Strom")).toMatchObject({ grund: "unsicherer Treffer („Beispielwerke“), bitte prüfen.", ort: "angaben" });
    expect(o.seite1.find((x) => x.was === "Wasser")?.grund).toBe("Am Projekt nicht eingetragen.");
    // Bien-Zenker fragt die Gemeinde nicht eigens ab: Die Zeile entfällt, wenn die Genehmigungsbehörde gefüllt ist
    expect(o.hinweise).toEqual(["PLZ des Bauorts: nicht eindeutig ermittelt."]);
  });

  it("Kreuze: jedes Thema der Vorlage ohne Wert, mit der Karte, in der es sich setzen lässt; Radon gehört bei FB-22 dazu", async () => {
    const d = await daten();
    const leer = offenePunkte("bien-zenker", d, undefined);
    expect(leer.kreuze.map((x) => x.was)).toEqual(expect.arrayContaining(["Schneelastzone", "Radonvorsorgegebiet", "Wasserhärtebereich", "Haustyp", "Bebauungsplan vorhanden"]));
    expect(leer.kreuze.find((x) => x.was === "Haustyp")?.ort).toBe("bauvorhaben");
    expect(leer.kreuze.find((x) => x.was === "Radonvorsorgegebiet")?.ort).toBe("standort");
    const mit = offenePunkte("bien-zenker", d, { radon: wert("nein"), haustyp: wert("efh"), schneelast: wert("3a") });
    expect(mit.kreuze.map((x) => x.was)).not.toContain("Radonvorsorgegebiet");
    expect(mit.kreuze.map((x) => x.was)).not.toContain("Haustyp");
    // Wert ohne Kästchen in der Vorlage: von Hand vermerken
    expect(mit.kreuze.find((x) => x.was === "3a")?.grund).toContain("kein Kästchen");
    // Schwabenhaus hat kein Feld für den Lärmpegelbereich: Er wird dort nicht als fehlend gemeldet
    expect(offenePunkte("schwabenhaus", d, undefined).kreuze.map((x) => x.was).some((x) => x.startsWith("Lärmpegelbereich"))).toBe(false);
  });

  it("gescheiterte Standortanalyse: ihre Meldung ist der Grund der Standort-Kreuze, kein eigener Hinweis", async () => {
    const d = await daten();
    const o = offenePunkte("bien-zenker", d, undefined, ["Standortangaben: Die Adresse „Ahornweg, 89079 Musterstadt“ wurde nicht gefunden."]);
    expect(o.kreuze.find((x) => x.was === "Schneelastzone")?.grund).toBe("Die Adresse „Ahornweg, 89079 Musterstadt“ wurde nicht gefunden.");
    expect(o.kreuze.find((x) => x.was === "Haustyp")?.grund).toBe("Noch nicht gewählt.");
    expect(o.hinweise).toEqual([]);
  });

  it("oft zu Recht leere Felder lösen kein Fenster aus", async () => {
    const d = await daten();
    const voll = Object.fromEntries(["schneelast", "erdbeben", "wasserschutz", "radon", "kueste", "wasserhaerte", "bplan", "laermpegel", "haustyp", "gebaeudeklasse"].map((t) => [t, wert(t === "schneelast" ? "2" : t === "haustyp" ? "efh" : t === "kueste" ? "ueber30" : t === "wasserhaerte" ? "hart" : t === "bplan" || t === "radon" ? "ja" : t === "erdbeben" || t === "wasserschutz" ? "keine" : "1")]));
    const o = offenePunkte("bien-zenker", { ...d, projektNr: null, bauort: { ...d.bauort, ortsteil: null, gemarkung: null } }, voll);
    expect(o.nebenbei).toEqual(expect.arrayContaining(["Hausbau-Nr.", "Ortsteil", "Gemarkung"]));
    expect(o.kreuze).toEqual([]);
    expect(offenAnzahl(o)).toBe(o.seite1.length);
  });
});

import { describe, expect, it } from "vitest";
import { beschreibe, neuerPfad, planeZusammenfuehrung, type Seite } from "./zusammenfuehren";

const K = "11111111-1111-1111-1111-111111111111";
const D = "22222222-2222-2222-2222-222222222222";

function seite(id: string, p: Record<string, unknown> = {}, rest: Partial<Seite> = {}): Seite {
  return {
    project: { id, abm_nr: null, is_demo: false, baubegleitung: true, notes: null, ...p },
    bauherr: null, steps: [], parties: [], tasks: [], documents: [], ...rest,
  };
}
const paar = { name: "Muster", behalten: K, loeschen: D };

describe("planeZusammenfuehrung", () => {
  it("füllt nur leere Felder und überschreibt nichts", () => {
    const plan = planeZusammenfuehrung(paar,
      seite(K, { abm_nr: "9999-1", location: "Neustadt", salesperson_id: null }),
      seite(D, { location: "Altstadt", salesperson_id: "v1", flurstueck: "12/3" }), {});
    expect(plan.projektFelder).toEqual({ salesperson_id: "v1", flurstueck: "12/3" });
  });

  it("überträgt Ja/Nein-Felder nie (Standardwert im Bestand)", () => {
    const plan = planeZusammenfuehrung(paar, seite(K, { baubegleitung: false }), seite(D, { baubegleitung: true }), {});
    expect(plan.projektFelder).toEqual({});
  });

  it("lässt die Import-Notiz zur fehlenden ABM-Nr. weg, wenn es eine Nummer gibt", () => {
    const plan = planeZusammenfuehrung(paar, seite(K, { abm_nr: "9999-1" }), seite(D, { notes: "ABM-Nr. in der Excel unvollständig: 9999-" }), {});
    expect(plan.projektFelder.notes).toBeUndefined();
  });

  it("hängt andere Notizen an", () => {
    const plan = planeZusammenfuehrung(paar, seite(K, { notes: "a" }), seite(D, { notes: "b" }), {});
    expect(plan.projektFelder.notes).toBe("a\nb");
  });

  it("setzt die ABM-Nr. erst nach dem Löschen: ausdrücklich oder vom Duplikat", () => {
    expect(planeZusammenfuehrung({ ...paar, abm_nr: "9999-12" }, seite(K, { abm_nr: "9999-1" }), seite(D, { abm_nr: "9999-12" }), {}).abmNrDanach).toBe("9999-12");
    expect(planeZusammenfuehrung(paar, seite(K), seite(D, { abm_nr: "9999-5" }), {}).abmNrDanach).toBe("9999-5");
    const beide = planeZusammenfuehrung(paar, seite(K, { abm_nr: "9999-1" }), seite(D, { abm_nr: "9999-2" }), {});
    expect(beide.abmNrDanach).toBeNull();
    expect(beide.hinweise[0]).toContain("9999-2");
  });

  it("ergänzt leere Angaben beim Bauherrn, übernimmt ihn, wenn keiner da ist", () => {
    const bk = { id: "b1", name: "A", phone2: null, email2: "", is_demo: false, created_at: "x" };
    const bd = { id: "b2", name: "B", phone2: "0123", email2: "a@b.de", is_demo: false, created_at: "y" };
    const plan = planeZusammenfuehrung(paar, seite(K, {}, { bauherr: bk }), seite(D, {}, { bauherr: bd }), {});
    expect(plan.bauherrFelder).toEqual({ phone2: "0123", email2: "a@b.de" });
    expect(planeZusammenfuehrung(paar, seite(K), seite(D, {}, { bauherr: bd }), {}).bauherrUebernehmen).toBe("b2");
  });

  it("übernimmt fehlende Schritte und Beteiligte, vorhandene nicht", () => {
    const plan = planeZusammenfuehrung(paar,
      seite(K, {}, { steps: [{ step_key: "plangespraech", occurred_on: "2026-01-01" }], parties: [{ role: "vermesser", name: "X" }] }),
      seite(D, {}, {
        steps: [{ step_key: "plangespraech", occurred_on: "2025-12-01" }, { step_key: "baugesuch_uebergabe", occurred_on: "2026-02-01" }],
        parties: [{ role: "vermesser", name: "Y" }, { role: "statiker", name: "Z" }],
      }), {});
    expect(plan.schritte.map((s) => s.step_key)).toEqual(["baugesuch_uebergabe"]);
    expect(plan.schritte[0].project_id).toBe(K);
    expect(plan.beteiligte.map((p) => p.role)).toEqual(["statiker"]);
  });

  it("Aufgaben: erledigte Warnung übernehmen, Angaben-Aufgaben liegen lassen, eigene verschieben", () => {
    const plan = planeZusammenfuehrung(paar,
      seite(K, {}, { tasks: [{ id: "k1", source: "warnung", source_key: `einverstaendnis_fehlt:${K}:hinweis`, status: "offen", title: "E" }] }),
      seite(D, {}, { tasks: [
        { id: "d1", source: "warnung", source_key: `einverstaendnis_fehlt:${D}:hinweis`, status: "erledigt", done_at: "2026-01-02", title: "E" },
        { id: "d2", source: "manuell", source_key: `angaben:${D}`, status: "offen", title: "Fehlende Angaben" },
        { id: "d3", source: "manuell", source_key: null, status: "offen", title: "Statiker anrufen" },
        { id: "d4", source: "warnung", source_key: `contract_open:${D}:hinweis`, status: "offen", title: "Vertrag" },
      ] }), {});
    expect(plan.aufgabenErledigen).toEqual([{ id: "k1", done_at: "2026-01-02", title: "E" }]);
    expect(plan.aufgabenVerschieben).toEqual([{ id: "d3", title: "Statiker anrufen" }]);
  });

  it("Dokumente: gleiche Datei bleibt, andere ziehen mit neuem Pfad um", () => {
    const plan = planeZusammenfuehrung(paar,
      seite(K, {}, { documents: [{ id: "k", name: "WV.pdf", size_bytes: 10, storage_path: `${K}/a/WV.pdf` }] }),
      seite(D, {}, { documents: [
        { id: "x", name: "WV.pdf", size_bytes: 10, storage_path: `${D}/b/WV.pdf` },
        { id: "y", name: "Lageplan.pdf", size_bytes: 20, storage_path: `${D}/c/Lageplan.pdf` },
      ] }), {});
    expect(plan.dokumenteDoppelt).toEqual(["WV.pdf"]);
    expect(plan.dokumenteVerschieben).toEqual([{ id: "y", name: "Lageplan.pdf", von: `${D}/c/Lageplan.pdf`, nach: `${K}/c/Lageplan.pdf` }]);
  });

  it("gleicher Name, andere Größe: beide bleiben, mit Hinweis", () => {
    const plan = planeZusammenfuehrung(paar,
      seite(K, {}, { documents: [{ id: "k", name: "WV.pdf", size_bytes: 10, storage_path: `${K}/a/WV.pdf` }] }),
      seite(D, {}, { documents: [{ id: "x", name: "WV.pdf", size_bytes: 11, storage_path: `${D}/b/WV.pdf` }] }), {});
    expect(plan.dokumenteVerschieben).toHaveLength(1);
    expect(plan.hinweise[0]).toContain("anderer Größe");
  });

  it("sperrt bei Einträgen, die das Skript nicht übertragen kann, und bei Demo-Projekten", () => {
    expect(planeZusammenfuehrung(paar, seite(K), seite(D), { planungsprotokolle: 2, invoices: 0 }).sperren).toEqual([
      "planungsprotokolle: 2 Einträge am zu löschenden Projekt (von Hand übertragen)",
    ]);
    expect(planeZusammenfuehrung(paar, seite(K), seite(D, { is_demo: true }), {}).sperren).toContain("Demo-Projekt beteiligt");
    expect(planeZusammenfuehrung(paar, seite(K), seite(K), {}).sperren).toContain("behalten und löschen sind dasselbe Projekt");
  });

  it("nichts zu übertragen ergibt eine leere Beschreibung", () => {
    expect(beschreibe(planeZusammenfuehrung(paar, seite(K, { abm_nr: "1-1" }), seite(D), {}))).toEqual([]);
  });
});

describe("neuerPfad", () => {
  it("tauscht nur die Projekt-ID vorn", () => {
    expect(neuerPfad(`${D}/r/datei.pdf`, D, K)).toBe(`${K}/r/datei.pdf`);
  });
  it("lehnt fremde Pfade ab", () => {
    expect(() => neuerPfad(`${K}/r/datei.pdf`, D, K)).toThrow();
  });
});

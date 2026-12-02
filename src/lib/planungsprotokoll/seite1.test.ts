// „Seite 1 ausfüllen“: drei Suchen zugleich, nur leere Rollen, unsichere Treffer bleiben offen (Demo-Repo, erfundene Daten).
import { describe, expect, it } from "vitest";
import { createDemoRepo } from "../demoRepo";
import type { Repo } from "../repo";
import type { Dataset, PartyRole } from "../types";
import { protokollDaten } from "./daten";
import { bauortPlzFehlt, bauortSchluessel, seite1Ermitteln, seite1Neu, seite1Offen } from "./seite1";

const admin = { name: "Mehmet Cetin", role: "admin" as const };
const SUCHROLLEN: PartyRole[] = ["gemeinde", "bauamt", "wasser", "abwasser", "strom", "schornsteinfeger"];

/** Demo-Projekt mit vollständigem Bauort (erfunden) und ohne die gesuchten Rollen. */
async function vorbereiten(behalten: PartyRole[] = []) {
  const repo = createDemoRepo("2026-11-11", { delayMs: 0 });
  const d = await repo.load(admin);
  const p = d.projects[0];
  const data: Dataset = {
    ...d,
    parties: d.parties.filter((x) => x.projectId !== p.id || !SUCHROLLEN.includes(x.role) || behalten.includes(x.role)),
    bauherren: d.bauherren.map((b) => (b.projectId === p.id ? { ...b, siteStreet: "Musterstraße 3", sitePostalCode: "89000", siteCity: "Musterstadt", siteState: "Baden-Württemberg" } : b)),
    standortAngaben: d.standortAngaben.filter((x) => x.projectId !== p.id),
  };
  return { repo, data, p };
}

describe("Seite 1 ausfüllen", () => {
  it("trägt Gemeinde, Bauamt, Wasser, Abwasser und Schornsteinfeger ein; unsicherer Strom bleibt offen", async () => {
    const { repo, data, p } = await vorbereiten();
    const e = await seite1Ermitteln(repo, data, p.id);
    expect(Object.keys(e.parties).sort()).toEqual(["abwasser", "bauamt", "gemeinde", "schornsteinfeger", "wasser"]);
    expect(e.parties.schornsteinfeger?.name).toBe("Erika Rußmann");
    expect(e.parties.bauamt?.email).toBe("bauordnung@demo.example");
    // Leere Felder kommen als null, nicht als leere Zeichenkette
    expect(e.parties.wasser?.email).toBeNull();
    expect(e.offen.some((x) => x.startsWith("Stromnetzbetreiber: unsicherer Treffer"))).toBe(true);
    expect(e.standort && Object.keys(e.standort).length).toBeGreaterThan(0);
    // Sichere Wasserhärte aus der Versorgersuche kommt mit zu den Standortangaben
    expect(e.standort?.wasserhaerte).toMatchObject({ wert: "hart", geaendert: false });
    expect(Object.keys(e.standort ?? {}).length).toBeGreaterThan(1);
    expect(e.eingetragen).toContain("Wasserhärtebereich: hart (15,2 °dH)");
    expect(seite1Neu(e)).toBe(true);
  });

  it("Wasserhärte: zu schon übernommenen Standortangaben dazu, unsichere und vorhandene nicht", async () => {
    const { repo, data, p } = await vorbereiten();
    const radon = { wert: "nein", anzeige: "x", quelle: null, abgerufenAm: null, geaendert: false };
    const mit = (angaben: Dataset["standortAngaben"][number]["angaben"]) => ({ ...data, standortAngaben: [{ projectId: p.id, angaben, geaendertAm: "2026-11-11" }] });
    const dazu = await seite1Ermitteln(repo, mit({ radon }), p.id);
    expect(Object.keys(dazu.standort ?? {}).sort()).toEqual(["radon", "wasserhaerte"]);
    // schon übernommen (z. B. von Hand geändert): bleibt
    const vorhanden = await seite1Ermitteln(repo, mit({ radon, wasserhaerte: { ...radon, wert: "weich" } }), p.id);
    expect(vorhanden.standort).toBeNull();
    // nur vom Vorlieferanten bekannt: nicht übernehmen
    const unsicher: Repo = {
      ...repo,
      versorgerSuchen: async (a) => {
        const r = await repo.versorgerSuchen(a);
        if (r.ok && r.vorschlaege.wasser?.haerte) r.vorschlaege.wasser = { ...r.vorschlaege.wasser, haerte: { ...r.vorschlaege.wasser.haerte, sicher: false } };
        return r;
      },
    };
    expect((await seite1Ermitteln(unsicher, mit({ radon }), p.id)).standort).toBeNull();
  });

  it("PLZ des Bauorts fehlt: Die Standortanalyse läuft zuerst, ihre PLZ geht in die Versorger- und die Schornsteinfegersuche und wird eingetragen", async () => {
    const { repo, data, p } = await vorbereiten();
    // wie bei einem Projekt aus einer Honorarvereinbarung: „Straße, Ort“ ohne PLZ
    const ohne: Dataset = {
      ...data,
      projects: data.projects.map((x) => (x.id === p.id ? { ...x, location: "Musterstadt", bundesland: "BW" } : x)),
      bauherren: data.bauherren.map((b) => (b.projectId === p.id ? { ...b, siteStreet: null, sitePostalCode: null, siteCity: null, buildingAddress: "Musterstraße 3, Musterstadt" } : b)),
    };
    expect(bauortPlzFehlt(ohne, p.id)).toContain("PLZ des Bauorts fehlt");
    const reihenfolge: string[] = [];
    const anfragen: { plz?: string }[] = [];
    const mit: Repo = {
      ...repo,
      standortAnalyse: async (id) => (reihenfolge.push("standort"), repo.standortAnalyse(id)),
      versorgerSuchen: async (a) => (reihenfolge.push("versorger"), anfragen.push(a), repo.versorgerSuchen(a)),
      schornsteinfegerSuchen: async (a) => (reihenfolge.push("feger"), anfragen.push(a), repo.schornsteinfegerSuchen(a)),
    };
    // Das Demo-Repo kennt das Projekt nur mit PLZ: die Antwort der Analyse hier wie von der echten Funktion ohne PLZ am Projekt
    mit.standortAnalyse = async (id) => {
      reihenfolge.push("standort");
      const r = await repo.standortAnalyse(id);
      return r.ok ? { ...r, plz: "89000" } : r;
    };
    const e = await seite1Ermitteln(mit, ohne, p.id);
    expect(reihenfolge[0]).toBe("standort");
    expect(reihenfolge.slice(1).sort()).toEqual(["feger", "versorger"]);
    expect(anfragen.map((a) => a.plz)).toEqual(["89000", "89000"]);
    expect(e.bauortPlz).toBe("89000");
    expect(e.eingetragen).toContain("PLZ des Bauorts: 89000");
    expect(Object.keys(e.parties)).toEqual(expect.arrayContaining(["bauamt", "wasser", "abwasser", "schornsteinfeger"]));
    expect(seite1Neu({ ...e, parties: {}, standort: null })).toBe(true);
    // Mit der PLZ im Feld „Bauort PLZ“ liest das Protokoll die Straße weiter aus der Bauadresse
    const danach: Dataset = { ...ohne, bauherren: ohne.bauherren.map((b) => (b.projectId === p.id ? { ...b, sitePostalCode: "89000" } : b)) };
    expect(protokollDaten(danach, p.id).bauort).toMatchObject({ strasse: "Musterstraße 3", plzOrt: "89000 Musterstadt" });
    expect(bauortPlzFehlt(danach, p.id)).toBeNull();
    expect(bauortSchluessel(danach, p.id)).not.toBe(bauortSchluessel(ohne, p.id));
  });

  it("PLZ des Bauorts nicht eindeutig: nichts eingetragen, Versorger und Schornsteinfeger bleiben mit Grund offen, keine Websuche", async () => {
    const { repo, data, p } = await vorbereiten();
    const ohne: Dataset = {
      ...data,
      projects: data.projects.map((x) => (x.id === p.id ? { ...x, location: "Musterstadt", bundesland: "BW" } : x)),
      bauherren: data.bauherren.map((b) => (b.projectId === p.id ? { ...b, siteStreet: null, sitePostalCode: null, siteCity: null, buildingAddress: "Musterstraße 3, Musterstadt" } : b)),
    };
    let suchen = 0;
    const mit: Repo = {
      ...repo,
      standortAnalyse: async (id) => {
        const r = await repo.standortAnalyse(id);
        return r.ok ? { ...r, plz: null } : r;
      },
      versorgerSuchen: async (a) => (suchen++, repo.versorgerSuchen(a)),
    };
    const e = await seite1Ermitteln(mit, ohne, p.id);
    expect(e.bauortPlz).toBeNull();
    expect(e.offen[0]).toContain("PLZ des Bauorts: nicht eindeutig ermittelt");
    // alle vier Versorgerrollen und der Schornsteinfeger nennen die fehlende PLZ
    expect(e.offen.filter((x) => /PLZ/.test(x)).length).toBe(6);
    expect(e.offen.some((x) => x.startsWith("Schornsteinfeger:"))).toBe(true);
    expect(suchen).toBe(0);
  });

  it("seite1Offen: nur, solange eine suchbare Rolle leer ist oder Standortangaben fehlen", async () => {
    const { data, p } = await vorbereiten();
    expect(seite1Offen(data, p.id)).toBe(true);
    const parties = [...data.parties.filter((x) => x.projectId !== p.id), ...SUCHROLLEN.map((role) => ({ id: role, projectId: p.id, role, name: "Schon da", contact: null }) as Dataset["parties"][number])];
    expect(seite1Offen({ parties, standortAngaben: [] }, p.id)).toBe(true);
    const standortAngaben = [{ projectId: p.id, angaben: { radon: { wert: "nein", anzeige: "x", quelle: null, abgerufenAm: null, geaendert: false } }, geaendertAm: "2026-11-11" }];
    expect(seite1Offen({ parties, standortAngaben }, p.id)).toBe(false);
    expect(seite1Offen({ parties: parties.filter((x) => x.role !== "wasser"), standortAngaben }, p.id)).toBe(true);
  });

  it("lässt Vorhandenes unverändert und sucht dafür nicht", async () => {
    const { repo, data, p } = await vorbereiten(["bauamt"]);
    const bauamt = data.parties.find((x) => x.projectId === p.id && x.role === "bauamt");
    const e = await seite1Ermitteln(repo, data, p.id);
    if (bauamt) expect(e.parties.bauamt).toBeUndefined();
    let gesucht = false;
    const alles = { ...data, parties: [...data.parties, ...SUCHROLLEN.map((role) => ({ id: role, projectId: p.id, role, name: "Schon da", contact: null }) as Dataset["parties"][number])] };
    const zaehlend: Repo = { ...repo, versorgerSuchen: async (a) => ((gesucht = true), repo.versorgerSuchen(a)), schornsteinfegerSuchen: async (a) => ((gesucht = true), repo.schornsteinfegerSuchen(a)) };
    const leer = await seite1Ermitteln(zaehlend, { ...alles, standortAngaben: [{ projectId: p.id, angaben: { radon: { wert: "nein", anzeige: "x", quelle: null, abgerufenAm: null, geaendert: false } }, geaendertAm: "2026-11-11" }] }, p.id);
    expect(gesucht).toBe(false);
    expect(seite1Neu(leer)).toBe(false);
  });

  it("meldet Fehler je Rolle statt abzubrechen", async () => {
    const { repo, data, p } = await vorbereiten();
    const kaputt: Repo = {
      ...repo,
      versorgerSuchen: async () => ({ ok: false, code: "limit", message: "Für heute aufgebraucht." }),
      schornsteinfegerSuchen: async () => {
        throw new Error("Netz weg");
      },
    };
    const e = await seite1Ermitteln(kaputt, data, p.id);
    expect(e.parties.gemeinde).toBeDefined();
    expect(e.offen).toContain("Genehmigungsbehörde (Bauamt): Für heute aufgebraucht.");
    expect(e.offen).toContain("Schornsteinfeger: Netz weg");
  });

  it("nennt einen fehlenden Wert beim Standort nur einmal", async () => {
    const { repo, data, p } = await vorbereiten();
    const m = "Bundesland des Bauorts fehlt.";
    const ohne: Repo = { ...repo, standortAnalyse: async () => ({ ok: false, code: "fehlende_angaben", message: m, fehlt: [m] }) };
    const e = await seite1Ermitteln(ohne, data, p.id);
    expect(e.offen).toContain(`Gemeinde: ${m}`);
  });

  it("Bundesland im Protokoll: ohne eigene Angabe das des Projekts", async () => {
    const { data, p } = await vorbereiten();
    const ohne: Dataset = { ...data, projects: data.projects.map((x) => (x.id === p.id ? { ...x, bundesland: "BW" } : x)), bauherren: data.bauherren.map((b) => (b.projectId === p.id ? { ...b, siteState: null } : b)) };
    expect(protokollDaten(ohne, p.id).bauort.bundesland).toBe("Baden-Württemberg");
  });
});

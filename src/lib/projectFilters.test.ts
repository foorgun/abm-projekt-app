import { describe, expect, it } from "vitest";
import { buildDemoDataset } from "../data/demoData";
import {
  compareAbm,
  DEFAULT_FILTERS,
  filterProjects,
  filtersFromParams,
  filtersToParams,
  matchesQuery,
  nextTaskFor,
  sortProjects,
} from "./projectFilters";

const db = buildDemoDataset("2026-10-09");
const ctx = { steps: db.stepDefinitions, companies: db.companies };
const reinhardt = db.projects.find((p) => p.bauherrLabel === "Reinhardt")!;

describe("Suche", () => {
  it("findet ABM-Nr. auch mit Leerzeichen oder ohne Bindestrich", () => {
    expect(reinhardt.abmNr).toBe("8161-1571");
    expect(matchesQuery(reinhardt, "8161-1571")).toBe(true);
    expect(matchesQuery(reinhardt, "8161 1571")).toBe(true);
    expect(matchesQuery(reinhardt, "81611571")).toBe(true);
    expect(matchesQuery(reinhardt, "8161-1572")).toBe(false);
  });

  it("findet Bauherr, Ort und Firma, Groß/Klein egal, mehrere Wörter UND-verknüpft", () => {
    expect(matchesQuery(reinhardt, "reinh")).toBe(true);
    expect(matchesQuery(reinhardt, "Reinhardt Ulm")).toBe(true);
    expect(matchesQuery(reinhardt, "Reinhardt Senden")).toBe(false);
    expect(matchesQuery(reinhardt, "zenker", "Bien-Zenker")).toBe(true);
  });

  it("vereinheitlicht Umlaute", () => {
    const p = { ...reinhardt, bauherrLabel: "Müller" };
    expect(matchesQuery(p, "mueller")).toBe(true);
    expect(matchesQuery(p, "Müll")).toBe(true);
  });

  it("findet auch den Nachnamen weiterer Bauherren", () => {
    expect(matchesQuery(reinhardt, "Sommer")).toBe(false);
    expect(matchesQuery(reinhardt, "Sommer", null, ["Reinhardt", "Sommer"])).toBe(true);
    expect(matchesQuery(reinhardt, "somm", null, ["Reinhardt", "Sommer"])).toBe(true);
    // beide Namen zusammen bleiben ein Treffer, zwei verschiedene Bauherren nicht
    expect(matchesQuery(reinhardt, "Reinhardt Sommer", null, ["Reinhardt", "Sommer"])).toBe(true);
    expect(matchesQuery(reinhardt, "Sommer Ulm", null, ["Reinhardt", "Sommer"])).toBe(true);
    expect(matchesQuery(reinhardt, "Sommer Senden", null, ["Reinhardt", "Sommer"])).toBe(false);
  });

  it("findet den zweiten Bauherrn über die Projektliste; ohne Kontaktdaten (Freiberufler) nicht", () => {
    const paar = db.bauherren.find((b) => b.nachname2 && b.nachname2 !== b.nachname)!;
    const f = { ...DEFAULT_FILTERS, q: paar.nachname2! };
    const mit = filterProjects(db.projects, "alle", f, { ...ctx, bauherren: db.bauherren });
    expect(mit.map((p) => p.id)).toContain(paar.projectId);
    expect(filterProjects(db.projects, "alle", f, ctx).map((p) => p.id)).not.toContain(paar.projectId);
  });
});

describe("Filter", () => {
  it("Tabs trennen Aktiv und Abgeschlossen, Storno nur auf Wunsch", () => {
    const anfragen = db.projects.filter((p) => p.status === "anfrage");
    expect(anfragen.length).toBeGreaterThan(0);
    expect(filterProjects(db.projects, "aktiv", DEFAULT_FILTERS, ctx).some((p) => p.status === "anfrage")).toBe(false);
    const alle = filterProjects(db.projects, "alle", DEFAULT_FILTERS, ctx);
    // Anfragen stehen in keinem Reiter (eigene Seite folgt), auch nicht mit "Stornierte zeigen"
    expect(alle.some((p) => p.status === "anfrage")).toBe(false);
    const aktiv = filterProjects(db.projects, "aktiv", DEFAULT_FILTERS, ctx);
    const fertig = filterProjects(db.projects, "abgeschlossen", DEFAULT_FILTERS, ctx);
    expect(alle.some((p) => p.status === "storno")).toBe(false);
    expect(aktiv.every((p) => p.status === "aktiv")).toBe(true);
    expect(fertig.every((p) => p.status === "abgeschlossen")).toBe(true);
    expect(alle.length).toBe(aktiv.length + fertig.length);
    expect(filterProjects(db.projects, "alle", { ...DEFAULT_FILTERS, storno: true }, ctx).length).toBe(db.projects.length - anfragen.length);
  });

  it("Filter sind kombinierbar", () => {
    const f = { ...DEFAULT_FILTERS, company: "c-bz", architect: reinhardt.architectId!, phase: "baugenehmigung" };
    const res = filterProjects(db.projects, "aktiv", f, ctx);
    expect(res).toContainEqual(reinhardt);
    expect(res.every((p) => p.companyId === "c-bz" && p.architectId === reinhardt.architectId)).toBe(true);
  });

  it("Filter ohne Firma", () => {
    const res = filterProjects(db.projects, "alle", { ...DEFAULT_FILTERS, company: "-" }, ctx);
    expect(res.length).toBeGreaterThan(0);
    expect(res.every((p) => p.companyId === null)).toBe(true);
  });

  it("Filter überleben den Weg über die URL", () => {
    const f = { ...DEFAULT_FILTERS, q: "ulm", company: "c-lh", sort: "abm" as const, storno: true };
    expect(filtersFromParams(filtersToParams(f))).toEqual(f);
    expect(filtersToParams(DEFAULT_FILTERS).toString()).toBe("");
  });
});

describe("Sortierung", () => {
  it("vergleicht ABM-Nummern numerisch, Bauvoranfragen ans Ende", () => {
    expect(["8161-101", "8161-99", "Bauvoranfrage", "8185-1"].sort(compareAbm)).toEqual(["8161-99", "8161-101", "8185-1", "Bauvoranfrage"]);
  });

  it("Eingang: neueste zuerst", () => {
    const s = sortProjects(db.projects, "eingang", db.stepDefinitions);
    for (let i = 1; i < s.length; i++) expect((s[i - 1].intakeMonth ?? "") >= (s[i].intakeMonth ?? "")).toBe(true);
  });
});

describe("Nächste Aufgabe", () => {
  it("nimmt die früheste offene", () => {
    const tasks = [
      { ...db.tasks[0], id: "a", projectId: "x", status: "offen" as const, dueOn: "2026-10-20" },
      { ...db.tasks[0], id: "b", projectId: "x", status: "offen" as const, dueOn: "2026-10-10" },
      { ...db.tasks[0], id: "c", projectId: "x", status: "erledigt" as const, dueOn: "2026-10-01" },
    ];
    expect(nextTaskFor("x", tasks)?.id).toBe("b");
    expect(nextTaskFor("y", tasks)).toBeNull();
  });
});

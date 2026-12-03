// @vitest-environment jsdom
// Reiter Planungsprotokoll, Formular „Angaben für Seite 1“: speichert nur geänderte Rollen und lädt neue Daten nach, damit
// es nichts löscht, was inzwischen anderswo eingetragen wurde (z. B. die Gemeinde aus den Standortangaben).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../components/Toast";
import { createDemoRepo } from "../../lib/demoRepo";
import type { Repo } from "../../lib/repo";
import { SessionProvider } from "../../lib/session";
import { DataProvider, useData } from "../../lib/store";
import type { Dataset } from "../../lib/types";
import { vorlageFuerFirma } from "../../lib/planungsprotokoll/vorlagen";
import { PlanungsprotokollTab } from "./PlanungsprotokollTab";

// Die PDF-Erzeugung selbst prüft planungsprotokoll.test.ts; hier zählt nur, mit welchem Datenstand sie aufgerufen wird
const erzeugt: Dataset[] = [];
vi.mock("../../lib/planungsprotokoll/erzeugen", async (original) => ({
  ...(await original<typeof import("../../lib/planungsprotokoll/erzeugen")>()),
  protokollErzeugen: async (_repo: Repo, data: Dataset) => {
    erzeugt.push(data);
    return { blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }), fileName: "Planungsprotokoll_Test.pdf", gesetzt: 0, leer: 0 };
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADMIN = { name: "Demo", role: "admin" } as const;

function Rahmen({ projectId }: { projectId: string }) {
  const { data } = useData();
  const project = data?.projects.find((p) => p.id === projectId);
  if (!project || !data) return null;
  return <PlanungsprotokollTab project={project} data={data} contact={data.bauherren.find((b) => b.projectId === projectId) ?? null} />;
}

async function warten() {
  for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0)));
}

describe("PlanungsprotokollTab: Angaben für Seite 1", () => {
  let host: HTMLDivElement;
  let root: Root;
  let repo: Repo;
  let projectId: string;

  const anzeigen = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <SessionProvider auth={null}>
            <ToastProvider>
              <DataProvider repo={repo}>
                <Rahmen projectId={projectId} />
              </DataProvider>
            </ToastProvider>
          </SessionProvider>
        </MemoryRouter>,
      );
    });
    await warten();
  };
  const tippen = async (id: string, wert: string) => {
    const el = host.ownerDocument.getElementById(id) as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, wert);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const knopf = (text: RegExp) => [...host.querySelectorAll("button")].find((b) => text.test(b.textContent ?? "")) as HTMLButtonElement;
  const partei = async (role: string) => (await repo.load(ADMIN)).parties.find((p) => p.projectId === projectId && p.role === role);

  beforeEach(async () => {
    repo = createDemoRepo("2026-10-24", { delayMs: 0 });
    const p = (await repo.load(ADMIN)).projects[0];
    projectId = p.id;
    await repo.updateProject(p.id, { project: { bundesland: "BW", location: "89000 Musterstadt" }, parties: { gemeinde: null, erdbauer: null, baugrundgutachter: null } });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it("löscht keine Gemeinde, die nach dem Öffnen über die Standortangaben eingetragen wurde", async () => {
    await anzeigen();
    // Gemeinde übernehmen (Standortangaben), danach im Formular nur den Erdbauer eintragen und speichern
    await act(async () => knopf(/Alle übernehmen/).click());
    await warten();
    expect((await partei("gemeinde"))?.name).toBe("Gemeindeverwaltung Musterstadt");
    await tippen(`pp-${projectId}-erdbauer-name`, "Erdbau Muster");
    await act(async () => knopf(/Angaben speichern/).click());
    await warten();
    expect((await partei("erdbauer"))?.name).toBe("Erdbau Muster");
    expect((await partei("gemeinde"))?.name).toBe("Gemeindeverwaltung Musterstadt");
    // Das Formular zeigt die übernommene Gemeinde
    expect((host.ownerDocument.getElementById(`pp-${projectId}-gemeinde-name`) as HTMLInputElement).value).toBe("Gemeindeverwaltung Musterstadt");
  });

  it("Planungsprotokoll erzeugen: sucht zuerst, was auf Seite 1 fehlt, und erzeugt mit dem neuen Stand; beim zweiten Mal ohne Suche", async () => {
    // Projekt mit Vorlage (Hausbaufirma mit Planungsprotokoll) und vollständigem Bauort, ohne die gesuchten Beteiligten
    const d = await repo.load(ADMIN);
    const p = d.projects.find((x) => vorlageFuerFirma(d.companies.find((c) => c.id === x.companyId)?.name))!;
    projectId = p.id;
    await repo.updateProject(p.id, {
      project: { bundesland: "BW", location: "89000 Musterstadt" },
      bauherr: { phone: null, email: null, address: null, buildingAddress: null, siteStreet: "Musterstraße 3", sitePostalCode: "89000", siteCity: "Musterstadt" },
      parties: { gemeinde: null, bauamt: null, wasser: null, abwasser: null, strom: null, schornsteinfeger: null },
    });
    let suchen = 0;
    const basis = repo;
    repo = { ...basis, versorgerSuchen: async (a) => (suchen++, basis.versorgerSuchen(a)) };
    erzeugt.length = 0;
    await anzeigen();
    await act(async () => knopf(/^Planungsprotokoll erstellen/).click());
    for (let i = 0; i < 10 && !erzeugt.length; i++) await warten();
    expect(suchen).toBe(1);
    // Das PDF bekommt den Stand nach der Suche, nicht den von vor dem Klick
    const rollen = erzeugt[0].parties.filter((x) => x.projectId === p.id).map((x) => x.role);
    expect(rollen).toEqual(expect.arrayContaining(["bauamt", "wasser", "abwasser"]));
    expect(erzeugt[0].standortAngaben.find((x) => x.projectId === p.id)?.angaben.wasserhaerte?.wert).toBe("hart");
    // Das Ergebnis steht in einem Fenster, das sich am Ende des Vorgangs öffnet, weil eine Angabe offen blieb
    await warten();
    const fenster = () => host.querySelector('[role="dialog"]')?.textContent ?? "";
    expect(fenster()).toMatch(/Protokoll erstellt, \d+ Angaben fehlen/);
    // Der unsichere Strom steht mit dem Grund aus der Suche da, die gefundenen Rollen nicht
    expect(fenster()).toMatch(/Strom:\s*unsicherer Treffer/);
    expect(fenster()).not.toMatch(/Wasser:\s*Am Projekt/);
    expect(fenster()).toContain("Von der Suche neu eingetragen");
    // Kreuze ohne Wert nennen die Karte, in der sie sich wählen lassen
    expect(fenster()).toMatch(/Haustyp:\s*Noch nicht gewählt/);
    // Es gibt nur noch den einen Weg: kein Knopf „Seite 1 ausfüllen“
    expect(knopf(/^Seite 1 ausfüllen/)).toBeUndefined();
    await act(async () => knopf(/^Schließen/).click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toMatch(/Erstellt\. \d+ Angaben fehlen noch\./);
    // Der unsichere Strom bleibt offen: ein zweites Erzeugen sucht nicht noch einmal
    await warten();
    await act(async () => knopf(/^Planungsprotokoll erstellen/).click());
    for (let i = 0; i < 10 && erzeugt.length < 2; i++) await warten();
    expect(erzeugt.length).toBe(2);
    expect(suchen).toBe(1);
  });

  it("Bauort ohne PLZ: Die Suche ermittelt sie, speichert sie am Bauort und erzeugt damit; ohne eindeutige PLZ entsteht kein Protokoll", async () => {
    const d = await repo.load(ADMIN);
    const p = d.projects.find((x) => vorlageFuerFirma(d.companies.find((c) => c.id === x.companyId)?.name))!;
    projectId = p.id;
    await repo.updateProject(p.id, {
      project: { bundesland: "BW", location: "Musterstadt" },
      bauherr: { phone: null, email: null, address: null, buildingAddress: "Musterstraße 3, Musterstadt", siteStreet: null, sitePostalCode: null, siteCity: null },
      parties: { gemeinde: null, bauamt: null, wasser: null, abwasser: null, strom: null, schornsteinfeger: null },
    });
    const basis = repo;
    let plz: string | null = null;
    let websuchen = 0;
    repo = {
      ...basis,
      standortAnalyse: async (id) => {
        const r = await basis.standortAnalyse(id);
        return r.ok ? { ...r, plz: r.plz ? plz : null } : r;
      },
      versorgerSuchen: async (a) => (websuchen++, basis.versorgerSuchen(a)),
    };
    erzeugt.length = 0;
    await anzeigen();
    // 1. Die Adresssuche nennt keine eindeutige PLZ: kein PDF, keine Websuche, das fehlende Feld wird genannt
    await act(async () => knopf(/^Planungsprotokoll erstellen/).click());
    for (let i = 0; i < 10 && !host.querySelector(".form-error"); i++) await warten();
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("Kein Protokoll erstellt");
    expect(host.querySelector('[role="dialog"] .form-error')?.textContent).toContain("Die PLZ des Bauorts fehlt.");
    expect(erzeugt.length).toBe(0);
    expect(websuchen).toBe(0);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("PLZ des Bauorts: nicht eindeutig ermittelt");
    // 2. Aus dem Fenster heraus noch einmal suchen, jetzt mit eindeutiger PLZ: gespeichert, Versorger gesucht, Protokoll erstellt
    plz = "89000";
    await act(async () => knopf(/^Noch einmal suchen und neu erstellen/).click());
    for (let i = 0; i < 10 && !erzeugt.length; i++) await warten();
    await warten();
    expect(websuchen).toBe(1);
    expect((await basis.load(ADMIN)).bauherren.find((b) => b.projectId === p.id)).toMatchObject({ sitePostalCode: "89000", buildingAddress: "Musterstraße 3, Musterstadt" });
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("PLZ des Bauorts: 89000");
    expect(erzeugt.length).toBe(1);
    expect(erzeugt[0].parties.filter((x) => x.projectId === p.id).map((x) => x.role)).toEqual(expect.arrayContaining(["bauamt", "wasser", "abwasser"]));
    expect(host.querySelector(".form-error")).toBeNull();
  });

  it("Erstellte Fassung löschen: erst nach Rückfrage, Abbrechen lässt alles stehen", async () => {
    const d = await repo.load(ADMIN);
    const p = d.projects.find((x) => vorlageFuerFirma(d.companies.find((c) => c.id === x.companyId)?.name))!;
    projectId = p.id;
    const pdf = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    await repo.savePlanungsprotokoll({ projectId: p.id, vorlage: "schwabenhaus", variante: "bearbeitbar", fileName: "Planungsprotokoll_weg.pdf", blob: pdf });
    await repo.savePlanungsprotokoll({ projectId: p.id, vorlage: "schwabenhaus", variante: "flach", fileName: "Planungsprotokoll_bleibt.pdf", blob: pdf });
    await anzeigen();
    const zeilen = () => host.querySelectorAll('table[aria-label="Erstellte Planungsprotokolle"] tbody tr, [aria-label="Erstellte Planungsprotokolle"] tbody tr').length;
    const fassungen = async () => (await repo.load(ADMIN)).planungsprotokolle.filter((x) => x.projectId === p.id).length;
    expect(await fassungen()).toBe(2);
    const loeschKnopf = () => [...host.querySelectorAll("button")].find((b) => /Bearbeitbare.* löschen$|bearbeitbar.* löschen$/i.test(b.getAttribute("aria-label") ?? "")) as HTMLButtonElement;
    // Abbrechen: nichts passiert
    await act(async () => loeschKnopf().click());
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("Planungsprotokoll_weg.pdf");
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("nicht rückgängig");
    await act(async () => knopf(/^Abbrechen/).click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(await fassungen()).toBe(2);
    // Bestätigen: genau diese Fassung und ihr Dokument sind weg
    await act(async () => loeschKnopf().click());
    await act(async () => knopf(/^Endgültig löschen/).click());
    await warten();
    const nach = await repo.load(ADMIN);
    expect(nach.planungsprotokolle.filter((x) => x.projectId === p.id).map((x) => x.variante)).toEqual(["flach"]);
    expect(nach.documents.some((x) => x.name === "Planungsprotokoll_weg.pdf")).toBe(false);
    expect(nach.documents.some((x) => x.name === "Planungsprotokoll_bleibt.pdf")).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(zeilen()).toBeGreaterThan(0);
  });

  it("Angaben zum Bauvorhaben: Haustyp schlägt die Gebäudeklasse vor, gespeichert bei den Standortangaben; „Alle übernehmen“ behält sie und leitet den Lärmpegelbereich ab", async () => {
    await anzeigen();
    const feld = (t: string) => host.ownerDocument.getElementById(`bv-${projectId}-${t}`) as HTMLSelectElement;
    const waehlen = async (t: string, wert: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(feld(t), wert);
        feld(t).dispatchEvent(new Event("change", { bubbles: true }));
      });
    expect(knopf(/Bauvorhaben speichern/).disabled).toBe(true);
    await waehlen("haustyp", "zfh");
    expect(feld("gebaeudeklasse").value).toBe("1");
    await waehlen("bplan", "ja");
    await act(async () => knopf(/Bauvorhaben speichern/).click());
    await warten();
    const angaben = async () => (await repo.load(ADMIN)).standortAngaben.find((x) => x.projectId === projectId)?.angaben ?? {};
    expect(Object.fromEntries(Object.entries(await angaben()).map(([t, w]) => [t, w.wert]))).toEqual({ haustyp: "zfh", gebaeudeklasse: "1", bplan: "ja" });
    expect((await angaben()).haustyp).toMatchObject({ anzeige: "Zweifamilienhaus", geaendert: true });
    // Standortangaben übernehmen: Von Hand Gewähltes bleibt, der Demo-Lärm (LDEN 58 dB) ergibt Lärmpegelbereich II
    await act(async () => knopf(/Alle übernehmen/).click());
    await warten();
    const danach = await angaben();
    expect([danach.haustyp?.wert, danach.gebaeudeklasse?.wert, danach.bplan?.wert]).toEqual(["zfh", "1", "ja"]);
    expect(danach.laermpegel).toMatchObject({ wert: "2", geaendert: false });
    expect(feld("laermpegel").value).toBe("2");
    // „Übernommene Werte entfernen“ lässt die von Hand gewählten Angaben stehen
    await act(async () => knopf(/Übernommene Werte entfernen/).click());
    await warten();
    expect(Object.keys(await angaben()).sort()).toEqual(["bplan", "gebaeudeklasse", "haustyp"]);
  });

  it("Übersicht: beim Baugrundgutachter der Standard aus den Bürodaten, beim Vermesser der Eintrag im Projekt", async () => {
    await repo.updateProject(projectId, { parties: { vermesser: { name: "Vermessung Muster" } } });
    await anzeigen();
    const zeilen = [...host.querySelectorAll(".pp-rollen summary")].map((x) => x.textContent ?? "");
    expect(zeilen.find((z) => z.startsWith("Baugrundgutachter"))).toContain("Standard: Baugrundbüro Muster (Demo)");
    expect(zeilen.find((z) => z.startsWith("Vermesser"))).toContain("Vermessung Muster");
    expect(zeilen.find((z) => z.startsWith("Vermesser"))).not.toContain("Standard:");
    expect(await partei("baugrundgutachter")).toBeUndefined();
  });

  it("Erdbau „nicht bekannt“, Kellerbauer die Hausbaufirma; „Bauseits“ trägt den Kellerbauer ein; kein Sachbearbeiter, kein Gas", async () => {
    await repo.updateProject(projectId, { parties: { kellerbauer: null } });
    await anzeigen();
    const data = await repo.load(ADMIN);
    const firma = data.companies.find((c) => c.id === data.projects.find((p) => p.id === projectId)?.companyId)?.name;
    const zeile = (start: string) => [...host.querySelectorAll(".pp-rollen summary")].map((x) => x.textContent ?? "").find((z) => z.startsWith(start));
    expect(zeile("Erdbau")).toContain("nicht bekannt");
    expect(zeile("Keller")).toContain(`Hausbaufirma: ${firma}`);
    expect(zeile("Gas")).toBeUndefined();
    expect(host.textContent).not.toContain("Sachbearbeiter (ABM)");
    await act(async () => knopf(/^Bauseits$/).click());
    await act(async () => knopf(/Angaben speichern/).click());
    await warten();
    expect((await partei("kellerbauer"))?.name).toBe("Bauseits");
    expect(zeile("Keller")).toContain("Bauseits");
  });

  it("Behörden und Versorger ermitteln: vorgewählt nur leere Rollen und keine unsicheren, gespeichert erst mit „Angaben speichern“", async () => {
    await repo.updateProject(projectId, {
      bauherr: { phone: null, email: null, address: null, buildingAddress: null, siteStreet: "Am Hölzle 12", sitePostalCode: "89134", siteCity: "Blaustein" },
      parties: { bauamt: null, wasser: { name: "Wasser schon da" }, abwasser: null, strom: null },
    });
    const suche = vi.spyOn(repo, "versorgerSuchen");
    await anzeigen();
    await act(async () => knopf(/Behörden und Versorger ermitteln/).click());
    await warten();
    // nur Ortsangaben, nie die Straße
    expect(suche).toHaveBeenCalledWith(expect.objectContaining({ plz: "89134", ort: "Blaustein" }));
    expect(JSON.stringify(suche.mock.calls[0][0])).not.toContain("Hölzle");
    const box = (name: string) => host.querySelector(`input[aria-label="${name} übernehmen"]`) as HTMLInputElement;
    expect(box("Genehmigungsbehörde (Bauamt)").checked).toBe(true);
    expect(box("Abwasser").checked).toBe(true);
    expect(box("Wasserversorger").checked).toBe(false); // im Formular steht schon einer
    expect(box("Stromnetzbetreiber").checked).toBe(false); // Demo: unsicher
    await act(async () => knopf(/^Übernehmen$/).click());
    expect(await partei("bauamt")).toBeUndefined();
    await act(async () => knopf(/Angaben speichern/).click());
    await warten();
    expect((await partei("bauamt"))?.name).toBe("Stadt Blaustein, Bauordnungsamt (Demo)");
    expect((await partei("abwasser"))?.name).toBe("Stadt Blaustein, Tiefbauamt (Demo)");
    expect((await partei("wasser"))?.name).toBe("Wasser schon da");
    expect(await partei("strom")).toBeUndefined();
  });

  const haerte = async () => (await repo.load(ADMIN)).standortAngaben.find((x) => x.projectId === projectId)?.angaben.wasserhaerte;
  const ortSetzen = () => repo.updateProject(projectId, { bauherr: { phone: null, email: null, address: null, buildingAddress: null, siteStreet: "Am Hölzle 12", sitePostalCode: "89134", siteCity: "Blaustein" }, parties: { bauamt: { name: "Bauamt schon da" }, wasser: { name: "Wasser schon da" }, abwasser: { name: "Abwasser schon da" }, strom: { name: "Strom schon da" } } });

  // Das Speichern läuft nach dem Klick weiter: bis zum Ende in act warten
  const uebernehmen = () =>
    act(async () => {
      knopf(/^Übernehmen$/).click();
      await new Promise((r) => setTimeout(r, 20));
    });

  it("Wasserhärte aus der Versorgersuche: vorgewählt, beim Übernehmen sofort in den Standortangaben gespeichert, andere Werte dort bleiben", async () => {
    await ortSetzen();
    const schnee = { wert: "2", anzeige: "Zone 2", quelle: null, abgerufenAm: null, geaendert: false };
    await repo.saveStandortAngaben(projectId, { schneelast: schnee });
    await anzeigen();
    await act(async () => knopf(/Behörden und Versorger ermitteln/).click());
    await warten();
    const box = host.querySelector('input[aria-label="Wasserhärtebereich übernehmen"]') as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect((host.querySelector('select[aria-label="Härtebereich"]') as HTMLSelectElement).value).toBe("hart");
    expect(host.textContent).toContain("15,2 °dH");
    await uebernehmen();
    expect(await haerte()).toMatchObject({ wert: "hart", anzeige: "hart (15,2 °dH)", geaendert: false });
    expect((await repo.load(ADMIN)).standortAngaben.find((x) => x.projectId === projectId)?.angaben.schneelast).toEqual(schnee);
    expect(host.textContent).toContain("Wasserhärtebereich „hart (15,2 °dH)“ ist gespeichert");
    // die Rollen standen schon im Formular: nichts davon wurde überschrieben
    expect((await partei("wasser"))?.name).toBe("Wasser schon da");
  });

  it("Wasserhärte: schon gespeichert ist sie nicht vorgewählt; von Hand geändert wird das vermerkt; nichts gefunden lässt sich von Hand wählen", async () => {
    await ortSetzen();
    await repo.saveStandortAngaben(projectId, { wasserhaerte: { wert: "mittel", anzeige: "mittel", quelle: null, abgerufenAm: null, geaendert: true } });
    await anzeigen();
    await act(async () => knopf(/Behörden und Versorger ermitteln/).click());
    await warten();
    const box = () => host.querySelector('input[aria-label="Wasserhärtebereich übernehmen"]') as HTMLInputElement;
    const wahl = async (wert: string) => {
      const el = host.querySelector('select[aria-label="Härtebereich"]') as HTMLSelectElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, wert);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    expect(box().checked).toBe(false);
    expect(host.textContent).toContain("Gespeichert ist schon: mittel");
    await wahl("sehr_hart");
    expect(box().checked).toBe(true);
    await uebernehmen();
    expect(await haerte()).toMatchObject({ wert: "sehr_hart", anzeige: "sehr hart (15,2 °dH)", geaendert: true });

    // Härte nur vom Vorlieferanten (unsicher): gezeigt, aber nicht vorgewählt
    const roh = await repo.versorgerSuchen({ plz: "89134", ort: "Blaustein", ortsteil: null, bundesland: null });
    if (!roh.ok) throw new Error("Demo-Suche");
    await repo.saveStandortAngaben(projectId, {});
    const suche = vi.spyOn(repo, "versorgerSuchen").mockResolvedValue({ ...roh, vorschlaege: { ...roh.vorschlaege, wasser: { ...roh.vorschlaege.wasser!, haerte: { ...roh.vorschlaege.wasser!.haerte!, sicher: false } } } });
    await warten();
    await act(async () => knopf(/Behörden und Versorger ermitteln/).click());
    await warten();
    expect(box().checked).toBe(false);
    expect((host.querySelector('select[aria-label="Härtebereich"]') as HTMLSelectElement).value).toBe("hart");
    expect(host.querySelector(".pp-versorger")?.textContent).toContain("unsicher");
    suche.mockRestore();

    // Suche ohne Härte: Zeile bleibt, nichts ist vorgewählt, Wahl von Hand geht
    const demo = await repo.versorgerSuchen({ plz: "89134", ort: "Blaustein", ortsteil: null, bundesland: null });
    if (!demo.ok) throw new Error("Demo-Suche");
    vi.spyOn(repo, "versorgerSuchen").mockResolvedValue({ ...demo, vorschlaege: { ...demo.vorschlaege, wasser: { ...demo.vorschlaege.wasser!, haerte: null } } });
    await act(async () => knopf(/Behörden und Versorger ermitteln/).click());
    await warten();
    expect(host.textContent).toContain("nichts gefunden, bitte von Hand wählen");
    expect(box().disabled).toBe(true);
    await wahl("weich");
    await uebernehmen();
    expect(await haerte()).toEqual({ wert: "weich", anzeige: "weich", quelle: null, abgerufenAm: null, geaendert: true });
  });
});

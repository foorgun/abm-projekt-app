// @vitest-environment jsdom
// Aktivitätsprotokoll: nur für Admins, Filter aus der URL, "Weitere anzeigen".
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoRepo } from "../lib/demoRepo";
import type { Repo } from "../lib/repo";
import { SessionProvider, useSession, type AppRole } from "../lib/session";
import { DataProvider } from "../lib/store";
import { Aktivitaetsprotokoll } from "./Aktivitaetsprotokoll";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom kennt matchMedia nicht; breite Ansicht (Tabelle)
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;

let host: HTMLDivElement;
let root: Root;
let repo: Repo;

async function flush() {
  for (let i = 0; i < 6; i++) await act(() => new Promise((r) => setTimeout(r, 0)));
}

/** Rolle der Demo umstellen, bevor die Seite erscheint (sonst lädt sie einmal als Admin). */
function AsRole({ role, children }: { role: AppRole; children: React.ReactNode }) {
  const { user, setRole } = useSession();
  useEffect(() => {
    if (user.role !== role) setRole(role);
  }, [role, user.role, setRole]);
  return user.role === role ? <>{children}</> : null;
}

async function render(start = "/protokoll", role: AppRole = "admin") {
  await act(async () => {
    root.render(
      <SessionProvider auth={null}>
        <AsRole role={role}>
          <DataProvider repo={repo}>
            <MemoryRouter initialEntries={[start]}>
              <Routes>
                <Route path="/protokoll" element={<Aktivitaetsprotokoll />} />
              </Routes>
            </MemoryRouter>
          </DataProvider>
        </AsRole>
      </SessionProvider>,
    );
  });
  await flush();
}

const rows = () => [...host.querySelectorAll("tbody tr")];
const text = () => host.textContent ?? "";

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  repo = createDemoRepo("2026-10-24", { delayMs: 0 });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("Aktivitätsprotokoll", () => {
  it("Admin: Einträge über alle Projekte, seitenweise", async () => {
    await render();
    expect(rows()).toHaveLength(50);
    const more = [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Weitere anzeigen"))!;
    expect(more).toBeTruthy();
    await act(async () => more.click());
    await flush();
    expect(rows().length).toBeGreaterThan(50);
  });

  it("Filter aus der URL gehen an das Repo", async () => {
    const spy = vi.spyOn(repo, "activityLog");
    await render("/protokoll?person=Agent&art=agent&zeitraum=30");
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ actor: "Agent", kind: "agent", period: "30", limit: 50 }));
    expect(rows().length).toBeGreaterThan(0);
    for (const r of rows()) expect(r.textContent).toContain("Agent");
    expect(text()).toContain("Filter zurücksetzen");
  });

  for (const role of ["mitarbeiter", "freiberufler"] as const) {
    it(`${role}: kein Protokoll, kein Abruf`, async () => {
      const spy = vi.spyOn(repo, "activityLog");
      await render("/protokoll", role);
      expect(text()).toContain("nur für Admins");
      expect(rows()).toHaveLength(0);
      expect(spy).not.toHaveBeenCalled();
    });
  }
});

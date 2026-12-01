// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthApi, AuthUser } from "../lib/auth";
import { SessionProvider, useSession } from "../lib/session";
import { SetPassword } from "./Login";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Startpasswort vom Admin gilt noch; ein erfolgreicher Wechsel löscht das Kennzeichen (wie Supabase es täte)
let mustChange = true;
const user = (): AuthUser => ({ id: "1", email: "c.m@example.com", profile: { name: "Carina M", role: "mitarbeiter" }, mustChangePassword: mustChange });
const changePassword = vi.fn<AuthApi["changePassword"]>();
const auth: AuthApi = { current: async () => user(), signIn: async () => user(), signOut: async () => undefined, changePassword, onChange: () => () => undefined };

/** Wie SessionGate in App.tsx: erst die Pflichtseite, danach die App. */
function Gate() {
  const { status } = useSession();
  if (status === "laden") return null;
  return status === "passwort-setzen" ? <SetPassword /> : <p>App offen</p>;
}

let root: Root;
let host: HTMLElement;

function type(id: string, value: string) {
  const input = document.getElementById(id) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
const fill = (current: string, next: string, repeat = next) =>
  act(() => {
    type("setpw-current", current);
    type("setpw-next", next);
    type("setpw-repeat", repeat);
  });
const submit = () => act(async () => void document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const alertText = () => document.querySelector("[role=alert]")?.textContent;

beforeEach(async () => {
  vi.resetAllMocks();
  mustChange = true;
  changePassword.mockImplementation(async () => {
    mustChange = false;
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root.render(
      <SessionProvider auth={auth}>
        <Gate />
      </SessionProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("SetPassword", () => {
  it("steht vor der App, solange das Startpasswort gilt, und öffnet sie nach dem Wechsel", async () => {
    expect(host.textContent).toContain("Eigenes Passwort festlegen");
    expect(host.textContent).not.toContain("App offen");
    fill("start-start-start", "neu-neu-neu-neu");
    await submit();
    expect(changePassword).toHaveBeenCalledWith("start-start-start", "neu-neu-neu-neu");
    expect(host.textContent).toContain("App offen");
  });

  it("schickt ein zu kurzes Passwort gar nicht ab", async () => {
    fill("start-start-start", "kurz");
    await submit();
    expect(alertText()).toContain("mindestens 12");
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("bleibt bei falschem Startpasswort stehen und leert das Feld", async () => {
    changePassword.mockRejectedValue(new Error("Das aktuelle Passwort stimmt nicht."));
    fill("falsch", "neu-neu-neu-neu");
    await submit();
    expect(alertText()).toContain("aktuelle Passwort stimmt nicht");
    expect((document.getElementById("setpw-current") as HTMLInputElement).value).toBe("");
    expect(host.textContent).not.toContain("App offen");
  });
});

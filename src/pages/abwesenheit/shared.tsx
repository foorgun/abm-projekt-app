// Gemeinsame Bausteine der Seite "Urlaub & Krankheit".
import { Select, type Tone } from "../../components/ui";
import { zahl } from "../../lib/abwesenheit/urlaub";
import { formatDate } from "../../lib/format";
import type { Abwesenheit as Eintrag, AbwesenheitStatus } from "../../lib/types";

export const STATUS_TONE: Record<AbwesenheitStatus, Tone> = { offen: "warn", genehmigt: "ok", abgelehnt: "danger", zurueckgezogen: "neutral", storniert: "neutral" };

export const zeitraum = (a: Pick<Eintrag, "von" | "bis">) => (a.bis ? (a.bis === a.von ? formatDate(a.von) : `${formatDate(a.von)} bis ${formatDate(a.bis)}`) : `seit ${formatDate(a.von)}`);

/** "1 Tag", "2,5 Tage", "½ Tag" */
export function tageText(n: number | null | undefined): string {
  if (n == null) return "";
  if (n === 0.5) return "½ Tag";
  return `${zahl(n)} ${n === 1 ? "Tag" : "Tage"}`;
}

/** Zeitraum mit Tagen und, beim Überstundenabbau, Stunden: "02.02.2026 bis 06.02.2026 · 5 Tage · 8 Std." */
export function eintragInfo(a: Eintrag): string {
  return [zeitraum(a), a.art !== "krank" && a.werktage != null ? tageText(a.werktage) : null, a.halberTag && a.werktage !== 0.5 ? "halber Tag" : null, a.stunden ? `${zahl(a.stunden)} Std.` : null]
    .filter(Boolean)
    .join(" · ");
}

export function Jahreswahl({ jahr, onChange, heute }: { jahr: number; onChange: (j: number) => void; heute: string }) {
  const aktuell = Number(heute.slice(0, 4));
  return <Select aria-label="Jahr" value={String(jahr)} onChange={(e) => onChange(Number(e.target.value))} options={[aktuell - 1, aktuell, aktuell + 1].map((j) => ({ value: String(j), label: String(j) }))} />;
}

/** Zahl aus einem Eingabefeld ("2,5" oder "2.5"); NaN bei leerer Eingabe. */
export const zahlAus = (s: string): number => (s.trim() === "" ? NaN : Number(s.replace(",", ".")));

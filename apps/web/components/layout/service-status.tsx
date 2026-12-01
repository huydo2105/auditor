"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";

export const STATUSES = { LOADING: "Loading..", GOOD: "Good", DELAYED: "Delayed" } as const;
type Status = (typeof STATUSES)[keyof typeof STATUSES];
type Tone = "green" | "yellow" | "red";

async function probe(path: string): Promise<Status> {
  try {
    const response = await fetch(path, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(12_000) });
    return response.ok ? STATUSES.GOOD : STATUSES.DELAYED;
  } catch { return STATUSES.DELAYED; }
}

/** Overall banner: Stable only when every probe is Good; red only when every probe is Delayed. */
export function summarize(statuses: Status[]): { text: string; tone: Tone } {
  if (statuses.every(s => s === STATUSES.GOOD)) return { text: "Stable", tone: "green" };
  if (statuses.every(s => s === STATUSES.DELAYED)) return { text: "Everything delayed", tone: "red" };
  if (statuses.some(s => s === STATUSES.LOADING) && !statuses.some(s => s === STATUSES.DELAYED)) return { text: "Checking..", tone: "yellow" };
  return { text: "Systems delayed", tone: "yellow" };
}

export function ServiceStatus() {
  const [open, setOpen] = useState(false);
  const [backend, setBackend] = useState<Status>(STATUSES.LOADING);
  const [network, setNetwork] = useState<Status>(STATUSES.LOADING);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    async function check() {
      const [api, chain] = await Promise.all([probe("/v1/auth/me"), probe("/v1/network-status")]);
      if (active) { setBackend(api); setNetwork(chain); }
    }
    void check();
    const interval = window.setInterval(() => { if (!document.hidden) void check(); }, 30_000);
    const onVisible = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { active = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onPointer = (event: PointerEvent) => { if (wrap.current && !wrap.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer); };
  }, [open]);

  const { text, tone } = summarize([backend, network]);
  const Icon = tone === "green" ? CheckCircle2 : AlertTriangle;
  const rows: Array<[string, Status]> = [["Backend API", backend], ["Concordium Testnet", network]];

  return <div ref={wrap} className="service-status-wrap">
    <button type="button" className={`service-status-chip focus-ring is-${tone}`} aria-expanded={open}
      aria-controls="service-status-details" aria-label={`Service status: ${text}`}
      onClick={() => setOpen(value => !value)}>
      <Icon size={15} aria-hidden="true" /><span>{text}</span><ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <div id="service-status-details" className="service-status-popover" role="group" aria-label="Service status details">
      <strong><Activity size={13} aria-hidden="true" /> Service status</strong>
      {rows.map(([name, state]) => <div key={name}><span>{name}</span>
        <span className={`is-${state === STATUSES.GOOD ? "green" : state === STATUSES.DELAYED ? "red" : "yellow"}`}>{state}</span></div>)}
      <small>Checked automatically every 30 seconds. Network status uses the latest finalized block.</small>
    </div>}
  </div>;
}

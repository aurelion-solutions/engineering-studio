/**
 * Renderer for the Workers overview panel.
 * Pure module — no `vscode` import. Tested via `node --test`.
 *
 * Layout: one entity header with aggregate counts + one collapsible
 * section per worker process (keyed by hostname/pid). Each process
 * section shows readonly tags as chips next to the title and renders
 * its N slots as table rows (slot index | status | current run |
 * started | last heartbeat).
 */

import type { WorkerSummaryFromApi } from "../../api/types";
import { formatTsPretty } from "./pipelineRunsListRenderer";
import type { EntityHeader, PanelCell, PanelRow, Section } from "../types";

/** Stable sort key for processes: hostname asc, then pid asc. */
function processKey(host: string, pid: number): string {
  return `${host}#${String(pid).padStart(10, "0")}`;
}

export type WorkersByProcess = ReadonlyMap<string, {
  hostname: string;
  pid: number;
  tags: string[];
  slots: WorkerSummaryFromApi[];
}>;

/** Group a flat list of slot summaries by (hostname, pid). Slots
 *  within each process are sorted by slot_index ascending. */
export function groupWorkersByProcess(
  workers: readonly WorkerSummaryFromApi[],
): WorkersByProcess {
  const out = new Map<string, {
    hostname: string;
    pid: number;
    tags: string[];
    slots: WorkerSummaryFromApi[];
  }>();
  for (const w of workers) {
    const k = processKey(w.hostname, w.pid);
    let entry = out.get(k);
    if (!entry) {
      entry = { hostname: w.hostname, pid: w.pid, tags: w.tags, slots: [] };
      out.set(k, entry);
    }
    entry.slots.push(w);
  }
  for (const entry of out.values()) {
    entry.slots.sort((a, b) => a.slot_index - b.slot_index);
  }
  return out;
}

export function buildWorkersOverviewHeader(
  workers: readonly WorkerSummaryFromApi[],
): EntityHeader {
  const totalSlots = workers.length;
  const busy = workers.reduce((n, w) => n + (w.active_runs > 0 ? 1 : 0), 0);
  const processes = new Set(workers.map((w) => processKey(w.hostname, w.pid))).size;
  return {
    title: "Workers",
    fields: [
      { label: "Processes",   value: String(processes), copy: false },
      { label: "Total slots", value: String(totalSlots), copy: false },
      { label: "Busy slots",  value: String(busy), copy: false },
      { label: "Idle slots",  value: String(totalSlots - busy), copy: false },
    ],
  };
}

const PROCESS_COLUMNS: readonly string[] = [
  "Slot",
  "Status",
  "Current run",
  "Started",
  "Last heartbeat",
];

export function processSectionColumns(): string[] {
  return [...PROCESS_COLUMNS];
}

function slotRow(slot: WorkerSummaryFromApi): PanelRow {
  const busy = slot.active_runs > 0;
  const statusCell: PanelCell = busy
    ? { kind: "status" as const, value: "running" }
    : { kind: "status" as const, value: "idle" };
  const runCell: PanelCell = busy && slot.current_pipeline_name
    ? { kind: "text" as const, value: slot.current_pipeline_name }
    : { kind: "text" as const, value: "" };
  return {
    id: slot.worker_id,
    cells: [
      { kind: "text" as const, value: String(slot.slot_index) },
      statusCell,
      runCell,
      { kind: "ts" as const,   value: formatTsPretty(slot.started_at) },
      { kind: "ts" as const,   value: formatTsPretty(slot.last_heartbeat_at) },
    ],
    meta: busy && slot.current_run_id
      ? { clickable: "1", routingKey: "workerSlotRun" }
      : undefined,
  };
}

export function buildProcessSection(
  hostname: string,
  pid: number,
  tags: string[],
  slots: readonly WorkerSummaryFromApi[],
): Section {
  const shortHost = hostname.endsWith(".local")
    ? hostname.slice(0, -".local".length)
    : hostname;
  const busy = slots.reduce((n, s) => n + (s.active_runs > 0 ? 1 : 0), 0);
  return {
    title: `PID ${pid} · ${shortHost} · ${busy}/${slots.length} busy`,
    columns: processSectionColumns(),
    rows: slots.map(slotRow),
    meta: {
      collapsible: "1",
      // Default-expanded so the operator sees slot status at a glance.
      chipsJson: JSON.stringify(tags),
    },
  };
}

export function buildProcessSections(workers: readonly WorkerSummaryFromApi[]): Section[] {
  const grouped = groupWorkersByProcess(workers);
  return Array.from(grouped.values())
    .sort((a, b) => processKey(a.hostname, a.pid).localeCompare(processKey(b.hostname, b.pid)))
    .map((p) => buildProcessSection(p.hostname, p.pid, p.tags, p.slots));
}

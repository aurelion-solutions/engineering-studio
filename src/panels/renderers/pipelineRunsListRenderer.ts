/**
 * Renderer for pipeline runs list panels.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 *
 * Per-status renderers live below as independent `const`s so each panel
 * (Running / Pending / Awaiting Event / ...) can grow its own columns
 * without disturbing the others. They all start from the same default
 * skeleton — edit the one for the status you want to customise.
 */

import type { PipelineRunStatus, PipelineRunSummaryFromApi } from "../../api/types";
import type { PanelOpenArgs, PanelRow, PanelRowAction } from "../types";

// ─── Shared building blocks ──────────────────────────────────────────────────

/**
 * Formats a duration between two ISO 8601 timestamps.
 *
 * - Both null → ""  (pending, not started)
 * - started non-null, finished null → "…"  (deterministic placeholder for running rows)
 * - Both non-null → "Xs" or "Xm Ys"
 * - Negative or NaN → ""
 */
export function formatDuration(
  started: string | null,
  finished: string | null,
): string {
  if (started === null) {
    return "";
  }
  if (finished === null) {
    return "…";
  }
  const ms = Date.parse(finished) - Date.parse(started);
  if (Number.isNaN(ms) || ms < 0) {
    return "";
  }
  const s = Math.floor(ms / 1000);
  if (s < 60) {
    return `${s}s`;
  }
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * Format an ISO-8601 timestamp as `YYYY-MM-DD HH:MM:SS`.
 *
 * The `(UTC)` qualifier sits in the column label, not the cell, so the
 * value stays compact in a dense list. Milliseconds are dropped — the
 * runs list is for triage, not forensic timing (use the run detail
 * panel for that).
 *
 * Returns `""` for null/undefined/empty input so the cell renders blank
 * instead of literal "Invalid Date".
 */
export function formatTsPretty(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") {
    return "";
  }
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return m !== null ? `${m[1]} ${m[2]}` : iso;
}

const CANCEL_STATUSES = new Set<PipelineRunStatus>(["pending", "running", "awaiting_event"]);
const RETRY_STATUSES = new Set<PipelineRunStatus>(["completed", "failed", "failed_timeout", "cancelled"]);

export function actionsForRunStatus(status: PipelineRunStatus): PanelRowAction[] {
  if (CANCEL_STATUSES.has(status)) {
    return [{ verb: "cancel", label: "Cancel" }];
  }
  if (RETRY_STATUSES.has(status)) {
    return [{ verb: "retry", label: "Retry" }];
  }
  return [];
}

// ─── Shared building blocks for column sets ──────────────────────────────────
//
// Three flavours of columns; per-status renderers below pick one and
// can tweak further.
//
//   - PENDING_COLUMNS: no Started (the run hasn't started yet), no Finished.
//   - ACTIVE_COLUMNS:  Started present, Finished still absent
//                      (running / awaiting_event).
//   - TERMINAL_COLUMNS: Started + Finished both present
//                      (cancelled / cancelling / completed / failed*).
//
// All three share the same prefix so the eye snaps across panels.

const PENDING_COLUMNS: readonly string[] = [
  "Pipeline",
  "Status",
  "Current Step",
  "Duration",
  "Published (UTC)",
];

const ACTIVE_COLUMNS: readonly string[] = [
  "Pipeline",
  "Status",
  "Current Step",
  "Duration",
  "Published (UTC)",
  "Started (UTC)",
];

const TERMINAL_COLUMNS: readonly string[] = [
  "Pipeline",
  "Status",
  "Current Step",
  "Duration",
  "Published (UTC)",
  "Started (UTC)",
  "Finished (UTC)",
];

// Completed: the run finished cleanly, so "Current Step" carries no
// information any more — drop the column.
const COMPLETED_COLUMNS: readonly string[] = [
  "Pipeline",
  "Status",
  "Duration",
  "Published (UTC)",
  "Started (UTC)",
  "Finished (UTC)",
];

// Failed / Failed (Timeout): the step that was current when the run
// died is the actionable detail. Same value as `current_step`, just
// labelled to read as the failure point.
const FAILED_COLUMNS: readonly string[] = [
  "Pipeline",
  "Status",
  "Failed on",
  "Duration",
  "Published (UTC)",
  "Started (UTC)",
  "Finished (UTC)",
];

// Cancelled: same shape as failed, but worded for the cancel path.
const CANCELLED_COLUMNS: readonly string[] = [
  "Pipeline",
  "Status",
  "Cancelled on",
  "Duration",
  "Published (UTC)",
  "Started (UTC)",
  "Finished (UTC)",
];

function pendingRow(r: PipelineRunSummaryFromApi): PanelRow {
  return {
    id: r.id,
    cells: [
      { kind: "text" as const,   value: r.pipeline_name },
      { kind: "status" as const, value: r.status },
      { kind: "text" as const,   value: r.current_step ?? "" },
      { kind: "text" as const,   value: formatDuration(r.started_at, r.finished_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.created_at) },
    ],
    meta: { clickable: "1" },
    actions: actionsForRunStatus(r.status),
  };
}

function activeRow(r: PipelineRunSummaryFromApi): PanelRow {
  return {
    id: r.id,
    cells: [
      { kind: "text" as const,   value: r.pipeline_name },
      { kind: "status" as const, value: r.status },
      { kind: "text" as const,   value: r.current_step ?? "" },
      { kind: "text" as const,   value: formatDuration(r.started_at, r.finished_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.created_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.started_at) },
    ],
    meta: { clickable: "1" },
    actions: actionsForRunStatus(r.status),
  };
}

function terminalRow(r: PipelineRunSummaryFromApi): PanelRow {
  return {
    id: r.id,
    cells: [
      { kind: "text" as const,   value: r.pipeline_name },
      { kind: "status" as const, value: r.status },
      { kind: "text" as const,   value: r.current_step ?? "" },
      { kind: "text" as const,   value: formatDuration(r.started_at, r.finished_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.created_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.started_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.finished_at) },
    ],
    meta: { clickable: "1" },
    actions: actionsForRunStatus(r.status),
  };
}

// Completed has no current-step cell — the row is one column shorter.
function completedRow(r: PipelineRunSummaryFromApi): PanelRow {
  return {
    id: r.id,
    cells: [
      { kind: "text" as const,   value: r.pipeline_name },
      { kind: "status" as const, value: r.status },
      { kind: "text" as const,   value: formatDuration(r.started_at, r.finished_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.created_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.started_at) },
      { kind: "ts" as const,     value: formatTsPretty(r.finished_at) },
    ],
    meta: { clickable: "1" },
    actions: actionsForRunStatus(r.status),
  };
}

// ─── Per-status renderers ────────────────────────────────────────────────────
// Each panel in the sidebar is a separate webview backed by one of these
// renderers. Customise a single status by editing only its block — the
// others stay untouched. Columns + rows are paired on purpose so the
// header always matches what cells produce.

export type RunListRenderer = {
  readonly columns: () => string[];
  readonly rows: (runs: PipelineRunSummaryFromApi[]) => PanelRow[];
};

// In-flight: row hasn't started yet, so no Started/Finished column.
export const pendingRunsRenderer: RunListRenderer = {
  columns: () => [...PENDING_COLUMNS],
  rows: (runs) => runs.map(pendingRow),
};

// Active: Started is known, Finished still pending.
export const runningRunsRenderer: RunListRenderer = {
  columns: () => [...ACTIVE_COLUMNS],
  rows: (runs) => runs.map(activeRow),
};

export const awaitingEventRunsRenderer: RunListRenderer = {
  columns: () => [...ACTIVE_COLUMNS],
  rows: (runs) => runs.map(activeRow),
};

// Terminal-or-transitioning: include Finished.
export const cancellingRunsRenderer: RunListRenderer = {
  columns: () => [...TERMINAL_COLUMNS],
  rows: (runs) => runs.map(terminalRow),
};

export const completedRunsRenderer: RunListRenderer = {
  columns: () => [...COMPLETED_COLUMNS],
  rows: (runs) => runs.map(completedRow),
};

export const failedRunsRenderer: RunListRenderer = {
  columns: () => [...FAILED_COLUMNS],
  rows: (runs) => runs.map(terminalRow),
};

export const failedTimeoutRunsRenderer: RunListRenderer = {
  columns: () => [...FAILED_COLUMNS],
  rows: (runs) => runs.map(terminalRow),
};

export const cancelledRunsRenderer: RunListRenderer = {
  columns: () => [...CANCELLED_COLUMNS],
  rows: (runs) => runs.map(terminalRow),
};

// Fallback for an unknown status — mirror the terminal layout so the
// operator still sees something coherent. Logged but never silently
// rendered as the default skeleton.
const FALLBACK_RENDERER: RunListRenderer = {
  columns: () => [...TERMINAL_COLUMNS],
  rows: (runs) => runs.map(terminalRow),
};

/**
 * Pick the renderer for a given run status. Unknown status falls back
 * to the default skeleton — extension stays usable if a new backplane
 * status arrives before the UI is updated.
 */
export function pickRunListRenderer(status: PipelineRunStatus): RunListRenderer {
  switch (status) {
    case "running":         return runningRunsRenderer;
    case "pending":         return pendingRunsRenderer;
    case "awaiting_event":  return awaitingEventRunsRenderer;
    case "cancelling":      return cancellingRunsRenderer;
    case "completed":       return completedRunsRenderer;
    case "failed":          return failedRunsRenderer;
    case "failed_timeout":  return failedTimeoutRunsRenderer;
    case "cancelled":       return cancelledRunsRenderer;
    default:                return FALLBACK_RENDERER;
  }
}

// ─── Legacy exports (kept for tests + the registry-based RendererRegistry) ──
//
// Default to the TERMINAL column set: callers that hit the legacy path
// (RendererRegistry, older tests) still get a fully-populated row,
// matching the new "Finished is present unless we're sure it won't be"
// stance. Use `pickRunListRenderer(status)` for status-aware rendering.

export function pipelineRunsColumns(): string[] {
  return [...TERMINAL_COLUMNS];
}

export function buildPipelineRunsRows(runs: PipelineRunSummaryFromApi[]): PanelRow[] {
  return runs.map(terminalRow);
}

export const pipelineRunsListRenderer = {
  kind: "pipelineRuns" as const,
  title: (ctx: PanelOpenArgs): string =>
    `Pipeline runs · ${ctx.kind === "pipelineRuns" ? ctx.label : ""}`,
  columns: () => pipelineRunsColumns(),
  buildRows: buildPipelineRunsRows,
  refreshSeconds: 5 as number | null,
};

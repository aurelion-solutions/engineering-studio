/**
 * Renderer for the lists of workflow runs.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 */

import type { WorkflowRunFromApi, WorkflowRunStatus } from "../../api/types"
import type { PanelRow, PanelRowAction } from "../types"

/** Statuses a run does not leave. */
export const TERMINAL_RUN_STATUSES: ReadonlySet<WorkflowRunStatus> = new Set([
  "completed",
  "failed",
  "cancelled",
])

/**
 * The time between two ISO 8601 timestamps as `Xs` or `Xm Ys`; `…` while
 * there is no end, and nothing when it cannot be told.
 */
export function formatDuration(started: string, finished: string | null): string {
  if (finished === null) {
    return "…"
  }
  const ms = Date.parse(finished) - Date.parse(started)
  if (Number.isNaN(ms) || ms < 0) {
    return ""
  }
  const s = Math.floor(ms / 1000)
  if (s < 60) {
    return `${s}s`
  }
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

/**
 * An ISO 8601 timestamp as `YYYY-MM-DD HH:MM:SS`; the `(UTC)` is in the
 * column's label. Empty for no timestamp.
 */
export function formatTsPretty(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") {
    return ""
  }
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso)
  return m !== null ? `${m[1]} ${m[2]}` : iso
}

export function actionsForRunStatus(status: WorkflowRunStatus): PanelRowAction[] {
  return TERMINAL_RUN_STATUSES.has(status)
    ? [{ verb: "again", label: "Run again" }]
    : [{ verb: "cancel", label: "Cancel" }]
}

/** The list of one status: the columns a run in it has something to say in. */
export function workflowRunsColumns(status: WorkflowRunStatus): string[] {
  const columns = ["Workflow", "Status", "Trigger", "Created (UTC)"]
  if (TERMINAL_RUN_STATUSES.has(status)) {
    columns.push("Duration", "Finished (UTC)")
  }
  if (status === "failed" || status === "cancelled") {
    columns.push("Why")
  }
  return columns
}

export function buildWorkflowRunsRows(
  runs: WorkflowRunFromApi[],
  status: WorkflowRunStatus,
): PanelRow[] {
  const cells: Record<string, (r: WorkflowRunFromApi) => PanelRow["cells"][number]> = {
    Workflow: (r) => ({ kind: "text", value: r.workflow }),
    Status: (r) => ({ kind: "status", value: r.status }),
    Trigger: (r) => ({ kind: "text", value: r.trigger }),
    "Created (UTC)": (r) => ({ kind: "ts", value: formatTsPretty(r.created_at) }),
    Duration: (r) => ({ kind: "text", value: formatDuration(r.created_at, r.finished_at) }),
    "Finished (UTC)": (r) => ({ kind: "ts", value: formatTsPretty(r.finished_at) }),
    Why: (r) => ({ kind: "text", value: r.error }),
  }
  const columns = workflowRunsColumns(status)
  return runs.map((r) => ({
    id: r.id,
    cells: columns.map((column) => cells[column](r)),
    meta: { clickable: "1" },
    actions: actionsForRunStatus(r.status),
  }))
}

/**
 * Renderer for the list of workflows.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 */

import type { WorkflowFromApi } from "../../api/types"
import type { PanelRow } from "../types"

export function workflowDefinitionsColumns(): string[] {
  return ["Name", "Version", "Cartridge", "Triggers", "Steps", "Last run", "Problem"]
}

/** What starts it by itself: the event or the schedule; several are told by their types. */
function triggerSummary({ triggers }: WorkflowFromApi): string {
  if (triggers.length === 1) {
    const [t] = triggers
    return t.routing_key ?? t.cron ?? t.every ?? t.type
  }
  return triggers.map((t) => t.type).join(", ")
}

export function buildWorkflowDefinitionsRows(workflows: WorkflowFromApi[]): PanelRow[] {
  return workflows.map((w) => ({
    id: w.name,
    cells: [
      { kind: "text", value: w.name },
      // A file that does not read has no version.
      { kind: w.version > 0 ? "badge" : "text", value: w.version > 0 ? String(w.version) : "" },
      { kind: "text", value: w.cartridge },
      { kind: "text", value: triggerSummary(w) },
      { kind: "text", value: String(w.steps) },
      w.last_run === null
        ? { kind: "text", value: "" }
        : { kind: "status", value: w.last_run.status },
      { kind: "text", value: w.problem },
    ],
    meta: { clickable: "1" },
  }))
}

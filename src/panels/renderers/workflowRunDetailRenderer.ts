/**
 * Renderer for the panel of one run of a workflow.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 */

import type {
  WorkflowRunDetailFromApi,
  WorkflowRunStatus,
  WorkflowStepFromApi,
} from "../../api/types"
import type { EntityHeader, Section } from "../types"
import { formatTsPretty } from "./workflowRunsListRenderer"

function formatTs(iso: string | null): string {
  return iso === null ? "—" : `UTC ${formatTsPretty(iso)}`
}

/** What the end of the run is called. */
function finishedLabel(status: WorkflowRunStatus): string {
  switch (status) {
    case "cancelled":
      return "Cancelled"
    case "failed":
      return "Failed"
    default:
      return "Finished"
  }
}

export function buildWorkflowRunEntityHeader(run: WorkflowRunDetailFromApi): EntityHeader {
  const fields: EntityHeader["fields"] = [
    { label: "Status", value: run.status, display: "badge", tone: run.status },
    { label: "Trigger", value: run.trigger, display: "badge", tone: run.trigger },
    {
      label: "Workflow",
      value: run.workflow,
      subline: { value: `v${run.version}` },
      copy: false,
    },
    { label: "Run ID", value: run.id },
  ]
  if (run.started_by !== "") {
    fields.push({ label: "Started by", value: run.started_by, copy: false })
  }
  fields.push(
    { label: "Created", value: formatTs(run.created_at), copy: run.created_at },
    {
      label: finishedLabel(run.status),
      value: formatTs(run.finished_at),
      copy: run.finished_at ?? false,
    },
  )
  if (run.error !== "") {
    fields.push({ label: "Error", value: run.error })
  }
  return { title: `${run.workflow} · ${run.id.slice(0, 8)}`, fields }
}

/** What the run was given, above the graph; undefined when it was given nothing. */
export function buildWorkflowRunArgsSection(run: WorkflowRunDetailFromApi): Section | undefined {
  if (run.args === null || Object.keys(run.args).length === 0) {
    return undefined
  }
  return {
    title: "Run args",
    // No columns: the title is the section's only heading.
    columns: [],
    rows: [{ id: "args", cells: [{ kind: "json", value: JSON.stringify(run.args, null, 2) }] }],
    meta: { placement: "aboveDag" },
  }
}

function stepDoes(step: WorkflowStepFromApi): string {
  return step.action === "" ? `waits for ${step.event}` : step.action
}

/**
 * The steps the run came to, in the order of the file. One that waits can
 * be approved or refused: its row's id is the step's.
 */
export function buildWorkflowRunStepsSection(run: WorkflowRunDetailFromApi): Section {
  return {
    title: "Steps",
    columns: [
      "Step",
      "Does",
      "Status",
      "Attempt",
      "Taken by",
      "Started (UTC)",
      "Finished (UTC)",
      "Error",
    ],
    rows: [...run.steps]
      .sort((a, b) => a.place - b.place)
      .map((s) => ({
        id: s.id,
        cells: [
          { kind: "text", value: s.name },
          { kind: "text", value: stepDoes(s) },
          { kind: "status", value: s.status },
          { kind: "text", value: s.attempt > 0 ? String(s.attempt) : "" },
          { kind: "text", value: s.taken_by },
          { kind: "ts", value: formatTsPretty(s.started_at) },
          { kind: "ts", value: formatTsPretty(s.finished_at) },
          { kind: "text", value: s.error },
        ],
        actions:
          s.status === "waiting"
            ? [
                { verb: "approve", label: "Approve" },
                { verb: "refuse", label: "Refuse" },
              ]
            : undefined,
      })),
  }
}

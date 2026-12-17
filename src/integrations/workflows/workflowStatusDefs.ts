/**
 * The statuses of a run the Workflows tree lists, in the order a run goes
 * through them. No `vscode` import — unit-testable via `node --test`.
 */

import type { WorkflowRunStatus } from "../../api/types"

export type WorkflowStatusDef = {
  key: WorkflowRunStatus
  label: string
  iconId: string
}

export function buildWorkflowStatusDefs(): WorkflowStatusDef[] {
  return [
    { key: "running", label: "Running", iconId: "sync" },
    { key: "waiting", label: "Waiting", iconId: "bell" },
    { key: "failed", label: "Failed", iconId: "error" },
    { key: "cancelled", label: "Cancelled", iconId: "circle-slash" },
    { key: "completed", label: "Completed", iconId: "check" },
  ]
}

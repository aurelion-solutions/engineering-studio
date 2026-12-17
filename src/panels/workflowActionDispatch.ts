/**
 * What a person does to a run, or to a step that waits, from a panel's
 * button: asks, does it, tells the outcome.
 * No `vscode` import — fully injectable, testable via `node --test`.
 */

import { describeFailure } from "../api/errors"
import type { WorkflowRunFromApi } from "../api/types"
import type { PanelRowAction } from "./types"

/** `id` is the run's for `cancel` and `again`, the step's for `approve` and `refuse`. */
export type WorkflowActionMsg = {
  verb: PanelRowAction["verb"]
  id: string
}

export type WorkflowActionDeps = {
  cancel: (runId: string) => Promise<WorkflowRunFromApi>
  again: (runId: string) => Promise<WorkflowRunFromApi>
  decide: (stepId: string, approved: boolean) => Promise<void>
  confirm: (message: string) => Promise<boolean>
  showInfo: (message: string) => void
  showError: (message: string) => void
  logError: (message: string) => void
  refresh: () => void
}

const QUESTIONS: Record<WorkflowActionMsg["verb"], (id: string) => string> = {
  cancel: (id) => `Cancel workflow run ${id}?`,
  again: (id) => `Run ${id} again? A new run is started with the same args.`,
  approve: () => "Approve this step? The run goes on.",
  refuse: () => "Refuse this step? The run fails.",
}

export function isWorkflowActionVerb(v: unknown): v is WorkflowActionMsg["verb"] {
  return typeof v === "string" && Object.hasOwn(QUESTIONS, v)
}

async function act(deps: WorkflowActionDeps, { verb, id }: WorkflowActionMsg): Promise<string> {
  switch (verb) {
    case "cancel":
      await deps.cancel(id)
      return `Run ${id.slice(0, 8)} cancelled.`
    case "again":
      return `New run ${(await deps.again(id)).id.slice(0, 8)} started.`
    case "approve":
      await deps.decide(id, true)
      return "Step approved."
    case "refuse":
      await deps.decide(id, false)
      return "Step refused."
  }
}

export async function dispatchWorkflowAction(
  deps: WorkflowActionDeps,
  msg: WorkflowActionMsg,
): Promise<void> {
  if (!(await deps.confirm(QUESTIONS[msg.verb](msg.id.slice(0, 8))))) {
    return
  }
  try {
    deps.showInfo(await act(deps, msg))
  } catch (err) {
    deps.logError(String(err))
    deps.showError(describeFailure(err))
  }
  // After a failure too: the run may have moved on without the panel.
  deps.refresh()
}

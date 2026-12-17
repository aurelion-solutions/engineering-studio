/**
 * The graph of a workflow: its steps, and the ways between them. Drawn for
 * a definition alone, or with how a run went over it.
 * Pure module — no `vscode` import, no wall-clock calls.
 */

import type {
  WorkflowDefinitionFromApi,
  WorkflowDefinitionStepFromApi,
  WorkflowRunDetailFromApi,
  WorkflowStepFromApi,
  WorkflowStepStatus,
  WorkflowWayFromApi,
} from "../../api/types"

export type DagNode = {
  data: {
    id: string
    name: string
    label: string
    kind: WorkflowDefinitionStepFromApi["type"]
    status?: WorkflowStepStatus
    /**
     * Of a run's graph only: whether the run came to this step. A string,
     * since cytoscape's selectors match data primitives.
     */
    did_run?: "true" | "false"
  }
}

export type DagEdge = {
  data: {
    id: string
    source: string
    target: string
    on: WorkflowWayFromApi["on"]
    /** The condition the way is taken on; empty for one always taken. */
    label: string
  }
}

/** What the popup of a clicked node shows. */
export type DagStepInfo = {
  /** Planned ones, templates and all, when the run did not come to the step. */
  args: Record<string, unknown> | null
  run?: Pick<
    WorkflowStepFromApi,
    "status" | "attempt" | "taken_by" | "error" | "result" | "started_at" | "finished_at"
  >
}

export type DagDescriptor = {
  elements: Array<DagNode | DagEdge>
  steps: Record<string, DagStepInfo>
}

export const EMPTY_DAG: DagDescriptor = { elements: [], steps: {} }

const MAX_CONDITION = 48

function wayLabel(way: WorkflowWayFromApi): string {
  if (way.on === "always") return ""
  if (way.on === "else") return "else"
  const condition = typeof way.if === "string" ? way.if : (JSON.stringify(way.if) ?? "")
  return condition.length > MAX_CONDITION
    ? `if ${condition.slice(0, MAX_CONDITION)}…`
    : `if ${condition}`
}

function nodeLabel(step: WorkflowDefinitionStepFromApi): string {
  return step.type === "wait_for_event"
    ? `${step.name}\nwaits for ${step.event}`
    : `${step.name}\n${step.engine}.${step.action}`
}

function plannedArgs(step: WorkflowDefinitionStepFromApi): Record<string, unknown> | null {
  return (step.type === "wait_for_event" ? step.match : step.args) ?? null
}

export function buildWorkflowDag(definition: WorkflowDefinitionFromApi): DagDescriptor {
  const nodes: DagNode[] = []
  const edges: DagEdge[] = []
  const steps: Record<string, DagStepInfo> = {}
  for (const step of definition.steps) {
    nodes.push({
      data: { id: `step:${step.name}`, name: step.name, label: nodeLabel(step), kind: step.type },
    })
    step.next.forEach((way, i) => {
      edges.push({
        data: {
          id: `way:${step.name}:${i}`,
          source: `step:${step.name}`,
          target: `step:${way.to}`,
          on: way.on,
          label: wayLabel(way),
        },
      })
    })
    steps[step.name] = { args: plannedArgs(step) }
  }
  return { elements: [...nodes, ...edges], steps }
}

/** The graph of the workflow as it was when the run started, with how each step went. */
export function buildWorkflowRunDag(run: WorkflowRunDetailFromApi): DagDescriptor {
  const dag = buildWorkflowDag(run.definition)
  const went = new Map(run.steps.map((s) => [s.name, s]))
  for (const element of dag.elements) {
    if (!("name" in element.data)) continue
    const step = went.get(element.data.name)
    element.data.did_run = step === undefined ? "false" : "true"
    if (step === undefined) continue
    element.data.status = step.status
    dag.steps[step.name] = { args: step.args, run: step }
  }
  return dag
}

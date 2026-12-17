import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  WorkflowDefinitionFromApi,
  WorkflowRunDetailFromApi,
  WorkflowStepFromApi,
} from "../../../api/types"
import { buildWorkflowDag, buildWorkflowRunDag, type DagEdge, type DagNode } from "../workflowDag"

const CALL = {
  type: "call",
  engine: "noop",
  action: "echo",
  on_error: "fail",
  timeout_seconds: 60,
} as const

const DEFINITION: WorkflowDefinitionFromApi = {
  name: "baseline.check",
  version: 1,
  args: null,
  arg_names: null,
  triggers: [],
  steps: [
    {
      ...CALL,
      name: "compare",
      args: { environment: "as given" },
      next: [
        { to: "ask", on: "if", if: "compare.found" },
        { to: "clear", on: "else" },
      ],
    },
    {
      name: "ask",
      type: "wait_for_event",
      event: "drift.accepted",
      match: { environment: "PROD" },
      on_error: "fail",
      timeout_seconds: 60,
      next: [{ to: "clear", on: "always" }],
    },
    { ...CALL, name: "clear", next: [] },
  ],
}

function edges(elements: Array<DagNode | DagEdge>): string[] {
  return elements.flatMap(({ data }) =>
    "source" in data ? [`${data.source} -> ${data.target} (${data.on}) ${data.label}`] : [],
  )
}

describe("buildWorkflowDag", () => {
  it("draws each way from its step to where it leads, with its condition", () => {
    assert.deepEqual(edges(buildWorkflowDag(DEFINITION).elements), [
      "step:compare -> step:ask (if) if compare.found",
      "step:compare -> step:clear (else) else",
      "step:ask -> step:clear (always) ",
    ])
  })

  it("shows what a waiting step matches as its args", () => {
    assert.deepEqual(buildWorkflowDag(DEFINITION).steps.ask.args, { environment: "PROD" })
  })
})

describe("buildWorkflowRunDag", () => {
  it("tells the steps the run came to, with their own args, from those it did not", () => {
    const compare = {
      name: "compare",
      status: "waiting",
      args: { environment: "PROD" },
    } as unknown as WorkflowStepFromApi
    const dag = buildWorkflowRunDag({
      definition: DEFINITION,
      steps: [compare],
    } as WorkflowRunDetailFromApi)

    const nodes = dag.elements.flatMap(({ data }) =>
      "name" in data ? [[data.name, data.status, data.did_run]] : [],
    )
    assert.deepEqual(nodes, [
      ["compare", "waiting", "true"],
      ["ask", undefined, "false"],
      ["clear", undefined, "false"],
    ])
    assert.deepEqual(dag.steps.compare, { args: { environment: "PROD" }, run: compare })
    assert.equal(dag.steps.ask.run, undefined)
  })
})

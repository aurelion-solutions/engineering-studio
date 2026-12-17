import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { BackplaneHttpError } from "../../api/errors"
import type { WorkflowRunFromApi } from "../../api/types"
import { dispatchWorkflowAction, type WorkflowActionDeps } from "../workflowActionDispatch"

const NEW_RUN = { id: "99999999-new" } as WorkflowRunFromApi

function fake(overrides: Partial<WorkflowActionDeps> = {}) {
  const done: string[] = []
  const deps: WorkflowActionDeps = {
    cancel: async (id) => {
      done.push(`cancel ${id}`)
      return NEW_RUN
    },
    again: async (id) => {
      done.push(`again ${id}`)
      return NEW_RUN
    },
    decide: async (id, approved) => {
      done.push(`decide ${id} ${approved}`)
    },
    confirm: async () => true,
    showInfo: (m) => done.push(`info: ${m}`),
    showError: (m) => done.push(`error: ${m}`),
    logError: () => {},
    refresh: () => done.push("refresh"),
    ...overrides,
  }
  return { deps, done }
}

describe("dispatchWorkflowAction", () => {
  for (const [verb, did, said] of [
    ["cancel", "cancel 12345678-x", "info: Run 12345678 cancelled."],
    ["again", "again 12345678-x", "info: New run 99999999 started."],
    ["approve", "decide 12345678-x true", "info: Step approved."],
    ["refuse", "decide 12345678-x false", "info: Step refused."],
  ] as const) {
    it(`${verb} does what it says and reads the panel again`, async () => {
      const { deps, done } = fake()
      await dispatchWorkflowAction(deps, { verb, id: "12345678-x" })
      assert.deepEqual(done, [did, said, "refresh"])
    })
  }

  it("does nothing when the person says no", async () => {
    const { deps, done } = fake({ confirm: async () => false })
    await dispatchWorkflowAction(deps, { verb: "refuse", id: "12345678-x" })
    assert.deepEqual(done, [])
  })

  it("tells why a step was not decided, and shows how the run stands now", async () => {
    const { deps, done } = fake({
      decide: async () => {
        throw new BackplaneHttpError(409, "Workflow step decision (409): it is over already")
      },
    })
    await dispatchWorkflowAction(deps, { verb: "approve", id: "12345678-x" })
    assert.deepEqual(done, ["error: it is over already", "refresh"])
  })
})

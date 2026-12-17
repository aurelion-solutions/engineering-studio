import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { WorkflowRunFromApi, WorkflowRunStatus } from "../../../api/types"
import {
  buildWorkflowRunsRows,
  formatDuration,
  workflowRunsColumns,
} from "../workflowRunsListRenderer"

function run(status: WorkflowRunStatus, over: Partial<WorkflowRunFromApi> = {}) {
  return {
    id: "run-1",
    workflow: "smoke.fail",
    version: 1,
    args: {},
    status,
    trigger: "manual",
    started_by: "ann",
    error: "",
    created_at: "2026-12-16T10:00:00Z",
    finished_at: null,
    ...over,
  }
}

describe("buildWorkflowRunsRows", () => {
  it("puts every cell under its column, whatever the status shows", () => {
    for (const status of ["running", "waiting", "completed", "failed", "cancelled"] as const) {
      const [row] = buildWorkflowRunsRows([run(status)], status)
      assert.equal(row.cells.length, workflowRunsColumns(status).length, status)
    }
    const [failed] = buildWorkflowRunsRows([run("failed", { error: "asked to fail" })], "failed")
    assert.equal(failed.cells[workflowRunsColumns("failed").indexOf("Why")].value, "asked to fail")
  })

  it("offers to cancel a run under way, and to run again one that is over", () => {
    const verb = (s: WorkflowRunStatus) =>
      buildWorkflowRunsRows([run(s)], s)[0].actions?.map((a) => a.verb)
    assert.deepEqual(verb("running"), ["cancel"])
    assert.deepEqual(verb("waiting"), ["cancel"])
    assert.deepEqual(verb("completed"), ["again"])
    assert.deepEqual(verb("failed"), ["again"])
    assert.deepEqual(verb("cancelled"), ["again"])
  })
})

describe("formatDuration", () => {
  it("tells seconds, minutes, no end yet, and a clock that went back", () => {
    const from = "2026-12-16T10:00:00Z"
    assert.equal(formatDuration(from, "2026-12-16T10:00:42Z"), "42s")
    assert.equal(formatDuration(from, "2026-12-16T10:02:05Z"), "2m 5s")
    assert.equal(formatDuration(from, null), "…")
    assert.equal(formatDuration(from, "2026-12-16T09:59:59Z"), "")
  })
})

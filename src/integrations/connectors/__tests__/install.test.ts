import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { ConnectorTaskFromApi } from "../../../api/types"
import { installOutcome } from "../install"

const sent: ConnectorTaskFromApi = {
  id: "t1",
  connector: "linux.msk-1",
  operation: "install",
  target_name: "web1",
  status: "taken",
  error: null,
  sent_at: "2026-12-07T10:00:00Z",
  finished_at: null,
}

describe("installOutcome", () => {
  it("waits while the connector has not answered", () => {
    const o = installOutcome(sent)
    assert.equal(o.done, false)
  })

  it("says where a failed install stopped, with the step's output", () => {
    const o = installOutcome({
      ...sent,
      status: "failed",
      finished_at: "2026-12-07T10:01:00Z",
      error: { code: "failed", message: "The machine refused the key." },
      results: [
        {
          status: "failed",
          error: null,
          report: {
            steps: [
              { what: "Connecting to 10.0.0.5", ok: true },
              { what: "Copying the package", ok: false, output: "permission denied" },
            ],
          },
        },
      ],
    })
    assert.equal(o.done, true)
    assert.equal(o.ok, false)
    assert.equal(o.message, "Agent not installed on web1: The machine refused the key.")
    assert.deepEqual(o.steps, [
      "✓ Connecting to 10.0.0.5",
      "✗ Copying the package — permission denied",
    ])
  })

  it("reads an ok task as installed", () => {
    const o = installOutcome({ ...sent, status: "ok", finished_at: "2026-12-07T10:01:00Z" })
    assert.equal(o.ok, true)
  })
})

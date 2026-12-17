import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildWorkerSections } from "../workersOverviewRenderer"

describe("buildWorkerSections", () => {
  it("groups workers by owner, the online ones first", () => {
    const worker = (owner: string, name: string, online: boolean) => ({
      owner,
      name,
      online,
      labels: null,
      started_at: "2026-12-16T10:00:00Z",
      seen_at: "2026-12-16T10:00:05Z",
    })
    const sections = buildWorkerSections([
      worker("backplane", "a-gone", false),
      worker("atlas", "only", true),
      worker("backplane", "b-here", true),
    ])
    assert.deepEqual(
      sections.map((s) => [s.title, s.rows.map((r) => r.cells[0].value)]),
      [
        ["atlas", ["only"]],
        ["backplane", ["b-here", "a-gone"]],
      ],
    )
  })
})

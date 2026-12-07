/**
 * Tests for workersOverviewRenderer.
 * No vscode dependency — pure module.
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { WorkerSummaryFromApi } from "../../../api/types"
import {
  buildProcessSections,
  buildWorkersOverviewHeader,
  groupWorkersByProcess,
  processSectionColumns,
} from "../workersOverviewRenderer"

function slot(
  o: Partial<WorkerSummaryFromApi> & { pid: number; slot_index: number },
): WorkerSummaryFromApi {
  return {
    worker_id: `${o.pid}-${o.slot_index}`,
    hostname: o.hostname ?? "host",
    pid: o.pid,
    slot_index: o.slot_index,
    started_at: o.started_at ?? "2026-05-30T00:00:00Z",
    last_heartbeat_at: o.last_heartbeat_at ?? "2026-05-30T00:00:05Z",
    tags: o.tags ?? [],
    active_runs: o.active_runs ?? 0,
    earliest_run_started_at: o.earliest_run_started_at ?? null,
    current_run_id: o.current_run_id ?? null,
    current_pipeline_name: o.current_pipeline_name ?? null,
  }
}

describe("groupWorkersByProcess", () => {
  it("groups slots by (hostname, pid) and sorts by slot_index", () => {
    const grouped = groupWorkersByProcess([
      slot({ pid: 1, slot_index: 2, tags: ["a"] }),
      slot({ pid: 2, slot_index: 0 }),
      slot({ pid: 1, slot_index: 0, tags: ["a"] }),
      slot({ pid: 1, slot_index: 1, tags: ["a"] }),
    ])
    assert.equal(grouped.size, 2)
    const procs = Array.from(grouped.values())
    const pid1 = procs.find((p) => p.pid === 1)
    assert.ok(pid1)
    assert.deepEqual(
      pid1.slots.map((s) => s.slot_index),
      [0, 1, 2],
    )
    assert.deepEqual(pid1.tags, ["a"])
  })
})

describe("buildWorkersOverviewHeader", () => {
  it("counts processes / total / busy / idle slots", () => {
    const workers = [
      slot({
        pid: 1,
        slot_index: 0,
        active_runs: 1,
        current_pipeline_name: "p",
      }),
      slot({ pid: 1, slot_index: 1, active_runs: 0 }),
      slot({
        pid: 2,
        slot_index: 0,
        active_runs: 1,
        current_pipeline_name: "q",
      }),
      slot({ pid: 2, slot_index: 1, active_runs: 0 }),
    ]
    const header = buildWorkersOverviewHeader(workers)
    const labels = header.fields.map((f) => f.label)
    assert.deepEqual(labels, ["Processes", "Total slots", "Busy slots", "Idle slots"])
    assert.equal(header.fields[0].value, "2") // processes
    assert.equal(header.fields[1].value, "4") // total
    assert.equal(header.fields[2].value, "2") // busy
    assert.equal(header.fields[3].value, "2") // idle
  })
})

describe("buildProcessSections", () => {
  it("emits one collapsible section per process with chipsJson", () => {
    const workers = [
      slot({ pid: 1, slot_index: 0, tags: ["gpu", "llm"] }),
      slot({ pid: 1, slot_index: 1, tags: ["gpu", "llm"] }),
      slot({ pid: 2, slot_index: 0, tags: [] }),
    ]
    const sections = buildProcessSections(workers)
    assert.equal(sections.length, 2)
    const gpuSection = sections.find((s) => s.title.includes("PID 1"))
    assert.ok(gpuSection)
    assert.equal(gpuSection.meta?.collapsible, "1")
    assert.deepEqual(JSON.parse(gpuSection.meta?.chipsJson ?? "[]"), ["gpu", "llm"])
    assert.equal(gpuSection.columns.length, processSectionColumns().length)
    assert.equal(gpuSection.rows.length, 2)
  })

  it("busy slot rows carry clickable+routingKey meta with current run as cell", () => {
    const workers = [
      slot({
        pid: 1,
        slot_index: 0,
        active_runs: 1,
        current_run_id: "abc-123",
        current_pipeline_name: "smoke.long",
      }),
      slot({ pid: 1, slot_index: 1, active_runs: 0 }),
    ]
    const sections = buildProcessSections(workers)
    const rows = sections[0].rows
    // Busy row: clickable, routingKey set, "Current run" cell holds pipeline name.
    assert.equal(rows[0].meta?.clickable, "1")
    assert.equal(rows[0].meta?.routingKey, "workerSlotRun")
    assert.equal(rows[0].cells[2].value, "smoke.long")
    // Idle row: no meta, "Current run" cell empty.
    assert.equal(rows[1].meta, undefined)
    assert.equal(rows[1].cells[2].value, "")
  })

  it("section title encodes busy/total count", () => {
    const workers = [
      slot({
        pid: 9,
        slot_index: 0,
        active_runs: 1,
        current_pipeline_name: "p",
      }),
      slot({ pid: 9, slot_index: 1, active_runs: 0 }),
      slot({ pid: 9, slot_index: 2, active_runs: 0 }),
    ]
    const sections = buildProcessSections(workers)
    assert.ok(sections[0].title.includes("1/3 busy"))
  })
})

/**
 * Tests for pipelineRunDetailRenderer.
 * No vscode dependency — pure module.
 */

import assert from "node:assert/strict"
import * as fs from "node:fs"
import * as path from "node:path"
import { describe, it } from "node:test"
import type { PipelineRunDetailFromApi } from "../../../api/types"
import {
  buildPipelineRunArgsSection,
  buildPipelineRunEntityHeader,
  TERMINAL_RUN_STATUSES,
} from "../pipelineRunDetailRenderer"

function makeDetail(overrides: Partial<PipelineRunDetailFromApi> = {}): PipelineRunDetailFromApi {
  return {
    id: "run-uuid-1",
    pipeline_name: "my-pipeline",
    pipeline_version: 2,
    content_hash: "deadbeef",
    status: "running",
    trigger_source: "manual",
    current_step: "step-1",
    started_at: "2026-05-11T10:00:00Z",
    finished_at: null,
    error: null,
    created_at: "2026-05-11T09:59:00Z",
    updated_at: "2026-05-11T10:00:05Z",
    args: {},
    steps: [],
    ...overrides,
  }
}

describe("buildPipelineRunEntityHeader", () => {
  it("title_is_pipeline_name_dot_short_run_id", () => {
    const detail = makeDetail({ id: "abcdef01-1234-5678-9abc-deadbeefcafe" })
    const header = buildPipelineRunEntityHeader(detail)
    assert.equal(header.title, "my-pipeline · abcdef01")
  })

  it("status_field_is_badge_with_status_tone", () => {
    const detail = makeDetail({ status: "failed" })
    const header = buildPipelineRunEntityHeader(detail)
    const statusField = header.fields.find((f) => f.label === "Status")
    assert.ok(statusField)
    assert.equal(statusField.display, "badge")
    assert.equal(statusField.tone, "failed")
    assert.equal(statusField.value, "failed")
  })

  it("trigger_field_is_badge_with_trigger_tone", () => {
    const detail = makeDetail({ trigger_source: "mq" })
    const header = buildPipelineRunEntityHeader(detail)
    const triggerField = header.fields.find((f) => f.label === "Trigger")
    assert.ok(triggerField)
    assert.equal(triggerField.display, "badge")
    assert.equal(triggerField.tone, "mq")
  })

  it("pipeline_field_carries_version_in_subline", () => {
    const detail = makeDetail({
      pipeline_name: "smoke.echo",
      pipeline_version: 3,
    })
    const header = buildPipelineRunEntityHeader(detail)
    const pipelineField = header.fields.find((f) => f.label === "Pipeline")
    assert.ok(pipelineField)
    assert.equal(pipelineField.value, "smoke.echo")
    assert.equal(pipelineField.subline?.value, "v3")
  })

  it("error_field_only_present_when_non_empty", () => {
    const okHeader = buildPipelineRunEntityHeader(makeDetail({ error: null }))
    assert.equal(
      okHeader.fields.find((f) => f.label === "Error"),
      undefined,
    )
    const failedHeader = buildPipelineRunEntityHeader(makeDetail({ error: "step boom failed" }))
    const errField = failedHeader.fields.find((f) => f.label === "Error")
    assert.ok(errField)
    assert.equal(errField.value, "step boom failed")
  })

  it("nullable_finished_timestamp_falls_back_to_em_dash", () => {
    const detail = makeDetail({ finished_at: null })
    const header = buildPipelineRunEntityHeader(detail)
    assert.equal(header.fields.find((f) => f.label === "Finished")?.value, "—")
  })

  it("Current_step_field_is_dropped_from_the_header", () => {
    const header = buildPipelineRunEntityHeader(makeDetail({ current_step: "step-x" }))
    assert.equal(
      header.fields.find((f) => f.label === "Current step"),
      undefined,
    )
  })

  it("timestamps_render_in_UTC_yyyy_mm_dd_hh_mm_ss_format", () => {
    const detail = makeDetail({
      status: "completed",
      started_at: "2026-05-29T20:24:45.939994Z",
      finished_at: "2026-05-29T20:24:45.950821Z",
      created_at: "2026-05-29T20:24:45.16618Z",
    })
    const header = buildPipelineRunEntityHeader(detail)
    assert.equal(header.fields.find((f) => f.label === "Started")?.value, "UTC 2026-05-29 20:24:45")
    assert.equal(
      header.fields.find((f) => f.label === "Finished")?.value,
      "UTC 2026-05-29 20:24:45",
    )
    assert.equal(
      header.fields.find((f) => f.label === "Published")?.value,
      "UTC 2026-05-29 20:24:45",
    )
  })

  it("finish_slot_label_swaps_to_Cancelled_when_status_is_cancelled", () => {
    const header = buildPipelineRunEntityHeader(makeDetail({ status: "cancelled" }))
    assert.ok(header.fields.find((f) => f.label === "Cancelled"))
    assert.equal(
      header.fields.find((f) => f.label === "Finished"),
      undefined,
    )
  })

  it("finish_slot_label_swaps_to_Failed_when_status_is_failed", () => {
    const header = buildPipelineRunEntityHeader(makeDetail({ status: "failed" }))
    assert.ok(header.fields.find((f) => f.label === "Failed"))
    assert.equal(
      header.fields.find((f) => f.label === "Finished"),
      undefined,
    )
  })

  it("Updated_field_is_dropped_from_the_header", () => {
    const header = buildPipelineRunEntityHeader(makeDetail())
    assert.equal(
      header.fields.find((f) => f.label === "Updated"),
      undefined,
    )
  })

  it("Published_sits_before_Started_in_chronological_order", () => {
    const header = buildPipelineRunEntityHeader(makeDetail({ status: "completed" }))
    const labels = header.fields.map((f) => f.label)
    const pubIdx = labels.indexOf("Published")
    const startedIdx = labels.indexOf("Started")
    const finIdx = labels.indexOf("Finished")
    assert.ok(pubIdx >= 0 && startedIdx >= 0 && finIdx >= 0)
    assert.ok(pubIdx < startedIdx)
    assert.ok(startedIdx < finIdx)
  })

  it("Run_ID_sits_in_the_top_band_before_timestamps", () => {
    const header = buildPipelineRunEntityHeader(makeDetail())
    const labels = header.fields.map((f) => f.label)
    const runIdIdx = labels.indexOf("Run ID")
    const publishedIdx = labels.indexOf("Published")
    assert.ok(runIdIdx >= 0 && publishedIdx >= 0)
    assert.ok(runIdIdx < publishedIdx)
  })

  it("pipeline_field_has_no_copy_button", () => {
    const header = buildPipelineRunEntityHeader(makeDetail())
    assert.equal(header.fields.find((f) => f.label === "Pipeline")?.copy, false)
  })

  it("timestamp_copy_payload_is_the_raw_ISO_not_the_pretty_string", () => {
    const detail = makeDetail({
      status: "cancelled",
      created_at: "2026-05-29T20:24:45.16618Z",
      started_at: "2026-05-29T20:24:47.957123Z",
      finished_at: "2026-05-29T20:24:49.235993Z",
    })
    const header = buildPipelineRunEntityHeader(detail)
    assert.equal(
      header.fields.find((f) => f.label === "Published")?.copy,
      "2026-05-29T20:24:45.16618Z",
    )
    assert.equal(
      header.fields.find((f) => f.label === "Started")?.copy,
      "2026-05-29T20:24:47.957123Z",
    )
    assert.equal(
      header.fields.find((f) => f.label === "Cancelled")?.copy,
      "2026-05-29T20:24:49.235993Z",
    )
  })

  it("timestamp_copy_is_false_when_value_is_null", () => {
    const header = buildPipelineRunEntityHeader(makeDetail({ finished_at: null }))
    assert.equal(header.fields.find((f) => f.label === "Finished")?.copy, false)
  })

  it("run_id_is_value_display_for_copy_button_and_content_hash_is_omitted", () => {
    const detail = makeDetail({ id: "uuid-x", content_hash: "sha-y" })
    const header = buildPipelineRunEntityHeader(detail)
    const runIdField = header.fields.find((f) => f.label === "Run ID")
    assert.ok(runIdField)
    assert.equal(runIdField.display, undefined)
    assert.equal(runIdField.value, "uuid-x")
    assert.equal(
      header.fields.find((f) => f.label === "Content hash"),
      undefined,
    )
  })
})

describe("buildPipelineRunArgsSection", () => {
  it("returns_undefined_when_args_is_empty", () => {
    const section = buildPipelineRunArgsSection(makeDetail({ args: {} }))
    assert.equal(section, undefined)
  })

  it("renders_pretty_json_when_args_present", () => {
    const section = buildPipelineRunArgsSection(makeDetail({ args: { a: 1, b: [2] } }))
    assert.ok(section)
    assert.equal(section.title, "Entrypoint args")
    assert.equal(section.rows.length, 1)
    const cell = section.rows[0].cells[0]
    assert.equal(cell.kind, "json")
    assert.equal(cell.value, '{\n  "a": 1,\n  "b": [\n    2\n  ]\n}')
  })

  it("entrypoint_args_section_is_placed_above_dag", () => {
    const section = buildPipelineRunArgsSection(makeDetail({ args: { x: 1 } }))
    assert.ok(section)
    assert.equal(section.meta?.placement, "aboveDag")
  })
})

describe("TERMINAL_RUN_STATUSES", () => {
  it("terminal_set_contains_expected_statuses", () => {
    assert.ok(TERMINAL_RUN_STATUSES.has("completed"))
    assert.ok(TERMINAL_RUN_STATUSES.has("failed"))
    assert.ok(TERMINAL_RUN_STATUSES.has("failed_timeout"))
    assert.ok(TERMINAL_RUN_STATUSES.has("cancelled"))
  })

  it("terminal_set_does_not_contain_non_terminal_statuses", () => {
    assert.ok(!TERMINAL_RUN_STATUSES.has("pending"))
    assert.ok(!TERMINAL_RUN_STATUSES.has("running"))
    assert.ok(!TERMINAL_RUN_STATUSES.has("awaiting_event"))
    assert.ok(!TERMINAL_RUN_STATUSES.has("cancelling"))
  })
})

describe("no_vscode_import", () => {
  it("renderer_source_does_not_import_vscode", () => {
    // __dirname at runtime is out/panels/renderers/__tests__; resolve to src/
    const rendererPath = path.resolve(
      __dirname,
      "..",
      "..",
      "..",
      "..",
      "src",
      "panels",
      "renderers",
      "pipelineRunDetailRenderer.ts",
    )
    const src = fs.readFileSync(rendererPath, "utf-8")
    assert.ok(
      !src.includes('from "vscode"') && !src.includes("from 'vscode'"),
      "pipelineRunDetailRenderer must not import vscode",
    )
  })
})

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  pipelineRunsColumns,
  buildPipelineRunsRows,
  formatDuration,
  actionsForRunStatus,
  pendingRunsRenderer,
  runningRunsRenderer,
  awaitingEventRunsRenderer,
  completedRunsRenderer,
  failedRunsRenderer,
  failedTimeoutRunsRenderer,
  cancelledRunsRenderer,
  pickRunListRenderer,
} from "../pipelineRunsListRenderer";
import type { PipelineRunSummaryFromApi } from "../../../api/types";

function makeRun(overrides: Partial<PipelineRunSummaryFromApi> = {}): PipelineRunSummaryFromApi {
  return {
    id: "run-id-1",
    pipeline_name: "my-pipeline",
    pipeline_version: 1,
    content_hash: "abc123",
    status: "completed",
    trigger_source: "manual",
    current_step: null,
    started_at: "2026-05-11T12:00:00Z",
    finished_at: "2026-05-11T12:01:00Z",
    error: null,
    created_at: "2026-05-11T11:59:00Z",
    updated_at: "2026-05-11T12:01:00Z",
    ...overrides,
  };
}

describe("pipelineRunsColumns (legacy / TERMINAL set)", () => {
  it("columns_order_is_exact_and_stable_with_UTC_in_timestamp_labels", () => {
    assert.deepEqual(pipelineRunsColumns(), [
      "Pipeline",
      "Status",
      "Current Step",
      "Duration",
      "Published (UTC)",
      "Started (UTC)",
      "Finished (UTC)",
    ]);
  });
});

describe("buildPipelineRunsRows (legacy / TERMINAL set)", () => {
  it("row_count_equals_input_length", () => {
    const runs = [makeRun({ id: "a" }), makeRun({ id: "b" }), makeRun({ id: "c" })];
    assert.equal(buildPipelineRunsRows(runs).length, 3);
  });

  it("current_step_empty_when_null", () => {
    const run = makeRun({ current_step: null });
    const rows = buildPipelineRunsRows([run]);
    const stepCell = rows[0].cells[2];
    assert.equal(stepCell.kind, "text");
    assert.equal(stepCell.value, "");
  });

  it("duration_completed_under_60s", () => {
    const run = makeRun({
      started_at: "2026-05-11T12:00:00Z",
      finished_at: "2026-05-11T12:00:30Z",
    });
    const rows = buildPipelineRunsRows([run]);
    const durationCell = rows[0].cells[3];
    assert.equal(durationCell.value, "30s");
  });

  it("duration_completed_over_60s", () => {
    const run = makeRun({
      started_at: "2026-05-11T12:00:00Z",
      finished_at: "2026-05-11T12:01:30Z",
    });
    const rows = buildPipelineRunsRows([run]);
    const durationCell = rows[0].cells[3];
    assert.equal(durationCell.value, "1m 30s");
  });

  it("duration_running_renders_ellipsis", () => {
    const run = makeRun({ started_at: "2026-05-11T12:00:00Z", finished_at: null });
    const rows = buildPipelineRunsRows([run]);
    const durationCell = rows[0].cells[3];
    assert.equal(durationCell.value, "…");
  });

  it("duration_pending_renders_empty", () => {
    const run = makeRun({ started_at: null, finished_at: null });
    const rows = buildPipelineRunsRows([run]);
    const durationCell = rows[0].cells[3];
    assert.equal(durationCell.value, "");
  });

  it("published_cell_is_pretty_formatted_no_T_no_Z_no_ms", () => {
    const run = makeRun({ created_at: "2026-05-11T11:59:00Z" });
    const rows = buildPipelineRunsRows([run]);
    const publishedCell = rows[0].cells[4];
    assert.equal(publishedCell.kind, "ts");
    assert.equal(publishedCell.value, "2026-05-11 11:59:00");
  });

  it("started_cell_is_pretty_formatted_and_drops_milliseconds", () => {
    const run = makeRun({ started_at: "2026-05-29T20:24:47.957123Z" });
    const rows = buildPipelineRunsRows([run]);
    const startedCell = rows[0].cells[5];
    assert.equal(startedCell.kind, "ts");
    assert.equal(startedCell.value, "2026-05-29 20:24:47");
  });

  it("finished_cell_is_present_in_terminal_set_and_pretty_formatted", () => {
    const run = makeRun({ finished_at: "2026-05-11T12:01:00Z" });
    const rows = buildPipelineRunsRows([run]);
    const finishedCell = rows[0].cells[6];
    assert.equal(finishedCell.kind, "ts");
    assert.equal(finishedCell.value, "2026-05-11 12:01:00");
  });

  it("null_timestamps_render_as_empty_string_not_invalid_date", () => {
    const run = makeRun({ started_at: null, finished_at: null });
    const rows = buildPipelineRunsRows([run]);
    assert.equal(rows[0].cells[5].value, "");
    assert.equal(rows[0].cells[6].value, "");
  });

  it("id_field_is_run_id", () => {
    const run = makeRun({ id: "unique-run-id-99" });
    const rows = buildPipelineRunsRows([run]);
    assert.equal(rows[0].id, "unique-run-id-99");
  });

  it("every_row_has_clickable_meta", () => {
    const runs = [
      makeRun({ id: "a", status: "pending" }),
      makeRun({ id: "b", status: "running" }),
      makeRun({ id: "c", status: "completed" }),
    ];
    const rows = buildPipelineRunsRows(runs);
    assert.ok(
      rows.every((r) => r.meta?.clickable === "1"),
      "every row must have meta.clickable === '1'",
    );
  });
});

describe("per-status renderers", () => {
  it("pending_columns_omit_started_and_finished", () => {
    assert.deepEqual(pendingRunsRenderer.columns(), [
      "Pipeline",
      "Status",
      "Current Step",
      "Duration",
      "Published (UTC)",
    ]);
  });

  it("running_columns_include_started_but_not_finished", () => {
    assert.deepEqual(runningRunsRenderer.columns(), [
      "Pipeline",
      "Status",
      "Current Step",
      "Duration",
      "Published (UTC)",
      "Started (UTC)",
    ]);
  });

  it("awaiting_event_columns_match_running_columns", () => {
    assert.deepEqual(awaitingEventRunsRenderer.columns(), runningRunsRenderer.columns());
  });

  it("completed_drops_current_step_column", () => {
    assert.deepEqual(completedRunsRenderer.columns(), [
      "Pipeline",
      "Status",
      "Duration",
      "Published (UTC)",
      "Started (UTC)",
      "Finished (UTC)",
    ]);
  });

  it("failed_renames_current_step_to_failed_on", () => {
    assert.deepEqual(failedRunsRenderer.columns(), [
      "Pipeline",
      "Status",
      "Failed on",
      "Duration",
      "Published (UTC)",
      "Started (UTC)",
      "Finished (UTC)",
    ]);
  });

  it("failed_timeout_matches_failed_columns", () => {
    assert.deepEqual(failedTimeoutRunsRenderer.columns(), failedRunsRenderer.columns());
  });

  it("cancelled_renames_current_step_to_cancelled_on", () => {
    assert.deepEqual(cancelledRunsRenderer.columns(), [
      "Pipeline",
      "Status",
      "Cancelled on",
      "Duration",
      "Published (UTC)",
      "Started (UTC)",
      "Finished (UTC)",
    ]);
  });

  it("completed_row_has_six_cells_no_step", () => {
    const rows = completedRunsRenderer.rows([makeRun({ status: "completed", current_step: "tail" })]);
    assert.equal(rows[0].cells.length, 6);
    // Cell index 2 is Duration, not Step
    assert.equal(rows[0].cells[2].kind, "text");
    // None of the cells carry the step name
    assert.ok(rows[0].cells.every((c) => c.value !== "tail"));
  });

  it("failed_row_keeps_step_value_under_failed_on_column", () => {
    const rows = failedRunsRenderer.rows([makeRun({ status: "failed", current_step: "oops" })]);
    // 7 cells, step at index 2 (matches "Failed on" column).
    assert.equal(rows[0].cells.length, 7);
    assert.equal(rows[0].cells[2].value, "oops");
  });

  it("cancelled_row_keeps_step_value_under_cancelled_on_column", () => {
    const rows = cancelledRunsRenderer.rows([makeRun({ status: "cancelled", current_step: "approve" })]);
    assert.equal(rows[0].cells.length, 7);
    assert.equal(rows[0].cells[2].value, "approve");
  });

  it("pending_row_has_only_five_cells", () => {
    const rows = pendingRunsRenderer.rows([makeRun({ status: "pending", started_at: null, finished_at: null })]);
    assert.equal(rows[0].cells.length, 5);
  });

  it("running_row_has_six_cells_published_then_started_pretty", () => {
    const rows = runningRunsRenderer.rows([makeRun({ status: "running", finished_at: null })]);
    assert.equal(rows[0].cells.length, 6);
    assert.equal(rows[0].cells[4].value, "2026-05-11 11:59:00");
    assert.equal(rows[0].cells[5].value, "2026-05-11 12:00:00");
  });

  it("pickRunListRenderer_dispatches_per_status", () => {
    assert.equal(pickRunListRenderer("pending"),  pendingRunsRenderer);
    assert.equal(pickRunListRenderer("running"),  runningRunsRenderer);
    assert.equal(pickRunListRenderer("failed"),   failedRunsRenderer);
    assert.equal(pickRunListRenderer("cancelled"), cancelledRunsRenderer);
  });
});

describe("formatDuration", () => {
  it("duration_negative_clock_skew", () => {
    // finished before started
    assert.equal(
      formatDuration("2026-05-11T12:01:00Z", "2026-05-11T12:00:00Z"),
      "",
    );
  });
});

describe("actionsForRunStatus", () => {
  it("actions_for_running_status_includes_cancel", () => {
    assert.deepEqual(actionsForRunStatus("running"), [{ verb: "cancel", label: "Cancel" }]);
  });

  it("actions_for_pending_status_includes_cancel", () => {
    assert.deepEqual(actionsForRunStatus("pending"), [{ verb: "cancel", label: "Cancel" }]);
  });

  it("actions_for_awaiting_event_status_includes_cancel", () => {
    assert.deepEqual(actionsForRunStatus("awaiting_event"), [{ verb: "cancel", label: "Cancel" }]);
  });

  it("actions_for_completed_status_includes_retry", () => {
    assert.deepEqual(actionsForRunStatus("completed"), [{ verb: "retry", label: "Retry" }]);
  });

  it("actions_for_failed_status_includes_retry", () => {
    assert.deepEqual(actionsForRunStatus("failed"), [{ verb: "retry", label: "Retry" }]);
  });

  it("actions_for_failed_timeout_status_includes_retry", () => {
    assert.deepEqual(actionsForRunStatus("failed_timeout"), [{ verb: "retry", label: "Retry" }]);
  });

  it("actions_for_cancelled_status_includes_retry", () => {
    assert.deepEqual(actionsForRunStatus("cancelled"), [{ verb: "retry", label: "Retry" }]);
  });

  it("actions_for_cancelling_status_is_empty", () => {
    assert.deepEqual(actionsForRunStatus("cancelling"), []);
  });
});

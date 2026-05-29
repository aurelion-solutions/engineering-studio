/**
 * Tests for pipelineDefinitionDetailRenderer.
 * No vscode dependency — pure module.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildPipelineDefinitionEntityHeader,
  pipelineDefinitionTriggersColumns,
  buildPipelineDefinitionTriggersSection,
  pipelineDefinitionRunsColumns,
  buildPipelineDefinitionRunsSection,
} from "../pipelineDefinitionDetailRenderer";
import type { PipelineDetailFromApi, PipelineRunSummaryFromApi } from "../../../api/types";

function makeDetail(overrides: Partial<PipelineDetailFromApi> = {}): PipelineDetailFromApi {
  return {
    name: "my-pipeline",
    version: 2,
    schema_version: 1,
    description: "A test pipeline",
    step_count: 0,
    triggers: [],
    args_schema: {},
    steps: [],
    content_hash: "deadbeef",
    source_path: "/pipelines/my-pipeline.yaml",
    ...overrides,
  };
}

describe("buildPipelineDefinitionEntityHeader", () => {
  it("title_is_pipeline_name", () => {
    const header = buildPipelineDefinitionEntityHeader(makeDetail({ name: "smoke.echo" }));
    assert.equal(header.title, "smoke.echo");
  });

  it("contains_pipeline_version_schema_version_source_path_no_content_hash_no_step_count", () => {
    const header = buildPipelineDefinitionEntityHeader(makeDetail());
    const labels = header.fields.map((f) => f.label);
    assert.ok(labels.includes("Pipeline version"));
    assert.ok(labels.includes("Schema version"));
    assert.ok(labels.includes("Source path"));
    assert.ok(!labels.includes("Version"));
    assert.ok(!labels.includes("Content hash"));
    assert.ok(!labels.includes("Step count"));
    assert.ok(!labels.includes("content_hash"));
    assert.ok(!labels.includes("step_count"));
  });

  it("pipeline_version_and_schema_version_are_badges", () => {
    const header = buildPipelineDefinitionEntityHeader(makeDetail({ version: 5, schema_version: 1 }));
    const ver = header.fields.find((f) => f.label === "Pipeline version");
    const sch = header.fields.find((f) => f.label === "Schema version");
    assert.equal(ver?.display, "badge");
    assert.equal(ver?.value, "5");
    assert.equal(sch?.display, "badge");
    assert.equal(sch?.value, "1");
  });

  it("description_field_is_omitted_when_null_or_empty", () => {
    const nullH = buildPipelineDefinitionEntityHeader(makeDetail({ description: null }));
    assert.equal(nullH.fields.find((f) => f.label === "Description"), undefined);
    const emptyH = buildPipelineDefinitionEntityHeader(makeDetail({ description: "" }));
    assert.equal(emptyH.fields.find((f) => f.label === "Description"), undefined);
  });

  it("description_present_when_non_empty", () => {
    const header = buildPipelineDefinitionEntityHeader(makeDetail({ description: "a test pipeline" }));
    const desc = header.fields.find((f) => f.label === "Description");
    assert.equal(desc?.value, "a test pipeline");
  });
});

describe("pipelineDefinitionRunsColumns", () => {
  it("columns_match_spec_no_current_step", () => {
    assert.deepEqual(pipelineDefinitionRunsColumns(), [
      "Status",
      "Duration",
      "Published (UTC)",
      "Started (UTC)",
      "Finished (UTC)",
    ]);
  });
});

function makeRun(overrides: Partial<PipelineRunSummaryFromApi> = {}): PipelineRunSummaryFromApi {
  return {
    id: "run-a",
    pipeline_name: "my-pipeline",
    pipeline_version: 1,
    content_hash: "abc",
    status: "completed",
    trigger_source: "http",
    current_step: null,
    started_at: "2026-05-11T12:00:00Z",
    finished_at: "2026-05-11T12:00:30Z",
    error: null,
    created_at: "2026-05-11T11:59:00Z",
    updated_at: "2026-05-11T12:00:30Z",
    ...overrides,
  };
}

describe("buildPipelineDefinitionRunsSection", () => {
  it("renders_one_row_per_run_with_pretty_timestamps_no_step_cell", () => {
    const section = buildPipelineDefinitionRunsSection([makeRun()], 0, 20, false);
    assert.equal(section.rows.length, 1);
    // 5 cells: Status | Duration | Published | Started | Finished
    assert.equal(section.rows[0].cells.length, 5);
    assert.equal(section.rows[0].cells[0].kind, "status");
    assert.equal(section.rows[0].cells[1].value, "30s");
    assert.equal(section.rows[0].cells[2].value, "2026-05-11 11:59:00");
    assert.equal(section.rows[0].cells[3].value, "2026-05-11 12:00:00");
    assert.equal(section.rows[0].cells[4].value, "2026-05-11 12:00:30");
  });

  it("row_id_is_run_id_for_drill_down", () => {
    const section = buildPipelineDefinitionRunsSection([makeRun({ id: "uuid-xyz" })], 0, 20, false);
    assert.equal(section.rows[0].id, "uuid-xyz");
  });

  it("section_carries_pagination_meta", () => {
    const section = buildPipelineDefinitionRunsSection([], 3, 20, true);
    assert.equal(section.meta?.routingKey, "pipelineDefinitionRun");
    assert.equal(section.meta?.page, 3);
    assert.equal(section.meta?.pageSize, 20);
    assert.equal(section.meta?.hasMore, true);
  });

  it("empty_first_page_yields_placeholder_row", () => {
    const section = buildPipelineDefinitionRunsSection([], 0, 20, false);
    assert.equal(section.rows.length, 1);
    assert.equal(section.rows[0].id, "no-runs");
  });
});

describe("pipelineDefinitionTriggersColumns", () => {
  it("columns_match_spec", () => {
    assert.deepEqual(pipelineDefinitionTriggersColumns(), ["Type", "Routing key", "Cron / Every", "Match"]);
  });
});

describe("buildPipelineDefinitionTriggersSection", () => {
  it("empty_triggers_yields_no_triggers_placeholder", () => {
    const detail = makeDetail({ triggers: [] });
    const section = buildPipelineDefinitionTriggersSection(detail);
    assert.equal(section.rows.length, 1);
    assert.equal(section.rows[0].id, "no-triggers");
    assert.equal(section.rows[0].cells[0].value, "No triggers");
  });

  it("one_mq_trigger_row_shows_type_and_routing_key", () => {
    const detail = makeDetail({
      triggers: [{ type: "mq", routing_key: "iam.employees.created" }],
    });
    const section = buildPipelineDefinitionTriggersSection(detail);
    assert.equal(section.rows.length, 1);
    assert.equal(section.rows[0].cells[0].value, "mq");
    assert.equal(section.rows[0].cells[1].value, "iam.employees.created");
  });

  it("trigger_with_match_renders_json", () => {
    const detail = makeDetail({
      triggers: [{ type: "mq", routing_key: "key", match: { env: "prod" } }],
    });
    const section = buildPipelineDefinitionTriggersSection(detail);
    assert.equal(section.rows[0].cells[3].value, '{"env":"prod"}');
  });

  it("trigger_with_null_match_renders_empty_string", () => {
    const detail = makeDetail({
      triggers: [{ type: "mq", routing_key: "key", match: null }],
    });
    const section = buildPipelineDefinitionTriggersSection(detail);
    assert.equal(section.rows[0].cells[3].value, "");
  });

  it("section_title_is_Triggers", () => {
    const detail = makeDetail({ triggers: [] });
    const section = buildPipelineDefinitionTriggersSection(detail);
    assert.equal(section.title, "Triggers");
  });
});

describe("no_vscode_import", () => {
  it("renderer_source_does_not_import_vscode", () => {
    const rendererPath = path.resolve(
      __dirname,
      "..",
      "..",
      "..",
      "..",
      "src",
      "panels",
      "renderers",
      "pipelineDefinitionDetailRenderer.ts",
    );
    const src = fs.readFileSync(rendererPath, "utf-8");
    assert.ok(
      !src.includes("from \"vscode\"") && !src.includes("from 'vscode'"),
      "pipelineDefinitionDetailRenderer must not import vscode",
    );
  });
});

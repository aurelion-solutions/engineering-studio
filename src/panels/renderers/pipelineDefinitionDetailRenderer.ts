/**
 * Renderer for the pipeline definition detail panel.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 */

import type { PipelineDetailFromApi, PipelineRunSummaryFromApi } from "../../api/types"
import type { EntityHeader, PanelRow, Section } from "../types"
import { buildNodeLabel, classifyStep } from "./pipelineDagShared"

// Re-export shared DAG types for backward compatibility with importers that
// reference them from this module (e.g. DetailPanelController).
export type {
  DagDescriptor,
  DagEdgeData,
  DagElement,
  DagNodeData,
  DagNodeKind,
} from "./pipelineDagShared"

/**
 * Entity header for the pipeline definition panel — same pattern as
 * Workload / Pipeline run. `content_hash` and `step_count` are
 * intentionally omitted: the hash is operationally useless to a human
 * reader, and step_count is already obvious from the DAG below.
 */
export function buildPipelineDefinitionEntityHeader(detail: PipelineDetailFromApi): EntityHeader {
  const fields: EntityHeader["fields"] = [
    {
      label: "Pipeline version",
      value: String(detail.version),
      display: "badge",
    },
    {
      label: "Schema version",
      value: String(detail.schema_version),
      display: "badge",
    },
    { label: "Source path", value: detail.source_path },
  ]
  if (detail.description !== null && detail.description !== "") {
    fields.splice(2, 0, {
      label: "Description",
      value: detail.description,
      copy: false,
    })
  }
  return {
    title: detail.name,
    fields,
  }
}

export function pipelineDefinitionTriggersColumns(): string[] {
  return ["Type", "Routing key", "Cron / Every", "Match"]
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return "<unserializable>"
  }
}

export function buildPipelineDefinitionTriggersSection(detail: PipelineDetailFromApi): Section {
  if (detail.triggers.length === 0) {
    return {
      title: "Triggers",
      columns: pipelineDefinitionTriggersColumns(),
      rows: [
        {
          id: "no-triggers",
          cells: [
            { kind: "text", value: "No triggers" },
            { kind: "text", value: "" },
            { kind: "text", value: "" },
            { kind: "text", value: "" },
          ],
        },
      ],
    }
  }

  const rows: PanelRow[] = detail.triggers.map((t, i) => {
    const cronEvery = t.cron ?? t.every ?? ""
    return {
      id: `trigger-${i}`,
      cells: [
        { kind: "badge" as const, value: t.type },
        { kind: "text" as const, value: t.routing_key ?? "" },
        { kind: "text" as const, value: cronEvery },
        {
          kind: "text" as const,
          value: t.match !== undefined && t.match !== null ? safeStringify(t.match) : "",
        },
      ],
    }
  })

  return {
    title: "Triggers",
    columns: pipelineDefinitionTriggersColumns(),
    rows,
  }
}

// ─── Runs section (paginated) ────────────────────────────────────────────────

export function pipelineDefinitionRunsColumns(): string[] {
  return ["Status", "Duration", "Published (UTC)", "Started (UTC)", "Finished (UTC)"]
}

function formatTsPretty(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === "") {
    return ""
  }
  const m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso)
  return m !== null ? `${m[1]} ${m[2]}` : iso
}

function formatDuration(started: string | null, finished: string | null): string {
  if (started === null) {
    return ""
  }
  if (finished === null) {
    return "…"
  }
  const ms = Date.parse(finished) - Date.parse(started)
  if (Number.isNaN(ms) || ms < 0) {
    return ""
  }
  const s = Math.floor(ms / 1000)
  if (s < 60) {
    return `${s}s`
  }
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

/**
 * Build a paginated section listing runs of this pipeline. The
 * controller is responsible for fetching the right slice (limit/offset);
 * this builder just formats whatever runs it got and stamps the
 * pagination meta the webview needs to render Prev/Next controls.
 */
export function buildPipelineDefinitionRunsSection(
  runs: PipelineRunSummaryFromApi[],
  page: number,
  pageSize: number,
  hasMore: boolean,
): Section {
  if (runs.length === 0 && page === 0) {
    return {
      title: "Runs",
      columns: pipelineDefinitionRunsColumns(),
      rows: [
        {
          id: "no-runs",
          cells: pipelineDefinitionRunsColumns().map(() => ({
            kind: "text" as const,
            value: "",
          })),
        },
      ],
      meta: {
        routingKey: "pipelineDefinitionRun",
        page,
        pageSize,
        hasMore,
      },
    }
  }
  const rows: PanelRow[] = runs.map((r) => ({
    id: r.id,
    cells: [
      { kind: "status" as const, value: r.status },
      {
        kind: "text" as const,
        value: formatDuration(r.started_at, r.finished_at),
      },
      { kind: "ts" as const, value: formatTsPretty(r.created_at) },
      { kind: "ts" as const, value: formatTsPretty(r.started_at) },
      { kind: "ts" as const, value: formatTsPretty(r.finished_at) },
    ],
    meta: { clickable: "1" },
  }))
  return {
    title: "Runs",
    columns: pipelineDefinitionRunsColumns(),
    rows,
    meta: {
      clickable: "1",
      routingKey: "pipelineDefinitionRun",
      page,
      pageSize,
      hasMore,
    },
  }
}

// ─── DAG builder ──────────────────────────────────────────────────────────────

export function buildPipelineDefinitionDag(
  detail: PipelineDetailFromApi,
): import("./pipelineDagShared").DagDescriptor {
  const steps = detail.steps as Record<string, unknown>[]

  if (steps.length === 0) {
    return { elements: [], argsByStep: {}, warnings: [] }
  }

  // Build name → index map for edge resolution
  const nameToIndex = new Map<string, number>()
  steps.forEach((step, i) => {
    const name = typeof step.name === "string" ? step.name : `step-${i}`
    nameToIndex.set(name, i)
  })

  const elements: import("./pipelineDagShared").DagElement[] = []
  const argsByStep: Record<string, unknown> = {}
  const warnings: string[] = []

  // Emit nodes
  steps.forEach((step, i) => {
    const name = typeof step.name === "string" ? step.name : `step-${i}`
    const kind = classifyStep(step)
    const label = buildNodeLabel(step, kind)
    elements.push({
      data: { id: `step_${i}`, name, label, kind },
    })
    argsByStep[name] = step.args !== undefined ? step.args : null
  })

  // Emit edges
  steps.forEach((step, targetIndex) => {
    const stepName = typeof step.name === "string" ? step.name : `step-${targetIndex}`
    const requires = step.requires
    if (!Array.isArray(requires)) {
      return
    }
    for (const req of requires) {
      if (typeof req !== "string") {
        continue
      }
      const sourceIndex = nameToIndex.get(req)
      if (sourceIndex === undefined) {
        warnings.push(`step '${stepName}' requires unknown step '${req}'`)
        continue
      }
      elements.push({
        data: {
          id: `edge_${sourceIndex}_${targetIndex}`,
          source: `step_${sourceIndex}`,
          target: `step_${targetIndex}`,
        },
      })
    }
  })

  return { elements, argsByStep, warnings }
}

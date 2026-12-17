/**
 * Renderer for the panel of one workflow.
 * Pure module — no `vscode` import, no wall-clock calls, deterministic output.
 */

import type { WorkflowDetailFromApi, WorkflowRunsPageFromApi } from "../../api/types"
import type { EntityHeader, Section } from "../types"
import { formatDuration, formatTsPretty } from "./workflowRunsListRenderer"

export function buildWorkflowEntityHeader(detail: WorkflowDetailFromApi): EntityHeader {
  const fields: EntityHeader["fields"] = []
  if (detail.problem !== "") {
    fields.push({ label: "Cannot run", value: detail.problem })
  }
  // A file that does not read has no version.
  if (detail.version > 0) {
    fields.push({ label: "Version", value: String(detail.version), display: "badge" })
  }
  fields.push(
    { label: "Cartridge", value: detail.cartridge, copy: false },
    { label: "File", value: detail.file },
  )
  return { title: detail.name, fields }
}

const TRIGGER_COLUMNS = ["Type", "Routing key", "Cron / Every", "Match"]

export function buildWorkflowTriggersSection(detail: WorkflowDetailFromApi): Section {
  if (detail.triggers.length === 0) {
    return {
      title: "Triggers",
      columns: TRIGGER_COLUMNS,
      rows: [{ id: "no-triggers", cells: [{ kind: "text", value: "Started by hand only" }] }],
    }
  }
  return {
    title: "Triggers",
    columns: TRIGGER_COLUMNS,
    rows: detail.triggers.map((t, i) => ({
      id: `trigger-${i}`,
      cells: [
        { kind: "badge", value: t.type },
        { kind: "text", value: t.routing_key ?? "" },
        { kind: "text", value: t.cron ?? t.every ?? "" },
        { kind: "text", value: t.match === undefined ? "" : JSON.stringify(t.match) },
      ],
    })),
  }
}

/** One page of the workflow's runs; `pageNumber` counts from 0. */
export function buildWorkflowRunsSection(
  page: WorkflowRunsPageFromApi,
  pageNumber: number,
): Section {
  return {
    title: "Runs",
    columns: ["Status", "Trigger", "Duration", "Created (UTC)", "Finished (UTC)"],
    rows: page.items.map((r) => ({
      id: r.id,
      cells: [
        { kind: "status", value: r.status },
        { kind: "text", value: r.trigger },
        { kind: "text", value: formatDuration(r.created_at, r.finished_at) },
        { kind: "ts", value: formatTsPretty(r.created_at) },
        { kind: "ts", value: formatTsPretty(r.finished_at) },
      ],
    })),
    meta: {
      clickable: "1",
      routingKey: "workflowRun",
      page: pageNumber,
      hasMore: page.next !== "",
    },
  }
}

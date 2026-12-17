/**
 * Renderer for the panel of the workers that carry workflow steps out.
 * Pure module — no `vscode` import. Tested via `node --test`.
 */

import type { WorkflowWorkerFromApi } from "../../api/types"
import type { EntityHeader, Section } from "../types"
import { formatTsPretty } from "./workflowRunsListRenderer"

export function buildWorkersOverviewHeader(
  workers: readonly WorkflowWorkerFromApi[],
): EntityHeader {
  const online = workers.filter((w) => w.online).length
  return {
    title: "Workers",
    fields: [
      { label: "Online", value: String(online), copy: false },
      { label: "Offline", value: String(workers.length - online), copy: false },
    ],
  }
}

/** A section an owner: the backplane's own workers, and each product's. */
export function buildWorkerSections(workers: readonly WorkflowWorkerFromApi[]): Section[] {
  const owners = [...new Set(workers.map((w) => w.owner))].sort()
  return owners.map((owner) => ({
    title: owner,
    columns: ["Worker", "Status", "Labels", "Started (UTC)", "Last seen (UTC)"],
    rows: workers
      .filter((w) => w.owner === owner)
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
      .map((w) => ({
        id: `${owner}/${w.name}`,
        cells: [
          { kind: "text", value: w.name },
          { kind: "status", value: w.online ? "online" : "offline" },
          { kind: "tags", value: (w.labels ?? []).join(", "), values: w.labels ?? [] },
          { kind: "ts", value: formatTsPretty(w.started_at) },
          { kind: "ts", value: formatTsPretty(w.seen_at) },
        ],
      })),
  }))
}

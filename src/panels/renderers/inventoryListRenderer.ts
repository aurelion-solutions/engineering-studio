/**
 * Renderer for inventory list panels.
 * Pure buildRows/title/columns — no vscode dep.
 */

import { INVENTORY_CATEGORIES } from "../../integrations/inventory/inventoryCategories"
import type { PanelOpenArgs, PanelRow } from "../types"

export function inventoryTitle(ctx: PanelOpenArgs): string {
  if (ctx.kind !== "inventory") {
    return "Inventory"
  }
  return ctx.label
}

export function inventoryColumns(categoryKey?: string): string[] {
  // The "↓" suffix on Updated signals that the backend is sorting by
  // that column descending (newest first). Categories that don't sort
  // by updated_at (employees, orgUnits) omit it.
  if (categoryKey === "persons") {
    return ["ID", "External ID", "Full Name", "Updated [UTC] ↓"]
  }
  if (categoryKey === "employees") {
    return ["ID", "Person", "Locked"]
  }
  if (categoryKey === "orgUnits") {
    return ["ID", "Name", "Description"]
  }
  if (categoryKey === "employeeRecords") {
    return ["ID", "External ID", "Person", "Application"]
  }
  return ["ID", "Name", "Description", "Updated [UTC] ↓"]
}

/** Categories whose top-of-panel ts-filter (From / To) is wired in. */
export const TS_FILTERED_CATEGORY_KEYS: ReadonlySet<string> = new Set([
  "customers",
  "principals",
  "persons",
  "workloads",
])

export function buildInventoryRows(categoryKey: string, data: unknown[]): PanelRow[] {
  const catDef = INVENTORY_CATEGORIES.find((c) => c.key === categoryKey)
  const isPersons = categoryKey === "persons"
  const isEmployees = categoryKey === "employees"
  const isOrgUnits = categoryKey === "orgUnits"
  const isEmployeeRecords = categoryKey === "employeeRecords"
  const hasTsFilter = TS_FILTERED_CATEGORY_KEYS.has(categoryKey)

  return data.map((row, idx) => {
    let id = ""
    let name = ""
    let desc = ""
    let ts = ""

    if (catDef && catDef.columns !== undefined) {
      try {
        id = catDef.columns.id(row)
      } catch {
        id = ""
      }
      try {
        name = catDef.columns.name(row)
      } catch {
        name = ""
      }
      try {
        desc = catDef.columns.desc(row)
      } catch {
        desc = ""
      }
      try {
        ts = catDef.columns.ts(row)
      } catch {
        ts = ""
      }
    } else {
      const r = row as Record<string, unknown>
      id = String(r.id ?? idx)
      name = String(r.external_id ?? r.name ?? "")
      desc = String(r.status ?? r.kind ?? "")
      ts = String(r.updated_at ?? r.created_at ?? "")
    }

    const shortId = id.length > 8 ? `${id.slice(0, 8)}…` : id

    // Raw ISO `updated_at` for the client-side from/to filter — webview
    // reads it from `tr.dataset.ts` and parses via `new Date(...)`.
    const rawTs = hasTsFilter ? String((row as Record<string, unknown>).updated_at ?? "") : ""
    const baseMeta: Record<string, string> = { clickable: "1" }
    if (rawTs) {
      baseMeta.ts = rawTs
    }

    if (isPersons) {
      return {
        id: id || String(idx),
        meta: baseMeta,
        cells: [
          { kind: "text" as const, value: shortId },
          { kind: "text" as const, value: name },
          { kind: "text" as const, value: desc },
          { kind: "ts" as const, value: ts },
        ],
      }
    }

    if (isEmployees) {
      return {
        id: id || String(idx),
        meta: baseMeta,
        cells: [
          { kind: "text" as const, value: shortId },
          { kind: "text" as const, value: name },
          { kind: desc ? ("badge" as const) : ("text" as const), value: desc },
        ],
      }
    }

    if (isOrgUnits) {
      return {
        id: id || String(idx),
        meta: baseMeta,
        cells: [
          { kind: "text" as const, value: shortId },
          { kind: "text" as const, value: name },
          { kind: "text" as const, value: desc },
        ],
      }
    }

    if (isEmployeeRecords) {
      const recordRow = row as Record<string, unknown>
      const externalId = String(recordRow.external_id ?? "")
      const personName = String(recordRow._person_full_name ?? "")
      const appName = String(recordRow._application_name ?? "")
      return {
        id: id || String(idx),
        meta: baseMeta,
        cells: [
          { kind: "text" as const, value: shortId },
          { kind: "text" as const, value: externalId },
          { kind: "text" as const, value: personName || "—" },
          { kind: "badge" as const, value: appName || "—" },
        ],
      }
    }

    return {
      id: id || String(idx),
      meta: { clickable: "1" },
      cells: [
        { kind: "text" as const, value: shortId },
        { kind: "text" as const, value: name },
        { kind: "text" as const, value: desc },
        { kind: "ts" as const, value: ts },
      ],
    }
  })
}

export const inventoryListRenderer = {
  kind: "inventory" as const,
  title: inventoryTitle,
  columns: inventoryColumns,
  buildRows: (data: { categoryKey: string; items: unknown[] }) =>
    buildInventoryRows(data.categoryKey, data.items),
  refreshSeconds: null as null,
}

/**
 * Declarative registry of inventory categories shown in the Aurelion
 * Inventory tree.
 *
 * Pure module — no `vscode` import, unit-testable via `node --test`.
 */

export type InventoryCategoryKey =
  | "customers"
  | "principals"
  | "persons"
  | "workloads"
  | "orgUnits"
  | "employeeRecords";

export type InventoryCategoryFetcherName =
  | "fetchCustomers"
  | "fetchPrincipals"
  | "fetchPersons"
  | "fetchWorkloads"
  | "fetchOrgUnits"
  | "fetchEmployeeRecords";

/** Column accessors for a single inventory category. */
export type InventoryColumns = {
  id: (row: unknown) => string;
  name: (row: unknown) => string;
  desc: (row: unknown) => string;
  ts: (row: unknown) => string;
};

export type InventoryCategoryDef = {
  key: InventoryCategoryKey;
  label: string;
  fetcherName: InventoryCategoryFetcherName;
  columns: InventoryColumns;
};

function r(row: unknown): Record<string, unknown> {
  return row as Record<string, unknown>;
}

function str(v: unknown): string {
  return v !== null && v !== undefined ? String(v) : "";
}

/** Shorten a UUID-like string to 8 chars + ellipsis. */
function shortId(v: unknown): string {
  const s = str(v);
  return s.length > 8 ? s.slice(0, 8) + "…" : s;
}

/** Format an ISO timestamp as "YYYY-MM-DD HH:MM". Falls back to the raw
 *  string when the input does not match the ISO pattern. */
export function formatTs(v: unknown): string {
  const s = str(v);
  if (!s) {
    return "";
  }
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s);
  return m ? `${m[1]} ${m[2]}` : s;
}

/**
 * Re-sort an org-units list into DFS order (root → children → grandchildren)
 * and stamp each row with a synthetic `_depth` (0-based). The `_` prefix
 * keeps the field out of drill-down detail panels (those filter `_*`).
 *
 * Orphans (parent_id points to an id that's not in the list) are treated as
 * roots so nothing gets silently dropped.
 */
export function flattenOrgUnitsTree(items: unknown[]): unknown[] {
  const rows = items.map((i) => ({ ...(i as Record<string, unknown>) }));
  const byParent = new Map<string | null, Record<string, unknown>[]>();
  const ids = new Set<string>();
  for (const row of rows) {
    ids.add(str(row["id"]));
  }
  for (const row of rows) {
    const rawParent = row["parent_id"];
    const parent = typeof rawParent === "string" && ids.has(rawParent) ? rawParent : null;
    const bucket = byParent.get(parent) ?? [];
    bucket.push(row);
    byParent.set(parent, bucket);
  }
  for (const bucket of byParent.values()) {
    bucket.sort((a, b) => str(a["name"]).localeCompare(str(b["name"])));
  }
  const out: Record<string, unknown>[] = [];
  function walk(parent: string | null, depth: number): void {
    const bucket = byParent.get(parent) ?? [];
    for (const row of bucket) {
      row["_depth"] = depth;
      out.push(row);
      walk(str(row["id"]), depth + 1);
    }
  }
  walk(null, 0);
  return out;
}

export const INVENTORY_CATEGORIES: InventoryCategoryDef[] = [
  {
    key: "customers",
    label: "Customers",
    fetcherName: "fetchCustomers",
    columns: {
      id: (row) => str(r(row)["id"]),
      name: (row) => str(r(row)["external_id"]),
      desc: (row) => str(r(row)["plan_tier"] ?? r(row)["tenant_role"] ?? ""),
      ts: (row) => formatTs(r(row)["updated_at"]),
    },
  },
  {
    key: "principals",
    label: "Principals",
    fetcherName: "fetchPrincipals",
    columns: {
      id: (row) => str(r(row)["id"]),
      name: (row) => str(r(row)["external_id"]),
      desc: (row) => {
        const kind = str(r(row)["kind"]);
        const status = str(r(row)["status"]);
        const locked = r(row)["is_locked"] === true ? " [locked]" : "";
        return `${kind} / ${status}${locked}`;
      },
      ts: (row) => formatTs(r(row)["updated_at"]),
    },
  },
  {
    key: "persons",
    label: "Persons",
    fetcherName: "fetchPersons",
    columns: {
      id: (row) => str(r(row)["id"]),
      name: (row) => str(r(row)["external_id"]),
      desc: (row) => str(r(row)["full_name"]),
      ts: (row) => formatTs(r(row)["updated_at"]),
    },
  },
  {
    key: "workloads",
    label: "Workloads",
    fetcherName: "fetchWorkloads",
    columns: {
      id: (row) => str(r(row)["id"]),
      name: (row) => str(r(row)["name"] ?? r(row)["external_id"]),
      desc: (row) => {
        const owner = r(row)["owner_employment_id"] != null
          ? `owner:${shortId(r(row)["owner_employment_id"])}`
          : "owner:—";
        const app = r(row)["application_id"] != null
          ? ` · app:${shortId(r(row)["application_id"])}`
          : "";
        return owner + app;
      },
      ts: (row) => formatTs(r(row)["updated_at"]),
    },
  },
  {
    key: "orgUnits",
    label: "Org Units",
    fetcherName: "fetchOrgUnits",
    columns: {
      id: (row) => str(r(row)["id"]),
      name: (row) => {
        const depth = typeof r(row)["_depth"] === "number" ? (r(row)["_depth"] as number) : 0;
        const name = str(r(row)["name"]);
        if (depth <= 0) {
          return name;
        }
        // HTML collapses runs of normal spaces, so the indent uses
        // non-breaking spaces. Four nbsp per level, then a guide arrow.
        return "    ".repeat(depth - 1) + "└─ " + name;
      },
      desc: (row) => {
        const ext = str(r(row)["external_id"]);
        const scope = r(row)["is_internal"] === true ? "internal" : "external";
        return `${ext} · ${scope}`;
      },
      ts: (row) => str(r(row)["updated_at"]),
    },
  },
  {
    key: "employeeRecords",
    label: "Employee Records",
    fetcherName: "fetchEmployeeRecords",
    columns: {
      id: (row) => str(r(row)["id"]),
      name: (row) => str(r(row)["external_id"]),
      desc: (row) => `app:${shortId(r(row)["application_id"])}`,
      ts: (row) => str(r(row)["updated_at"]),
    },
  },
];

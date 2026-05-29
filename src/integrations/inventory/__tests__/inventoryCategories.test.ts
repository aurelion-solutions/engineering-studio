import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { INVENTORY_CATEGORIES, flattenOrgUnitsTree } from "../inventoryCategories";

describe("INVENTORY_CATEGORIES", () => {
  it("has exactly 6 unique keys", () => {
    assert.equal(INVENTORY_CATEGORIES.length, 6);
    const keys = INVENTORY_CATEGORIES.map((c) => c.key);
    const unique = new Set(keys);
    assert.equal(unique.size, 6, "All keys must be unique");
  });

  it("contains the live inventory keys backed by aurelion-backplane", () => {
    const keys = INVENTORY_CATEGORIES.map((c) => c.key);
    assert.deepEqual(keys, [
      "customers",
      "principals",
      "persons",
      "workloads",
      "orgUnits",
      "employeeRecords",
    ]);
  });

  it("does not contain retired Python-kernel categories", () => {
    const keys = INVENTORY_CATEGORIES.map((c) => c.key);
    for (const dead of [
      "subjects",
      "employees",
      "employments",
      "nhi",
      "accountState",
      "accessState",
      "resources",
      "artifactBindings",
      "initiatives",
      "ownershipAssignments",
      "accessUsageFacts",
      "threatFacts",
    ]) {
      assert.ok(!keys.includes(dead as never), `${dead} must be removed`);
    }
  });

  it("every category has a non-empty fetcherName", () => {
    for (const cat of INVENTORY_CATEGORIES) {
      assert.ok(
        typeof cat.fetcherName === "string" && cat.fetcherName.length > 0,
        `Category ${cat.key} must have a non-empty fetcherName`,
      );
    }
  });

  it("category columns.name returns string for a sample row", () => {
    const sampleRow = {
      id: "id-001",
      external_id: "ext-001",
      full_name: "Sample Name",
      name: "Sample",
      code: "active",
      person_id: "person-001",
      kind: "employment",
      status: "active",
      is_locked: false,
      is_internal: false,
      start_date: "2024-01-01",
      end_date: null,
      owner_employment_id: "emp-001",
      application_id: "app-001",
      plan_tier: "pro",
      tenant_role: "owner",
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-06-01T00:00:00Z",
    };
    for (const cat of INVENTORY_CATEGORIES) {
      let name = "";
      try {
        name = cat.columns.name(sampleRow);
      } catch {
        assert.fail(`Category ${cat.key} columns.name threw on sample row`);
      }
      assert.ok(
        typeof name === "string",
        `Category ${cat.key} columns.name should return a string`,
      );
    }
  });

  it("principals desc surfaces kind, status and lock flag", () => {
    const cat = INVENTORY_CATEGORIES.find((c) => c.key === "principals");
    assert.ok(cat !== undefined);
    const open = cat.columns.desc({ kind: "employment", status: "active", is_locked: false });
    assert.equal(open, "employment / active");
    const locked = cat.columns.desc({ kind: "workload", status: "expired", is_locked: true });
    assert.equal(locked, "workload / expired [locked]");
  });

  it("orgUnits name indents children by _depth with nbsp", () => {
    const cat = INVENTORY_CATEGORIES.find((c) => c.key === "orgUnits");
    assert.ok(cat !== undefined);
    const NBSP = " ";
    const indent = (n: number): string => NBSP.repeat(4 * n);
    assert.equal(cat.columns.name({ name: "Root",          _depth: 0 }), "Root");
    assert.equal(cat.columns.name({ name: "R&D",           _depth: 1 }), indent(0) + "└─ R&D");
    assert.equal(cat.columns.name({ name: "Dev Product X", _depth: 2 }), indent(1) + "└─ Dev Product X");
    assert.equal(cat.columns.name({ name: "Frontend",      _depth: 3 }), indent(2) + "└─ Frontend");
  });

  it("flattenOrgUnitsTree produces DFS order and stamps _depth", () => {
    const root  = { id: "1", name: "Root",     parent_id: null };
    const a     = { id: "2", name: "Alpha",    parent_id: "1" };
    const b     = { id: "3", name: "Beta",     parent_id: "1" };
    const a1    = { id: "4", name: "Alpha-1",  parent_id: "2" };
    const a2    = { id: "5", name: "Alpha-2",  parent_id: "2" };
    const orphan = { id: "9", name: "Orphan",  parent_id: "missing-id" };

    const out = flattenOrgUnitsTree([b, a2, a, root, a1, orphan]) as Array<Record<string, unknown>>;

    assert.deepEqual(
      out.map((row) => row["name"]),
      ["Orphan", "Root", "Alpha", "Alpha-1", "Alpha-2", "Beta"],
    );
    assert.deepEqual(
      out.map((row) => row["_depth"]),
      [0, 0, 1, 2, 2, 1],
    );
  });

  it("orgUnits desc tags internal vs external", () => {
    const cat = INVENTORY_CATEGORIES.find((c) => c.key === "orgUnits");
    assert.ok(cat !== undefined);
    assert.equal(
      cat.columns.desc({ external_id: "ou-eng", is_internal: true }),
      "ou-eng · internal",
    );
    assert.equal(
      cat.columns.desc({ external_id: "ou-bh", is_internal: false }),
      "ou-bh · external",
    );
  });
});

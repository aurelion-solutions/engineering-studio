import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { ApplicationFromApi, ConnectorInstanceFromApi } from "../../../api/types"
import {
  applicationColumns,
  applicationTitle,
  buildApplicationBody,
  buildApplicationHeader,
  buildApplicationRows,
  buildConnectorSection,
  buildEditConfig,
} from "../applicationRenderer"

const fakeApp: ApplicationFromApi = {
  id: "app-1",
  name: "Billing",
  code: "billing",
  config: {},
  required_connector_tags: ["prod"],
  is_active: true,
  object_id: null,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-06-01T00:00:00Z",
}

const fakeConnector: ConnectorInstanceFromApi = {
  id: "ci-1",
  instance_id: "inst-abc",
  kind: "vcenter",
  software: "1.0.0",
  tags: ["prod"],
  operations: [],
  every_instance: false,
  target: [],
  is_online: true,
  last_seen_at: "2024-06-01T12:00:00Z",
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-06-01T00:00:00Z",
}

describe("buildApplicationRows", () => {
  it("returns no rows — application uses a custom header/body layout", () => {
    const rows = buildApplicationRows({
      app: fakeApp,
      connectors: [fakeConnector],
    })
    assert.equal(rows.length, 0)
  })
})

describe("buildConnectorSection", () => {
  it("returns connector rows when connectors are present", () => {
    const section = buildConnectorSection([fakeConnector])
    const connRow = section.rows.find((r) => r.id === "connector-ci-1")
    assert.ok(connRow !== undefined, "Should have a connector row")
  })

  it("includes no-connectors placeholder when connectors list is empty", () => {
    const section = buildConnectorSection([])
    const noConn = section.rows.find((r) => r.id === "no-connectors")
    assert.ok(noConn !== undefined, "Should have no-connectors placeholder row")
  })
})

describe("applicationColumns", () => {
  it("returns 2 column headers", () => {
    assert.equal(applicationColumns().length, 2)
  })
})

describe("applicationTitle", () => {
  it("uses appName from context", () => {
    const title = applicationTitle({
      kind: "application",
      ctxKey: "app-1",
      appId: "app-1",
      appName: "Billing",
    })
    assert.ok(title.includes("Billing"), "Title should include app name")
  })
})

describe("edit config", () => {
  it("buildEditConfig carries currentValues for the tags input", () => {
    const cfg = buildEditConfig({
      ...fakeApp,
      required_connector_tags: ["dev", "aws"],
    })
    const tagsField = cfg.fields.find((f) => f.rowId === "kv-required_tags")
    assert.ok(tagsField)
    assert.equal(tagsField!.inputKind, "tags")
    assert.deepEqual(tagsField!.currentValues, ["dev", "aws"])
  })

  it("buildEditConfig no longer carries name / is_active — those live in the header", () => {
    const cfg = buildEditConfig(fakeApp)
    const fieldIds = cfg.fields.map((f) => f.rowId)
    assert.ok(!fieldIds.includes("kv-name"), "name must not be in editConfig")
    assert.ok(!fieldIds.includes("kv-is_active"), "is_active must not be in editConfig")
  })
})

describe("buildApplicationHeader", () => {
  it("returns appId, name, code, isActive", () => {
    const header = buildApplicationHeader({
      ...fakeApp,
      name: "Billing",
      code: "billing",
      is_active: false,
    })
    assert.deepEqual(header, {
      appId: fakeApp.id,
      name: "Billing",
      code: "billing",
      isActive: false,
    })
  })
})

describe("buildApplicationBody", () => {
  it("returns tag row id, current values, and formatted dates", () => {
    const body = buildApplicationBody({
      ...fakeApp,
      required_connector_tags: ["dev", "billing"],
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-06-01T12:34:56Z",
    })
    assert.equal(body.tags.rowId, "kv-required_tags")
    assert.deepEqual(body.tags.values, ["dev", "billing"])
    assert.ok(body.dates.createdAt.includes("2024-01-01"))
    assert.ok(body.dates.updatedAt.includes("2024-06-01"))
  })

  it("handles empty tag set", () => {
    const body = buildApplicationBody({
      ...fakeApp,
      required_connector_tags: [],
    })
    assert.deepEqual(body.tags.values, [])
  })
})

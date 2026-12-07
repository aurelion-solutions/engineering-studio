import * as assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { ConnectorInstanceFromApi } from "../../../api/types"
import { connectorIconColor, connectorTooltip, parseTags } from "../connectorView"

function makeInstance(overrides: Partial<ConnectorInstanceFromApi> = {}): ConnectorInstanceFromApi {
  return {
    id: "row-1",
    instance_id: "vcenter.lab",
    kind: "vcenter",
    software: "1.0.0",
    tags: [],
    operations: [],
    every_instance: false,
    target: [],
    is_online: true,
    last_seen_at: "2026-12-01T10:00:00Z",
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-01T09:00:00Z",
    ...overrides,
  }
}

describe("connectorIconColor", () => {
  it("is green online and dimmed offline", () => {
    assert.equal(connectorIconColor({ is_online: true }), "charts.green")
    assert.equal(connectorIconColor({ is_online: false }), "disabledForeground")
  })
})

describe("connectorTooltip", () => {
  it("says never for a connector that has not sent a heartbeat yet", () => {
    const tip = connectorTooltip(makeInstance({ is_online: false, last_seen_at: null }))
    assert.match(tip, /Offline · last seen never/)
  })
})

describe("parseTags", () => {
  it("splits on commas, trims, drops empties and repeats", () => {
    assert.deepEqual(parseTags(" site:msk, prod ,, site:msk,"), ["site:msk", "prod"])
  })

  it("reads an empty input as no tags", () => {
    assert.deepEqual(parseTags("   "), [])
  })
})

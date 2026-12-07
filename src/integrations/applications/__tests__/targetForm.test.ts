import * as assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildTargetBlock, initialText, parseOpenInput, type TargetFieldView } from "../targetForm"

function field(overrides: Partial<TargetFieldView>): TargetFieldView {
  return { name: "f", type: "string", secret: false, required: false, set: false, ...overrides }
}

describe("parseOpenInput", () => {
  it("clears an optional field left empty and refuses an empty required one", () => {
    assert.deepEqual(parseOpenInput(field({}), "  "), { ok: true, value: undefined })
    assert.equal(parseOpenInput(field({ name: "username", required: true }), "").ok, false)
  })

  it("takes a whole number for an integer and refuses anything else", () => {
    assert.deepEqual(parseOpenInput(field({ type: "integer" }), " 22 "), { ok: true, value: 22 })
    assert.equal(parseOpenInput(field({ type: "integer" }), "22.5").ok, false)
    assert.equal(parseOpenInput(field({ type: "integer" }), "ssh").ok, false)
  })

  it("offers a list back in the form it is typed", () => {
    const hosts = field({ type: "list", set: true, value: ["10.0.0.5", "10.0.0.6"] })
    assert.equal(initialText(hosts), "10.0.0.5, 10.0.0.6")
    assert.deepEqual(parseOpenInput(hosts, "10.0.0.5, ,10.0.0.6,"), {
      ok: true,
      value: hosts.value,
    })
  })
})

describe("buildTargetBlock", () => {
  const linux = [
    field({ name: "hosts", type: "list", required: true }),
    field({ name: "port", type: "integer" }),
    field({ name: "insecure", type: "boolean" }),
    field({ name: "key", secret: true, set: true }),
    field({ name: "password", secret: true, set: true }),
  ]

  it("keeps a secret left empty, clears one marked to clear, and leaves out empty open fields", () => {
    const built = buildTargetBlock(linux, {
      hosts: { text: "10.0.0.5" },
      port: { text: "" },
      insecure: { checked: false },
      key: { text: "" },
      password: { clear: true },
    })
    assert.deepEqual(built, { ok: true, block: { hosts: ["10.0.0.5"], password: null } })
  })

  it("sends a secret that was typed, even over a clear mark", () => {
    const built = buildTargetBlock(linux, {
      hosts: { text: "h" },
      key: { text: "NEW", clear: true },
    })
    assert.deepEqual(built, { ok: true, block: { hosts: ["h"], key: "NEW" } })
  })

  it("reports every field's problem at once", () => {
    const fields = [
      field({ name: "hosts", type: "list", required: true }),
      field({ name: "port", type: "integer" }),
      field({ name: "token", secret: true, required: true, set: false }),
      field({ name: "password", secret: true, required: true, set: true }),
    ]
    const built = buildTargetBlock(fields, { port: { text: "ssh" }, password: { clear: true } })
    assert.equal(built.ok, false)
    assert.deepEqual(Object.keys(built.ok ? {} : built.errors).sort(), [
      "hosts",
      "password",
      "port",
      "token",
    ])
  })

  it("sends false for a required boolean left unticked", () => {
    const built = buildTargetBlock([field({ name: "tls", type: "boolean", required: true })], {})
    assert.deepEqual(built, { ok: true, block: { tls: false } })
  })
})

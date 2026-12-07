import * as assert from "node:assert/strict"
import { describe, it } from "node:test"
import { codeProblem, nameProblem, suggestCode } from "../newApplication"

describe("suggestCode", () => {
  it("offers a code the backplane accepts for an ordinary name", () => {
    assert.equal(suggestCode("Microsoft AD"), "microsoft-ad")
    assert.equal(suggestCode("  1C: Зарплата и кадры "), "1c")
    assert.equal(codeProblem(suggestCode("Microsoft AD")), null)
  })
})

describe("codeProblem", () => {
  it("refuses what the backplane refuses", () => {
    assert.notEqual(codeProblem(""), null)
    assert.notEqual(codeProblem("-ad"), null)
    assert.notEqual(codeProblem("Microsoft"), null)
    assert.notEqual(codeProblem("a".repeat(65)), null)
  })
})

describe("nameProblem", () => {
  it("refuses a blank name", () => {
    assert.notEqual(nameProblem("   "), null)
    assert.equal(nameProblem("Jira"), null)
  })
})

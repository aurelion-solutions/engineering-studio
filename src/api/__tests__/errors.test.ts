/**
 * What a person sees when a backplane call fails: one short sentence,
 * never the raw backend text (that goes to the log).
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { BackplaneHttpError, BackplaneUnreachableError, describeFailure } from "../errors"

describe("describeFailure", () => {
  it("says the backplane is unreachable on a network failure", () => {
    const text = describeFailure(new BackplaneUnreachableError(new TypeError("fetch failed")))
    assert.equal(text, "Couldn't reach the backplane.")
  })

  it("hides the body of a 5xx response", () => {
    const raw =
      'Applications request failed (500): {"detail":"dial tcp [::1]:5432: connect refused"}'
    const text = describeFailure(new BackplaneHttpError(500, raw))
    assert.doesNotMatch(text, /5432|dial tcp|500/)
    assert.match(text, /log/)
  })

  it("shows the backend detail of a 4xx response", () => {
    const raw = 'Application not created (409): {"detail":"application code already exists"}'
    assert.equal(
      describeFailure(new BackplaneHttpError(409, raw)),
      "application code already exists",
    )
  })

  it("shows a detail the client already extracted", () => {
    const raw = "Tags not saved (400): tags must be strings"
    assert.equal(describeFailure(new BackplaneHttpError(400, raw)), "tags must be strings")
  })

  it("hides a 4xx body that is not a detail sentence", () => {
    const raw = 'Customers request failed (422): {"errors":[{"loc":"name"}]}'
    const text = describeFailure(new BackplaneHttpError(422, raw))
    assert.doesNotMatch(text, /errors|loc/)
  })

  it("hides the text of an unexpected local error", () => {
    const text = describeFailure(new Error("Cannot read properties of undefined (reading 'id')"))
    assert.doesNotMatch(text, /undefined|properties/)
  })
})

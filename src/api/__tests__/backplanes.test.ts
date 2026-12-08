import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { resolveBackplanes } from "../backplanes"
import { BackplaneSettingsError } from "../errors"

const two = {
  local: { url: "http://localhost:8000" },
  lima: { url: "https://backplane.aurelion.test/" },
}

describe("the backplane setting", () => {
  it("gives the one current_backplane names, out of several, without a trailing slash", () => {
    const { current, all } = resolveBackplanes({ current_backplane: "lima", backplanes: two })
    assert.deepEqual(current, { name: "lima", url: "https://backplane.aurelion.test" })
    assert.deepEqual(
      all.map((b) => b.name),
      ["local", "lima"],
    )
  })

  it("refuses a current_backplane that names none of them, saying which there are", () => {
    assert.throws(
      () => resolveBackplanes({ current_backplane: "prod", backplanes: two }),
      (e: unknown) =>
        e instanceof BackplaneSettingsError &&
        /current_backplane: 'prod' is not among the backplanes: local, lima/.test(e.message),
    )
  })

  it("refuses a backplane that does not fit, though it is not the one in use", () => {
    assert.throws(
      () =>
        resolveBackplanes({
          current_backplane: "local",
          backplanes: { ...two, lima: { url: "backplane.aurelion.test" } },
        }),
      (e: unknown) =>
        e instanceof BackplaneSettingsError && /backplanes\.lima\.url/.test(e.message),
    )
  })

  it("refuses a setting with no backplanes at all", () => {
    assert.throws(
      () => resolveBackplanes({ current_backplane: "local", backplanes: {} }),
      BackplaneSettingsError,
    )
  })
})

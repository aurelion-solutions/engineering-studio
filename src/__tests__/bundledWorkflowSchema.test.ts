/**
 * The schema shipped with the extension: what checks a workflow's file
 * until the backplane's own is fetched.
 */
import * as assert from "node:assert/strict"
import * as fs from "node:fs"
import * as path from "node:path"
import { describe, it } from "node:test"

// __dirname at runtime = <extension-root>/out/__tests__
const ROOT = path.resolve(__dirname, "..", "..")
const BACKPLANE_SCHEMA = path.resolve(
  ROOT,
  "../aurelion-backplane/internal/core/workflows/schema.json",
)

type Schema = Record<string, unknown> & { $defs: Record<string, unknown> }
type Manifest = {
  extensionDependencies: string[]
  contributes: { yamlValidation: Array<{ fileMatch: string[]; url: string }> }
}

function read<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T
}

const manifest = read<Manifest>(path.join(ROOT, "package.json"))
const [validation] = manifest.contributes.yamlValidation

/** The grammar of a file, without the actions, which differ by installation. */
function grammar({ $defs, ...schema }: Schema): unknown {
  const { action_args: _args, action_results: _results, ...defs } = $defs
  return { ...schema, $defs: defs }
}

describe("bundled workflow schema", () => {
  it("is the one the manifest applies to the files the backplane reads", () => {
    assert.deepEqual(validation.fileMatch, ["**/workflows/*.yaml", "!**/.github/workflows/*.yaml"])
    assert.ok(fs.existsSync(path.join(ROOT, validation.url)), `no file at ${validation.url}`)
    assert.ok(manifest.extensionDependencies.includes("redhat.vscode-yaml"))
  })

  it("has the grammar of the backplane beside this checkout", (t) => {
    if (!fs.existsSync(BACKPLANE_SCHEMA)) {
      t.skip("no backplane checkout beside this one")
      return
    }
    assert.deepEqual(
      grammar(read<Schema>(path.join(ROOT, validation.url))),
      grammar(read<Schema>(BACKPLANE_SCHEMA)),
    )
  })
})

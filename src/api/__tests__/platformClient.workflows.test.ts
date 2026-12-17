/**
 * Tests for the workflows part of platformClient.
 * Uses Module._load to stub vscode; stubs global fetch per test.
 */

import assert from "node:assert/strict"
import * as path from "node:path"
import { afterEach, beforeEach, describe, it } from "node:test"

// ─── Module load intercept ─────────────────────────────────────────────────────

const NodeModule = require("node:module") as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown
}
type LoadFn = (request: string, parent: unknown, isMain: boolean) => unknown

const vscodeMock = {
  workspace: {
    getConfiguration: () => ({
      get: (_key: string, defaultValue: unknown) => defaultValue,
    }),
  },
}

let originalLoad: LoadFn | undefined

function installVscodeMock(): void {
  originalLoad = NodeModule._load
  NodeModule._load = (request: string, parent: unknown, isMain: boolean): unknown => {
    if (request === "vscode") {
      return vscodeMock
    }
    return originalLoad!(request, parent, isMain)
  }
}

function uninstallVscodeMock(): void {
  if (originalLoad !== undefined) {
    NodeModule._load = originalLoad
    originalLoad = undefined
  }
}

// ─── Module paths ──────────────────────────────────────────────────────────────

const CLIENT_PATH = path.resolve(__dirname, "..", "platformClient.js")
const SSE_PARSER_PATH = path.resolve(__dirname, "..", "sseParser.js")

type RequireWithCache = typeof require & { cache: Record<string, unknown> }

function clearModuleCache(): void {
  const cache = (require as unknown as RequireWithCache).cache
  delete cache[CLIENT_PATH]
  delete cache[SSE_PARSER_PATH]
}

type Client = typeof import("../platformClient")

// ─── Fetch stub ────────────────────────────────────────────────────────────────

type FetchFn = typeof globalThis.fetch
let originalFetch: FetchFn | undefined

function stubFetch(fn: FetchFn): void {
  originalFetch = globalThis.fetch
  globalThis.fetch = fn
}

function restoreFetch(): void {
  if (originalFetch !== undefined) {
    globalThis.fetch = originalFetch
    originalFetch = undefined
  }
}

// ─── Tests ─────────────────────────────────────────────────────────────────────

describe("workflows client", () => {
  let asked: Array<{ method: string; path: string; body: unknown }> = []
  let client: Client

  /** Answers every request the same; keeps what was asked. */
  function answer(status: number, body?: unknown): void {
    stubFetch(async (input, init) => {
      const url = new URL(String(input))
      asked.push({
        method: init?.method ?? "GET",
        path: url.pathname + url.search,
        body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      })
      return new Response(body === undefined ? null : JSON.stringify(body), { status })
    })
  }

  beforeEach(() => {
    asked = []
    installVscodeMock()
    clearModuleCache()
    client = require(CLIENT_PATH) as Client
  })
  afterEach(() => {
    restoreFetch()
    uninstallVscodeMock()
    clearModuleCache()
  })

  it("asks for the page of runs after the one given", async () => {
    answer(200, { items: [], total: 0, next: "" })
    await client.fetchWorkflowRuns({
      workflow: "smoke.echo",
      status: "failed",
      limit: 20,
      before: "r-1",
    })
    assert.equal(
      asked[0].path,
      "/api/v0/workflow-runs?limit=20&status=failed&workflow=smoke.echo&before=r-1",
    )
  })

  it("sends a decision to the step with who decides, and takes an answer with no body", async () => {
    answer(204)
    await client.decideWorkflowStep("s-1", false, "ann")
    assert.deepEqual(asked, [
      {
        method: "POST",
        path: "/api/v0/workflow-steps/s-1/decision",
        body: { approved: false, by: "ann" },
      },
    ])
  })

  it("cancels and runs again by the run's id, with who asks", async () => {
    answer(200, { id: "r-2" })
    await client.cancelWorkflowRun("r-1", "ann")
    await client.runWorkflowAgain("r-1", "ann")
    assert.deepEqual(
      asked.map((a) => [a.path, a.body]),
      [
        ["/api/v0/workflow-runs/r-1/cancel", { by: "ann" }],
        ["/api/v0/workflow-runs/r-1/again", { by: "ann" }],
      ],
    )
  })

  it("keeps the backplane's sentence when a run does not start", async () => {
    answer(422, { detail: "the workflow cannot be run: there is no action a.b" })
    await assert.rejects(
      () => client.triggerWorkflowRun("broken", { args: {}, by: "ann" }),
      (err: unknown) => {
        assert.ok(err instanceof client.TriggerWorkflowRunError)
        assert.equal(err.status, 422)
        assert.equal(err.detail, "the workflow cannot be run: there is no action a.b")
        return true
      },
    )
  })
})

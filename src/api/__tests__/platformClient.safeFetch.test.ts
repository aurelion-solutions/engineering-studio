/**
 * Behavioural contract of the safeFetch wrapper in platformClient:
 *  - native TCP / DNS / TLS failure → BackplaneUnreachableError
 *  - AbortError                     → re-thrown unchanged
 *  - HTTP 4xx / 5xx                 → not raised here at all; the
 *                                     per-fetcher handlers convert
 *                                     `!res.ok` into their own Error
 */

import assert from "node:assert/strict"
import * as path from "node:path"
import { afterEach, beforeEach, describe, it } from "node:test"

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

const CLIENT_PATH = path.resolve(__dirname, "..", "platformClient.js")
type RequireWithCache = typeof require & { cache: Record<string, unknown> }

function clearModuleCache(): void {
  const cache = (require as unknown as RequireWithCache).cache
  delete cache[CLIENT_PATH]
}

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

type Module = {
  BackplaneUnreachableError: new (cause: unknown) => Error & { cause: unknown }
  fetchApplications: () => Promise<unknown>
  fetchWorkflowSchema: (signal?: AbortSignal) => Promise<unknown>
}

describe("safeFetch wrapper", () => {
  beforeEach(() => {
    installVscodeMock()
  })
  afterEach(() => {
    restoreFetch()
    uninstallVscodeMock()
    clearModuleCache()
  })

  it("network failure becomes BackplaneUnreachableError", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed")
    })

    clearModuleCache()
    const { fetchApplications, BackplaneUnreachableError } = require(CLIENT_PATH) as Module

    await assert.rejects(
      () => fetchApplications(),
      (err: unknown) => {
        assert.ok(err instanceof BackplaneUnreachableError)
        assert.equal((err as Error).name, "BackplaneUnreachableError")
        return true
      },
    )
  })

  it("HTTP 404 stays as plain Error — never BackplaneUnreachableError", async () => {
    stubFetch(async () => new Response("not found", { status: 404 }))

    clearModuleCache()
    const { fetchApplications, BackplaneUnreachableError } = require(CLIENT_PATH) as Module

    await assert.rejects(
      () => fetchApplications(),
      (err: unknown) => {
        assert.ok(err instanceof Error)
        assert.ok(
          !(err instanceof BackplaneUnreachableError),
          "HTTP errors must NOT raise the global-unreachable badge",
        )
        assert.ok(err.message.includes("404"))
        return true
      },
    )
  })

  it("network failure flips the reachability monitor to unreachable", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed")
    })

    clearModuleCache()
    const { fetchApplications } = require(CLIENT_PATH) as Module
    const RA_PATH = path.resolve(__dirname, "..", "reachability.js")
    const { backplaneReachability } = require(RA_PATH) as {
      backplaneReachability: { current: string; resetForTests: () => void }
    }
    backplaneReachability.resetForTests()

    await fetchApplications().catch(() => undefined)

    assert.equal(backplaneReachability.current, "unreachable")
  })

  it("successful HTTP response flips the reachability monitor to reachable, even for 5xx", async () => {
    stubFetch(async () => new Response("nope", { status: 500 }))

    clearModuleCache()
    const { fetchApplications } = require(CLIENT_PATH) as Module
    const RA_PATH = path.resolve(__dirname, "..", "reachability.js")
    const { backplaneReachability } = require(RA_PATH) as {
      backplaneReachability: { current: string; resetForTests: () => void }
    }
    backplaneReachability.resetForTests()

    await fetchApplications().catch(() => undefined)

    // 500 means the port answered — backplane is reachable, just the
    // route returned an error.
    assert.equal(backplaneReachability.current, "reachable")
  })

  it("AbortError passes through unchanged", async () => {
    stubFetch(async (_input, init) => {
      const signal = (init as RequestInit | undefined)?.signal
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError")
      }
      return new Response("{}", { status: 200 })
    })

    clearModuleCache()
    const { fetchWorkflowSchema, BackplaneUnreachableError } = require(CLIENT_PATH) as Module

    const ctrl = new AbortController()
    ctrl.abort()

    await assert.rejects(
      () => fetchWorkflowSchema(ctrl.signal),
      (err: unknown) => {
        assert.ok(err instanceof Error)
        assert.equal((err as Error).name, "AbortError")
        assert.ok(!(err instanceof BackplaneUnreachableError))
        return true
      },
    )
  })
})

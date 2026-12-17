/**
 * TriggerRunPanelController tests.
 * Uses Module._load to inject vscode + api stubs before requiring the module.
 *
 * Guardian Optional #1: verifies args payload never appears in logged output.
 */

import assert from "node:assert/strict"
import * as path from "node:path"
import { afterEach, beforeEach, describe, it } from "node:test"

// ─── Module load intercept ─────────────────────────────────────────────────────

const NodeModule = require("node:module") as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown
}
type LoadFn = (request: string, parent: unknown, isMain: boolean) => unknown
let originalLoad: LoadFn | undefined

// ─── Panel tracking ───────────────────────────────────────────────────────────

let createPanelCount = 0
let revealCount = 0
let disposeCount = 0
let postedMessages: unknown[] = []
let executedCommands: string[] = []

type FakePanel = {
  webview: {
    html: string
    cspSource: string
    asWebviewUri: (u: unknown) => { toString: () => string }
    onDidReceiveMessage: (cb: (msg: unknown) => void) => { dispose: () => void }
    postMessage: (msg: unknown) => Promise<boolean>
  }
  reveal: () => void
  dispose: () => void
  onDidDispose: (cb: () => void) => { dispose: () => void }
  _fireDispose: () => void
  _fireMessage: (msg: unknown) => void
}

function makeFakePanel(): FakePanel {
  let disposeCallback: (() => void) | undefined
  let messageCallback: ((msg: unknown) => void) | undefined

  return {
    webview: {
      html: "",
      cspSource: "vscode-resource:",
      asWebviewUri: (_u: unknown) => ({
        toString: () => "vscode-resource://media/trigger-run-webview.js",
      }),
      onDidReceiveMessage: (cb: (msg: unknown) => void) => {
        messageCallback = cb
        return { dispose: () => {} }
      },
      postMessage: async (msg: unknown) => {
        postedMessages.push(msg)
        return true
      },
    },
    reveal: () => {
      revealCount++
    },
    dispose: () => {
      disposeCount++
      disposeCallback?.()
    },
    onDidDispose: (cb: () => void) => {
      disposeCallback = cb
      return { dispose: () => {} }
    },
    _fireDispose: () => {
      disposeCallback?.()
    },
    _fireMessage: (msg: unknown) => {
      messageCallback?.(msg)
    },
  }
}

let currentFakePanel: FakePanel | undefined

// ─── Channel tracking ─────────────────────────────────────────────────────────

let loggedInfoArgs: unknown[][] = []
let loggedErrorArgs: unknown[][] = []

function makeChannel() {
  return {
    info: (...args: unknown[]) => {
      loggedInfoArgs.push(args)
    },
    error: (...args: unknown[]) => {
      loggedErrorArgs.push(args)
    },
    warn: (..._args: unknown[]) => {},
  }
}

// ─── API stubs ────────────────────────────────────────────────────────────────

type FetchWorkflowsFn = () => Promise<{ name: string; problem: string }[]>
type TriggerWorkflowRunFn = (
  workflowName: string,
  req: { args: Record<string, unknown>; by: string },
) => Promise<{ id: string }>

let fetchWorkflowsStub: FetchWorkflowsFn = async () => [
  { name: "pipe-a", problem: "" },
  { name: "pipe-b", problem: "" },
  { name: "broken", problem: "not a workflow: it has no steps" },
]

let triggerWorkflowRunStub: TriggerWorkflowRunFn = async () => ({
  id: "run-001",
})

class TriggerWorkflowRunErrorStub extends Error {
  status: number
  detail: string
  constructor(status: number, detail: string) {
    super(`Trigger workflow run failed (${status}): ${detail}`)
    this.name = "TriggerWorkflowRunError"
    this.status = status
    this.detail = detail
  }
}

const platformClientStub = {
  fetchWorkflows: (...args: Parameters<FetchWorkflowsFn>) => fetchWorkflowsStub(...args),
  triggerWorkflowRun: (...args: Parameters<TriggerWorkflowRunFn>) =>
    triggerWorkflowRunStub(...args),
  TriggerWorkflowRunError: TriggerWorkflowRunErrorStub,
  getApiBaseUrl: () => "http://localhost:8000",
}

const triggerRunPanelHtmlStub = {
  renderTriggerRunPanelHtml: (_nonce: string, _cspSource: string, _scriptUri: string) =>
    "<html><body>stub-trigger</body></html>",
}

const vscodeMock = {
  window: {
    createWebviewPanel: (
      _viewType: string,
      _title: string,
      _column: number,
      _options: unknown,
    ): FakePanel => {
      createPanelCount++
      currentFakePanel = makeFakePanel()
      return currentFakePanel
    },
  },
  ViewColumn: { Beside: 2 },
  Uri: {
    joinPath: (..._parts: unknown[]) => ({
      toString: () => "vscode-resource://ext/media/trigger-run-webview.js",
    }),
  },
  commands: {
    executeCommand: (cmd: string) => {
      executedCommands.push(cmd)
      return Promise.resolve()
    },
  },
  workspace: {
    getConfiguration: () => ({
      get: (_key: string, defaultValue: unknown) => defaultValue,
    }),
  },
}

function installMocks(): void {
  originalLoad = NodeModule._load
  NodeModule._load = (request: string, parent: unknown, isMain: boolean): unknown => {
    if (request === "vscode") return vscodeMock
    if (
      typeof request === "string" &&
      (request.includes("platformClient") || request.endsWith("platformClient.js"))
    ) {
      return platformClientStub
    }
    if (
      typeof request === "string" &&
      (request.includes("triggerRunPanelHtml") || request.endsWith("triggerRunPanelHtml.js"))
    ) {
      return triggerRunPanelHtmlStub
    }
    return originalLoad!(request, parent, isMain)
  }
}

function uninstallMocks(): void {
  if (originalLoad !== undefined) {
    NodeModule._load = originalLoad
    originalLoad = undefined
  }
}

// ─── Module path helpers ───────────────────────────────────────────────────────

const CONTROLLER_PATH = path.resolve(__dirname, "..", "TriggerRunPanelController.js")
const HTML_PATH = path.resolve(__dirname, "..", "triggerRunPanelHtml.js")
const CLIENT_PATH = path.resolve(__dirname, "..", "..", "api", "platformClient.js")
const SSE_PARSER_PATH = path.resolve(__dirname, "..", "..", "api", "sseParser.js")
const TRIGGER_FORM_MODEL_PATH = path.resolve(
  __dirname,
  "..",
  "..",
  "integrations",
  "workflows",
  "triggerForm",
  "triggerFormModel.js",
)

type RequireWithCache = typeof require & { cache: Record<string, unknown> }

function clearModuleCache(): void {
  const cache = (require as unknown as RequireWithCache).cache
  delete cache[CONTROLLER_PATH]
  delete cache[HTML_PATH]
  delete cache[CLIENT_PATH]
  delete cache[SSE_PARSER_PATH]
  delete cache[TRIGGER_FORM_MODEL_PATH]
}

type FakeLogChannel = ReturnType<typeof makeChannel>

type ControllerModule = {
  TriggerRunPanelController: new (opts: {
    extensionChannel: FakeLogChannel
    extensionUri: unknown
    person: () => Promise<string>
  }) => {
    openOrReveal: () => void
    dispose: () => void
    notifyApiBaseChanged: () => void
    _handleMessage: (msg: unknown) => Promise<void>
  }
}

function makeExtensionUri(): unknown {
  return { toString: () => "vscode-resource://ext" }
}

// ─── Helper: wait for all pending microtasks ──────────────────────────────────

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

// ─── Tests ─────────────────────────────────────────────────────────────────────

describe("TriggerRunPanelController", () => {
  beforeEach(() => {
    createPanelCount = 0
    revealCount = 0
    disposeCount = 0
    postedMessages = []
    executedCommands = []
    loggedInfoArgs = []
    loggedErrorArgs = []
    currentFakePanel = undefined
    fetchWorkflowsStub = async () => [
      { name: "pipe-a", problem: "" },
      { name: "pipe-b", problem: "" },
      { name: "broken", problem: "not a workflow: it has no steps" },
    ]
    triggerWorkflowRunStub = async () => ({
      id: "run-001",
    })
    installMocks()
  })

  afterEach(() => {
    uninstallMocks()
    clearModuleCache()
  })

  it("openOrReveal() creates a panel exactly once", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()
    assert.equal(createPanelCount, 1)
    ctrl.dispose()
  })

  it("openOrReveal() second call reveals instead of creating a second panel", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()
    ctrl.openOrReveal()
    await flushMicrotasks()
    assert.equal(createPanelCount, 1)
    assert.equal(revealCount, 1)
    ctrl.dispose()
  })

  it("loadWorkflows message → posts {type:'workflows', names} with the names of those that can run", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()

    await ctrl._handleMessage({ type: "loadWorkflows" })
    await flushMicrotasks()

    const workflowsMsg = postedMessages.find(
      (m) =>
        typeof m === "object" && m !== null && (m as Record<string, unknown>).type === "workflows",
    )
    assert.ok(workflowsMsg !== undefined, "should post a 'workflows' message")
    const msg = workflowsMsg as Record<string, unknown>
    assert.deepEqual(msg.names, ["pipe-a", "pipe-b"])
    ctrl.dispose()
  })

  it("submit happy path → calls triggerWorkflowRun, executes refreshWorkflows, disposes panel", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const channel = makeChannel()
    const ctrl = new TriggerRunPanelController({
      extensionChannel: channel,
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()

    const args = { env: "prod" }
    await ctrl._handleMessage({ type: "submit", workflowName: "pipe-a", args })
    await flushMicrotasks()

    const okMsg = postedMessages.find(
      (m) =>
        typeof m === "object" && m !== null && (m as Record<string, unknown>).type === "submitOk",
    )
    assert.ok(okMsg !== undefined, "should post submitOk")
    assert.ok(
      executedCommands.includes("aurelion.refreshWorkflows"),
      "should execute refreshWorkflows",
    )
    // Panel should have been disposed (disposeCount >= 1 after ctrl.dispose in cleanup)
    assert.ok(disposeCount >= 1, "panel dispose should have been called")
  })

  it("submit happy path → args payload is NOT present in any logged output (PII guard)", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const channel = makeChannel()
    const ctrl = new TriggerRunPanelController({
      extensionChannel: channel,
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()

    const sensitiveArgs = { secret_token: "SUPER_SECRET_VALUE_XYZ" }
    await ctrl._handleMessage({
      type: "submit",
      workflowName: "pipe-a",
      args: sensitiveArgs,
    })
    await flushMicrotasks()

    // Check all logged info/error calls for the sensitive value
    const allLoggedText = [...loggedInfoArgs.flat(), ...loggedErrorArgs.flat()]
      .map(String)
      .join(" ")

    assert.ok(
      !allLoggedText.includes("SUPER_SECRET_VALUE_XYZ"),
      `args payload must not appear in logs, but found in: "${allLoggedText}"`,
    )
    ctrl.dispose()
  })

  it("submit with server 422 → posts submitError with detail, does NOT dispose, does NOT call refresh", async () => {
    clearModuleCache()
    triggerWorkflowRunStub = async () => {
      throw new TriggerWorkflowRunErrorStub(422, "workflow 'pipe-a' validation error")
    }
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()
    const initialDisposeCount = disposeCount

    await ctrl._handleMessage({
      type: "submit",
      workflowName: "pipe-a",
      args: {},
    })
    await flushMicrotasks()

    const errMsg = postedMessages.find(
      (m) =>
        typeof m === "object" &&
        m !== null &&
        (m as Record<string, unknown>).type === "submitError",
    )
    assert.ok(errMsg !== undefined, "should post submitError")
    assert.equal((errMsg as Record<string, unknown>).detail, "workflow 'pipe-a' validation error")
    assert.ok(
      !executedCommands.includes("aurelion.refreshWorkflows"),
      "should NOT execute refreshWorkflows on 422",
    )
    assert.equal(disposeCount, initialDisposeCount, "panel should NOT be disposed on 422")

    ctrl.dispose()
  })

  it("submit with generic 5xx → posts submitError with error message, no refresh", async () => {
    clearModuleCache()
    triggerWorkflowRunStub = async () => {
      throw new TriggerWorkflowRunErrorStub(500, "internal server error")
    }
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()

    await ctrl._handleMessage({
      type: "submit",
      workflowName: "pipe-a",
      args: {},
    })
    await flushMicrotasks()

    const errMsg = postedMessages.find(
      (m) =>
        typeof m === "object" &&
        m !== null &&
        (m as Record<string, unknown>).type === "submitError",
    )
    assert.ok(errMsg !== undefined, "should post submitError on 5xx")
    assert.ok(
      !executedCommands.includes("aurelion.refreshWorkflows"),
      "should NOT execute refreshWorkflows on 5xx",
    )
    ctrl.dispose()
  })

  it("submit with tampered args (array instead of object) → posts submitError, does NOT call triggerWorkflowRun", async () => {
    clearModuleCache()
    let triggerCallCount = 0
    triggerWorkflowRunStub = async () => {
      triggerCallCount++
      return {
        id: "run-001",
      }
    }
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()

    // Simulate tampered postMessage: args is an array, not an object
    await ctrl._handleMessage({
      type: "submit",
      workflowName: "pipe-a",
      args: [1, 2, 3] as unknown as Record<string, unknown>,
    })
    await flushMicrotasks()

    const errMsg = postedMessages.find(
      (m) =>
        typeof m === "object" &&
        m !== null &&
        (m as Record<string, unknown>).type === "submitError",
    )
    assert.ok(errMsg !== undefined, "should post submitError for tampered array args")
    assert.equal(triggerCallCount, 0, "triggerWorkflowRun must NOT be called for invalid args")
    assert.ok(
      !executedCommands.includes("aurelion.refreshWorkflows"),
      "should NOT execute refreshWorkflows for invalid args",
    )
    ctrl.dispose()
  })

  it("notifyApiBaseChanged() posts reload message to webview", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()
    postedMessages = []

    ctrl.notifyApiBaseChanged()
    await flushMicrotasks()

    const reloadMsg = postedMessages.find(
      (m) =>
        typeof m === "object" && m !== null && (m as Record<string, unknown>).type === "reload",
    )
    assert.ok(reloadMsg !== undefined, "should post reload message")
    ctrl.dispose()
  })

  it("dispose() clears panel so subsequent openOrReveal() creates a new one", async () => {
    clearModuleCache()
    const { TriggerRunPanelController } = require(CONTROLLER_PATH) as ControllerModule
    const ctrl = new TriggerRunPanelController({
      extensionChannel: makeChannel(),
      extensionUri: makeExtensionUri(),
      person: async () => "ann",
    })
    ctrl.openOrReveal()
    await flushMicrotasks()
    assert.equal(createPanelCount, 1)
    ctrl.dispose()
    ctrl.openOrReveal()
    await flushMicrotasks()
    assert.equal(createPanelCount, 2)
    ctrl.dispose()
  })
})

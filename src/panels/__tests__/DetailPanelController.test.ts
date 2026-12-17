/**
 * DetailPanelController — the workflow panels, over the real client with
 * the backplane's answers faked at `fetch`.
 */

import assert from "node:assert/strict"
import * as path from "node:path"
import { afterEach, beforeEach, describe, it } from "node:test"

const NodeModule = require("node:module") as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown
}
const originalLoad = NodeModule._load
const originalFetch = globalThis.fetch

const CONTROLLER_PATH = path.resolve(__dirname, "..", "DetailPanelController.js")

type Message = Record<string, unknown>
type Row = { id: string; actions?: Array<{ verb: string }> }
type Section = { title: string; rows: Row[]; meta?: Message }

class FakePanel {
  posted: Message[] = []
  viewColumn = 1
  receive: (msg: Message) => Promise<void> = async () => {}
  private disposed = () => {}
  readonly webview = {
    html: "",
    cspSource: "vscode-resource:",
    asWebviewUri: (u: unknown) => u,
    onDidReceiveMessage: (cb: (msg: Message) => Promise<void>) => {
      this.receive = cb
      return { dispose: () => {} }
    },
    postMessage: async (msg: Message) => this.posted.push(msg),
  }
  constructor(readonly title: string) {}
  reveal(): void {}
  dispose(): void {
    this.disposed()
  }
  onDidDispose(cb: () => void): { dispose: () => void } {
    this.disposed = cb
    return { dispose: () => {} }
  }
  onDidChangeViewState(): { dispose: () => void } {
    return { dispose: () => {} }
  }
  /** The last content the panel was given. */
  get content(): Message & { extraSections: Section[] } {
    const last = this.posted.filter((m) => m.type === "update").at(-1)
    assert.ok(last, `no content in ${this.title}: ${JSON.stringify(this.posted)}`)
    return last as Message & { extraSections: Section[] }
  }
  section(title: string): Section {
    const found = this.content.extraSections.find((s) => s.title === title)
    assert.ok(found, `no section ${title}`)
    return found
  }
}

let panels: FakePanel[] = []
let says: string | undefined

const vscodeMock = {
  window: {
    createWebviewPanel: (_type: string, title: string) => {
      const panel = new FakePanel(title)
      panels.push(panel)
      return panel
    },
    showWarningMessage: async () => says,
    showInformationMessage: async () => undefined,
    showErrorMessage: async () => undefined,
  },
  ViewColumn: { Beside: 2 },
  Uri: { joinPath: () => ({ toString: () => "vscode-resource://x" }) },
  workspace: {
    getConfiguration: () => ({ get: (_key: string, byDefault: unknown) => byDefault }),
  },
}

let asked: Array<{ path: string; body?: unknown }> = []
/** What the backplane answers, by path. */
let answers: Record<string, unknown> = {}

function run(id: string, status = "completed") {
  return {
    id,
    workflow: "smoke.hitl",
    version: 1,
    args: {},
    status,
    trigger: "manual",
    started_by: "",
    error: "",
    created_at: "2026-12-16T10:00:00Z",
    finished_at: null,
  }
}

const WORKFLOW = {
  name: "smoke.hitl",
  version: 1,
  cartridge: "platform",
  file: "shared/platform/workflows/smoke.hitl.yaml",
  triggers: [],
  steps: 0,
  problem: "",
  last_run: null,
  body: "workflow: {}",
  definition: { triggers: [], steps: [] },
}

async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10))
}

describe("DetailPanelController, workflows", () => {
  let controller: { openOrReveal(args: unknown): void; dispose(): void }

  beforeEach(() => {
    panels = []
    asked = []
    answers = {}
    says = "Confirm"
    NodeModule._load = (request, parent, isMain) =>
      request === "vscode" ? vscodeMock : originalLoad(request, parent, isMain)
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      const at = url.pathname.replace("/api/v0", "") + url.search
      asked.push({ path: at, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (init?.method === "POST") return new Response(null, { status: 204 })
      return at in answers
        ? new Response(JSON.stringify(answers[at]))
        : new Response(JSON.stringify({ detail: "not found" }), { status: 404 })
    }
    const { DetailPanelController } = require(CONTROLLER_PATH) as {
      DetailPanelController: new (options: unknown) => typeof controller
    }
    controller = new DetailPanelController({
      extensionChannel: { info: () => {}, warn: () => {}, error: () => {} },
      refreshSecondsProvider: () => 3600,
      extensionUri: {},
      person: async () => "ann",
    })
  })

  afterEach(() => {
    controller.dispose()
    NodeModule._load = originalLoad
    globalThis.fetch = originalFetch
    for (const key of Object.keys(require.cache)) {
      if (key.includes(`${path.sep}out${path.sep}`)) delete require.cache[key]
    }
  })

  async function openWaitingRun(): Promise<FakePanel> {
    const step = { name: "", action: "", event: "e", attempt: 0, taken_by: "", error: "" }
    answers["/workflow-runs/r-1"] = {
      ...run("r-1", "waiting"),
      definition: { steps: [] },
      steps: [
        { ...step, id: "s-2", place: 1, name: "approve", status: "waiting" },
        { ...step, id: "s-1", place: 0, name: "announce", status: "completed" },
      ],
    }
    controller.openOrReveal({
      kind: "workflowRunDetail",
      ctxKey: "run:r-1",
      runId: "r-1",
      workflowName: "smoke.hitl",
    })
    await settled()
    return panels[0]
  }

  it("lets a person end only the step that waits, and tells who did", async () => {
    const panel = await openWaitingRun()
    assert.deepEqual(
      panel.section("Steps").rows.map((r) => [r.id, r.actions?.map((a) => a.verb)]),
      [
        ["s-1", undefined],
        ["s-2", ["approve", "refuse"]],
      ],
    )

    await panel.receive({ type: "workflowAction", verb: "approve", id: "s-2" })

    assert.deepEqual(
      asked.find((a) => a.body),
      { path: "/workflow-steps/s-2/decision", body: { approved: true, by: "ann" } },
    )
  })

  it("decides nothing when the person backs out", async () => {
    const panel = await openWaitingRun()
    says = undefined
    await panel.receive({ type: "workflowAction", verb: "refuse", id: "s-2" })
    assert.equal(
      asked.find((a) => a.body),
      undefined,
    )
  })

  it("pages a workflow's runs to the older ones and back, and opens one", async () => {
    const first = "/workflow-runs?limit=20&workflow=smoke.hitl"
    answers["/workflows/smoke.hitl"] = WORKFLOW
    answers[first] = { items: [run("r-9")], total: 2, next: "r-9" }
    answers[`${first}&before=r-9`] = { items: [run("r-8")], total: 2, next: "" }
    controller.openOrReveal({
      kind: "workflowDefinitionDetail",
      ctxKey: "workflow-def:smoke.hitl",
      name: "smoke.hitl",
    })
    await settled()
    const [panel] = panels
    const shown = () => {
      const { rows, meta } = panel.section("Runs")
      return [rows[0].id, meta?.page, meta?.hasMore]
    }
    assert.deepEqual(shown(), ["r-9", 0, true])

    await panel.receive({ type: "pageChange", section: "workflowRun", delta: 1 })
    await settled()
    assert.deepEqual(shown(), ["r-8", 1, false])

    await panel.receive({ type: "pageChange", section: "workflowRun", delta: -1 })
    await settled()
    assert.deepEqual(shown(), ["r-9", 0, true])

    await panel.receive({ type: "stepClick", section: "workflowRun", id: "r-9" })
    assert.equal(panels[1].title, "Run · smoke.hitl · r-9")
  })

  it("shows the text and the problem of a file that does not read", async () => {
    answers["/workflows/broken"] = {
      ...WORKFLOW,
      name: "broken",
      version: 0,
      problem: "not a workflow: it has no steps",
      definition: null,
    }
    answers["/workflow-runs?limit=20&workflow=broken"] = { items: [], total: 0, next: "" }
    controller.openOrReveal({
      kind: "workflowDefinitionDetail",
      ctxKey: "workflow-def:broken",
      name: "broken",
    })
    await settled()
    const { sourceCode, entityHeader } = panels[0].content
    assert.equal(sourceCode, "workflow: {}")
    assert.match(JSON.stringify(entityHeader), /it has no steps/)
  })
})

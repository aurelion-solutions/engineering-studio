/**
 * WorkflowsTreeDataProvider tests.
 *
 * The tree module imports `vscode` which is unavailable in the test runner.
 * We intercept Module._load to inject a minimal vscode stub before requiring
 * the tree module.
 */

import assert from "node:assert/strict"
import * as path from "node:path"
import { describe, it } from "node:test"

// ─── Minimal vscode stub ──────────────────────────────────────────────────────

class FakeTreeItem {
  label: string
  collapsibleState: number
  id?: string
  iconPath?: unknown
  command?: unknown
  contextValue?: string
  description?: string
  tooltip?: string
  constructor(label: string, state: number) {
    this.label = label
    this.collapsibleState = state
  }
}

class FakeThemeIcon {
  constructor(public readonly id: string) {}
}

class FakeEventEmitter {
  private listeners: Array<() => void> = []
  readonly event = (listener: () => void): void => {
    this.listeners.push(listener)
  }
  fire(): void {
    for (const l of this.listeners) l()
  }
  dispose(): void {
    this.listeners = []
  }
}

const vscodeStub = {
  TreeItem: FakeTreeItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: FakeThemeIcon,
  EventEmitter: FakeEventEmitter,
}

// ─── Module loader ────────────────────────────────────────────────────────────

const Module = require("node:module") as {
  _load: (req: string, parent: unknown, isMain: boolean) => unknown
}

const TREE_PATH = path.resolve(__dirname, "../../../../out/integrations/workflows/tree.js")

interface WorkflowNodeLike {
  kind: string
  statusKey?: string
  command?: {
    command: string
    title: string
    arguments: Array<Record<string, unknown>>
  }
  contextValue?: string
}

interface TreeModule {
  WorkflowsTreeDataProvider: new () => {
    getChildren(el?: unknown): WorkflowNodeLike[]
    onDidChangeTreeData: (listener: () => void) => void
    refresh(): void
    dispose(): void
  }
}

function loadTreeModule(): TreeModule {
  const orig = Module._load
  Module._load = (req: string, parent: unknown, isMain: boolean) => {
    if (req === "vscode") return vscodeStub
    return orig(req, parent, isMain)
  }
  try {
    delete require.cache[require.resolve(TREE_PATH)]
    return require(TREE_PATH) as TreeModule
  } finally {
    Module._load = orig
  }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("WorkflowsTreeDataProvider", () => {
  it("every entry but the divider opens a panel the command accepts", () => {
    const { isOpenDetailPanelArg } = require(
      path.resolve(__dirname, "../../../../out/integrations/commands/guards.js"),
    ) as { isOpenDetailPanelArg: (v: unknown) => boolean }
    const { WorkflowsTreeDataProvider } = loadTreeModule()

    const opens = new WorkflowsTreeDataProvider()
      .getChildren(undefined)
      .filter((c) => c.kind !== "workflowSeparator")
      .map((c) => c.command?.arguments[0])

    assert.deepEqual(
      opens.map((arg) => arg?.statusKey ?? arg?.kind),
      ["running", "waiting", "failed", "cancelled", "completed", "workflowDefinitions", "workers"],
    )
    for (const arg of opens) {
      assert.equal(isOpenDetailPanelArg(arg), true, `not accepted: ${JSON.stringify(arg)}`)
    }
  })
})

/**
 * PipelinesTreeDataProvider tests.
 *
 * The tree module imports `vscode` which is unavailable in the test runner.
 * We intercept Module._load to inject a minimal vscode stub before requiring
 * the tree module.
 */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";

// ─── Minimal vscode stub ──────────────────────────────────────────────────────

class FakeTreeItem {
  label: string;
  collapsibleState: number;
  id?: string;
  iconPath?: unknown;
  command?: unknown;
  contextValue?: string;
  description?: string;
  tooltip?: string;
  constructor(label: string, state: number) {
    this.label = label;
    this.collapsibleState = state;
  }
}

class FakeThemeIcon {
  constructor(public readonly id: string) {}
}

class FakeEventEmitter {
  private listeners: Array<() => void> = [];
  readonly event = (listener: () => void): void => {
    this.listeners.push(listener);
  };
  fire(): void {
    for (const l of this.listeners) l();
  }
  dispose(): void {
    this.listeners = [];
  }
}

const vscodeStub = {
  TreeItem: FakeTreeItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: FakeThemeIcon,
  EventEmitter: FakeEventEmitter,
};

// ─── Module loader ────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Module = require("node:module") as {
  _load: (req: string, parent: unknown, isMain: boolean) => unknown;
};

const TREE_PATH = path.resolve(
  __dirname,
  "../../../../out/integrations/pipelines/tree.js",
);

interface PipelineNodeLike {
  kind: string;
  statusKey?: string;
  command?: {
    command: string;
    title: string;
    arguments: Array<Record<string, unknown>>;
  };
  contextValue?: string;
}

interface TreeModule {
  PipelinesTreeDataProvider: new () => {
    getChildren(el?: unknown): PipelineNodeLike[];
    onDidChangeTreeData: (listener: () => void) => void;
    refresh(): void;
    dispose(): void;
  };
}

function loadTreeModule(): TreeModule {
  const orig = Module._load;
  Module._load = (req: string, parent: unknown, isMain: boolean) => {
    if (req === "vscode") return vscodeStub;
    return orig(req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(TREE_PATH)];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(TREE_PATH) as TreeModule;
  } finally {
    Module._load = orig;
  }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("PipelinesTreeDataProvider", () => {
  beforeEach(() => {
    delete require.cache[require.resolve(TREE_PATH)];
  });
  afterEach(() => {
    delete require.cache[require.resolve(TREE_PATH)];
  });

  it("top_level_returns_status_nodes_then_separator_then_workers_entry", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    const children = provider.getChildren(undefined);
    // 7 status buckets + 1 separator + 1 workers entry
    assert.equal(children.length, 9);
    const expectedStatusIds = [
      "pending",
      "running",
      "awaiting_event",
      "failed",
      "failed_timeout",
      "cancelled",
      "completed",
    ];
    const statusIds = children
      .filter((c) => c.kind === "pipelineStatus")
      .map((c) => c.statusKey);
    assert.deepEqual(statusIds, expectedStatusIds);
    assert.equal(children[7].kind, "pipelineSeparator");
    assert.equal(children[8].kind, "workersEntry");
  });

  it("workers_entry_carries_open_detail_panel_command", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    const children = provider.getChildren(undefined);
    const entry = children.find((c) => c.kind === "workersEntry");
    assert.ok(entry?.command);
    assert.equal(entry.command.command, "aurelion.openDetailPanel");
    assert.equal(entry.command.arguments[0]["kind"], "workers");
  });

  it("getChildren_of_status_leaf_returns_empty", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    const children = provider.getChildren(undefined);
    const statusLeaf = children.find((c) => c.kind === "pipelineStatus");
    assert.ok(statusLeaf);
    const nested = provider.getChildren(statusLeaf);
    assert.deepEqual(nested, []);
  });

  it("status_node_carries_pipelineStatus_context_value", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    const children = provider.getChildren(undefined);
    const statusNode = children.find((c) => c.kind === "pipelineStatus");
    assert.ok(statusNode, "Status node not found");
    assert.equal(statusNode.contextValue, "aurelion.pipelineStatus");
  });

  it("refresh_fires_change_event_once", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    let fired = 0;
    provider.onDidChangeTreeData(() => {
      fired++;
    });
    provider.refresh();
    assert.equal(fired, 1);
  });

  it("dispose_disposes_emitter", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    assert.doesNotThrow(() => {
      provider.dispose();
    });
  });

  it("every_pipelineStatusNode_has_open_detail_panel_command", () => {
    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    const children = provider.getChildren(undefined);
    const statusNodes = children.filter((c) => c.kind === "pipelineStatus");
    assert.ok(statusNodes.length > 0, "Expected at least one pipelineStatus node");
    for (const node of statusNodes) {
      assert.ok(node.command, `Node ${node.statusKey} has no command`);
      assert.equal(node.command.command, "aurelion.openDetailPanel");
      const arg = node.command.arguments[0];
      assert.equal(arg["kind"], "pipelineRuns");
      assert.equal(arg["ctxKey"], `pipeline-runs:${node.statusKey}`);
      assert.equal(arg["statusKey"], node.statusKey);
      assert.equal(typeof arg["label"], "string");
    }
  });

  it("command_arguments_pass_isOpenDetailPanelArg_guard", () => {
    // Guards module is pure (no vscode dep) — import compiled JS directly.
    const guardsPath = path.resolve(
      __dirname,
      "../../../../out/integrations/commands/guards.js",
    );
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { isOpenDetailPanelArg } = require(guardsPath) as {
      isOpenDetailPanelArg: (v: unknown) => boolean;
    };

    const { PipelinesTreeDataProvider } = loadTreeModule();
    const provider = new PipelinesTreeDataProvider();
    const children = provider.getChildren(undefined);
    const statusNodes = children.filter((c) => c.kind === "pipelineStatus");

    for (const node of statusNodes) {
      assert.ok(node.command, `No command on ${node.statusKey}`);
      const arg = node.command.arguments[0];
      assert.equal(
        isOpenDetailPanelArg(arg),
        true,
        `isOpenDetailPanelArg returned false for statusKey=${node.statusKey}`,
      );
    }
  });
});

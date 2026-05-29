/**
 * StatusBarController behaviour tests.
 *
 * Validates the activity-gating rule on top of the existing
 * total + unreachable rendering.
 */
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const NodeModule = require("node:module") as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};
type LoadFn = (request: string, parent: unknown, isMain: boolean) => unknown;

// Capture every interaction with the StatusBarItem so we can assert
// on visibility and text without needing a real vscode host.
interface FakeStatusBarItem {
  name?: string;
  text: string;
  tooltip?: string;
  command?: string;
  backgroundColor?: unknown;
  shown: boolean;
  show: () => void;
  hide: () => void;
  dispose: () => void;
}

let lastItem: FakeStatusBarItem | undefined;

function makeVscodeMock(): unknown {
  return {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ThemeColor: class {
      constructor(public readonly id: string) {}
    },
    window: {
      createStatusBarItem: () => {
        const item: FakeStatusBarItem = {
          text: "",
          shown: false,
          show() {
            this.shown = true;
          },
          hide() {
            this.shown = false;
          },
          dispose() {
            // no-op
          },
        };
        lastItem = item;
        return item;
      },
    },
  };
}

let originalLoad: LoadFn | undefined;

function installVscodeMock(): void {
  const mock = makeVscodeMock();
  originalLoad = NodeModule._load;
  NodeModule._load = function (
    request: string,
    parent: unknown,
    isMain: boolean,
  ): unknown {
    if (request === "vscode") {
      return mock;
    }
    return originalLoad!(request, parent, isMain);
  };
}

function uninstallVscodeMock(): void {
  if (originalLoad !== undefined) {
    NodeModule._load = originalLoad;
    originalLoad = undefined;
  }
}

const CONTROLLER_PATH = path.resolve(__dirname, "..", "controller.js");
type RequireWithCache = typeof require & { cache: Record<string, unknown> };

function clearModuleCache(): void {
  const cache = (require as unknown as RequireWithCache).cache;
  delete cache[CONTROLLER_PATH];
}

type Module = {
  StatusBarController: new (opts: { onClickCommand: string }) => {
    update: (s: { total: number; unreachable: boolean }) => void;
    setActivityActive: (active: boolean) => void;
    dispose: () => void;
  };
};

function loadController(): Module["StatusBarController"] {
  clearModuleCache();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { StatusBarController } = require(CONTROLLER_PATH) as Module;
  return StatusBarController;
}

describe("StatusBarController", () => {
  beforeEach(() => {
    installVscodeMock();
    lastItem = undefined;
  });
  afterEach(() => {
    uninstallVscodeMock();
  });

  it("stays hidden when activity is inactive, even if data is present", () => {
    const StatusBarController = loadController();
    const ctrl = new StatusBarController({ onClickCommand: "x" });
    ctrl.update({ total: 5, unreachable: false });
    assert.equal(lastItem?.shown, false, "must stay hidden until activity active");
  });

  it("stays hidden when activity is inactive, even on unreachable", () => {
    const StatusBarController = loadController();
    const ctrl = new StatusBarController({ onClickCommand: "x" });
    ctrl.update({ total: 0, unreachable: true });
    assert.equal(lastItem?.shown, false, "unreachable must NOT override activity gate");
  });

  it("shows app count when activity flips on and apps > 0", () => {
    const StatusBarController = loadController();
    const ctrl = new StatusBarController({ onClickCommand: "x" });
    ctrl.update({ total: 3, unreachable: false });
    ctrl.setActivityActive(true);
    assert.equal(lastItem?.shown, true);
    assert.ok(lastItem?.text.includes("3"));
  });

  it("shows unreachable warning when activity active + unreachable=true", () => {
    const StatusBarController = loadController();
    const ctrl = new StatusBarController({ onClickCommand: "x" });
    ctrl.setActivityActive(true);
    ctrl.update({ total: 0, unreachable: true });
    assert.equal(lastItem?.shown, true);
    assert.ok(lastItem?.text.toLowerCase().includes("unreachable"));
  });

  it("hides when activity flips off after being on", () => {
    const StatusBarController = loadController();
    const ctrl = new StatusBarController({ onClickCommand: "x" });
    ctrl.setActivityActive(true);
    ctrl.update({ total: 3, unreachable: false });
    assert.equal(lastItem?.shown, true);
    ctrl.setActivityActive(false);
    assert.equal(lastItem?.shown, false);
  });

  it("hides when active + total=0 + reachable", () => {
    const StatusBarController = loadController();
    const ctrl = new StatusBarController({ onClickCommand: "x" });
    ctrl.setActivityActive(true);
    ctrl.update({ total: 0, unreachable: false });
    assert.equal(lastItem?.shown, false, "no info, no badge — even when active");
  });
});

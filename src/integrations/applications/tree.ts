import * as vscode from "vscode";
import { BackplaneUnreachableError, fetchApplications } from "../../api/platformClient";
import { applicationsToNodes } from "./applicationsMapper";
import { shouldStartReconnect, shouldStopReconnect } from "./applicationsTreeReconnect";

// ─── Node classes ────────────────────────────────────────────────────────────

export class AppNode extends vscode.TreeItem {
  readonly kind = "app" as const;
  readonly appId: string;
  readonly appName: string;

  constructor(public readonly nodeId: string, label: string) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.id = nodeId;
    this.appId = nodeId;
    this.appName = label;
    this.contextValue = "aurelion.application";
    this.command = {
      command: "aurelion.openDetailPanel",
      title: "Open application details",
      arguments: [
        {
          kind: "application",
          ctxKey: this.appId,
          appId: this.appId,
          appName: label,
        },
      ],
    };
  }
}

// ─── Types ───────────────────────────────────────────────────────────────────

type Node = AppNode;

// ─── Provider ────────────────────────────────────────────────────────────────

export class ApplicationsTreeDataProvider
  implements vscode.TreeDataProvider<Node>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    Node | undefined | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private appNodes: AppNode[] = [];
  private isRefreshing = false;
  /**
   * Deferred that resolves on the first `refresh()` completion (success
   * OR failure — we just need to know the first round-trip is over).
   * `getChildren()` returns it as a Promise on the very first call so
   * VS Code shows its built-in TreeView progress indicator instead of
   * an empty pane while the initial fetch is in flight.
   * After the first refresh we drop it and getChildren goes synchronous.
   */
  private firstLoadPromise: Promise<void> | null = null;
  private firstLoadResolve: (() => void) | null = null;
  private consecutiveFailures = 0;
  private lastSuccessAt: Date | null = null;
  private treeView: vscode.TreeView<Node> | undefined;

  private readonly _onDidChangeState = new vscode.EventEmitter<void>();
  readonly onDidChangeState: vscode.Event<void> = this._onDidChangeState.event;
  private _lastRefreshFailed = false;
  private autoRefreshTimer: ReturnType<typeof setInterval> | undefined;
  private autoRefreshIntervalMs = 0;

  // Step 7 — reconnect poller
  private reconnectTimer: ReturnType<typeof setInterval> | undefined;

  // NOT owned — do not dispose
  private readonly extensionChannel: vscode.LogOutputChannel;

  constructor(extensionChannel: vscode.LogOutputChannel) {
    this.extensionChannel = extensionChannel;
    this.firstLoadPromise = new Promise<void>((resolve) => {
      this.firstLoadResolve = resolve;
    });
  }

  setTreeView(view: vscode.TreeView<Node>): void {
    this.treeView = view;
  }

  get lastRefreshFailed(): boolean {
    return this._lastRefreshFailed;
  }

  /**
   * Returns the number of currently loaded app nodes.
   */
  getAppCount(): number {
    return this.appNodes.length;
  }

  /**
   * Sets the auto-refresh interval in milliseconds.
   */
  setAutoRefreshIntervalMs(ms: number): void {
    const raw = Number.isFinite(ms) ? ms : 0;
    const normalized = raw <= 0 ? 0 : Math.max(5000, Math.floor(raw));

    if (normalized === this.autoRefreshIntervalMs) {
      return;
    }

    if (this.autoRefreshTimer !== undefined) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = undefined;
    }

    this.autoRefreshIntervalMs = normalized;

    if (normalized === 0) {
      return;
    }

    this.autoRefreshTimer = setInterval(() => {
      void this.refresh();
    }, normalized);
  }

  /**
   * Returns an immutable snapshot of current app nodes for use in quick pick menus.
   */
  getAppNodesForQuickPick(): Array<{ id: string; name: string }> {
    return this.appNodes.map((n) => ({ id: n.appId, name: String(n.label) }));
  }

  /**
   * Returns the live AppNode instance for the given appId, or undefined if not found.
   */
  getAppNodeById(id: string): AppNode | undefined {
    return this.appNodes.find((n) => n.appId === id);
  }

  getTreeItem(element: Node): vscode.TreeItem {
    return element;
  }

  getChildren(element?: Node): vscode.ProviderResult<Node[]> {
    if (element !== undefined) {
      return [];
    }
    // First call before the initial fetch finished: return a Promise.
    // VS Code shows the native TreeView progress indicator while we await.
    if (this.firstLoadPromise !== null) {
      return this.firstLoadPromise.then(() => this.appNodes);
    }
    return this.appNodes;
  }

  async refreshApplication(appId: string): Promise<void> {
    // After refactor: refreshing a single app re-triggers the detail panel refresh
    // via the openDetailPanel command. The tree itself just fires state change.
    const appNode = this.appNodes.find((n) => n.appId === appId);
    if (!appNode) {
      return;
    }
    try {
      await vscode.commands.executeCommand("aurelion.openDetailPanel", {
        kind: "application",
        ctxKey: appId,
        appId,
        appName: appNode.appName,
      });
    } finally {
      this._onDidChangeState.fire();
    }
  }

  async refresh(): Promise<void> {
    if (this.isRefreshing) {
      return;
    }
    this.isRefreshing = true;
    let showRetryToast = false;

    try {
      const raw = await fetchApplications();
      this.appNodes = applicationsToNodes(raw).map(
        (vm) => new AppNode(vm.id, vm.label),
      );
      this.consecutiveFailures = 0;

      if (shouldStopReconnect(this.consecutiveFailures, this.reconnectTimer !== undefined)) {
        clearInterval(this.reconnectTimer);
        this.reconnectTimer = undefined;
      }

      this.lastSuccessAt = new Date();
      this._lastRefreshFailed = false;

      if (this.treeView) {
        this.treeView.message = undefined;
      }

      this._onDidChangeTreeData.fire();
    } catch (e) {
      this.extensionChannel.error("Applications refresh failed", String(e));
      this.appNodes = [];

      // Distinguish a network-level failure (port unreachable, DNS,
      // TLS) from an HTTP error (4xx / 5xx). Only the former should
      // trigger the global "Kernel unreachable" badge + reconnect
      // loop — a missing or broken /api/v0/applications route is a
      // route problem, not a platform-down problem.
      const isUnreachable = e instanceof BackplaneUnreachableError;
      this._lastRefreshFailed = isUnreachable;

      if (isUnreachable) {
        const wasZero = this.consecutiveFailures === 0;
        this.consecutiveFailures += 1;

        if (shouldStartReconnect(wasZero, this.reconnectTimer !== undefined)) {
          this.reconnectTimer = setInterval(() => {
            void this.refresh();
          }, 2000);
        }

        if (this.treeView) {
          const stamp = this.lastSuccessAt
            ? this.lastSuccessAt.toLocaleTimeString(undefined, { hour12: false })
            : "never";
          this.treeView.message = `Kernel unreachable — last successful refresh: ${stamp}`;
        }

        showRetryToast = wasZero;
      } else {
        // HTTP error — show the detail inline but don't tear down
        // the rest of the UI.
        if (this.treeView) {
          this.treeView.message = `Applications endpoint failed: ${String(e)}`;
        }
        // Reset reconnect bookkeeping so a subsequent real outage
        // still triggers the badge.
        this.consecutiveFailures = 0;
        if (this.reconnectTimer !== undefined) {
          clearInterval(this.reconnectTimer);
          this.reconnectTimer = undefined;
        }
      }

      this._onDidChangeTreeData.fire();
    } finally {
      this.isRefreshing = false;
      // Resolve the first-load deferred regardless of outcome — VS Code
      // must stop spinning even if the kernel is down; the failure
      // banner takes over from there.
      if (this.firstLoadResolve !== null) {
        const resolve = this.firstLoadResolve;
        this.firstLoadResolve = null;
        this.firstLoadPromise = null;
        resolve();
      }
      this._onDidChangeState.fire();
    }

    if (showRetryToast) {
      const pick = await vscode.window.showErrorMessage(
        "Kernel unreachable",
        "Retry",
      );
      if (pick === "Retry") {
        await vscode.commands.executeCommand("aurelion.refreshApplications");
      }
    }
  }

  dispose(): void {
    if (this.autoRefreshTimer !== undefined) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = undefined;
    }

    if (this.reconnectTimer !== undefined) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }

    this._onDidChangeState.dispose();
    this._onDidChangeTreeData.dispose();
  }
}

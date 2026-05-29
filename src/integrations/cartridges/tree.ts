import * as vscode from "vscode";
import { BackplaneUnreachableError, fetchCartridges } from "../../api/platformClient";
import type { CartridgeListItemFromApi } from "../../api/types";

// ─── Node classes ─────────────────────────────────────────────────────────────

export class CartridgeNode extends vscode.TreeItem {
  readonly kind = "cartridge" as const;
  readonly cartridgeId: string;

  constructor(item: CartridgeListItemFromApi) {
    super(item.id, vscode.TreeItemCollapsibleState.None);
    this.cartridgeId = item.id;
    this.id = `aurelion.cartridges.${item.id}`;
    this.contextValue = "aurelion.cartridge";
    this.iconPath = new vscode.ThemeIcon("package");
    // Counts shown as TreeItem description — right-aligned dim text.
    const parts: string[] = [];
    parts.push(`${item.pipeline_count} pipeline${item.pipeline_count === 1 ? "" : "s"}`);
    parts.push(`${item.policy_count} polic${item.policy_count === 1 ? "y" : "ies"}`);
    this.description = parts.join(" · ");
    this.tooltip = `${item.id}\n${this.description}`;
    this.command = {
      command: "aurelion.openDetailPanel",
      title: "Open cartridge",
      arguments: [{
        kind: "cartridge",
        ctxKey: item.id,
        cartridgeId: item.id,
        label: item.id,
      }],
    };
  }
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export class CartridgesTreeDataProvider
  implements vscode.TreeDataProvider<CartridgeNode>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    CartridgeNode | undefined | void
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private nodes: CartridgeNode[] = [];
  private isRefreshing = false;
  /**
   * Deferred resolved on the first `refresh()` completion — see the
   * comments on the same field in ApplicationsTreeDataProvider; this
   * is the same pattern, so getChildren returns a Promise on the very
   * first call and VS Code shows its built-in progress indicator.
   */
  private firstLoadPromise: Promise<void> | null = null;
  private firstLoadResolve: (() => void) | null = null;

  private treeView: vscode.TreeView<CartridgeNode> | undefined;

  // NOT owned — do not dispose.
  private readonly extensionChannel: vscode.LogOutputChannel;

  constructor(extensionChannel: vscode.LogOutputChannel) {
    this.extensionChannel = extensionChannel;
    this.firstLoadPromise = new Promise<void>((resolve) => {
      this.firstLoadResolve = resolve;
    });
  }

  setTreeView(view: vscode.TreeView<CartridgeNode>): void {
    this.treeView = view;
  }

  getTreeItem(element: CartridgeNode): vscode.TreeItem {
    return element;
  }

  getChildren(element?: CartridgeNode): vscode.ProviderResult<CartridgeNode[]> {
    if (element !== undefined) {
      return [];
    }
    if (this.firstLoadPromise !== null) {
      return this.firstLoadPromise.then(() => this.nodes);
    }
    return this.nodes;
  }

  async refresh(): Promise<void> {
    if (this.isRefreshing) {
      return;
    }
    this.isRefreshing = true;
    try {
      const items = await fetchCartridges();
      this.nodes = items.map((it) => new CartridgeNode(it));
      if (this.treeView) {
        this.treeView.message = undefined;
      }
      this._onDidChangeTreeData.fire();
    } catch (e) {
      this.extensionChannel.error("Cartridges refresh failed", String(e));
      this.nodes = [];
      if (this.treeView) {
        this.treeView.message = e instanceof BackplaneUnreachableError
          ? "Kernel unreachable — cartridges unavailable"
          : `Cartridges endpoint failed: ${String(e)}`;
      }
      this._onDidChangeTreeData.fire();
    } finally {
      this.isRefreshing = false;
      if (this.firstLoadResolve !== null) {
        const resolve = this.firstLoadResolve;
        this.firstLoadResolve = null;
        this.firstLoadPromise = null;
        resolve();
      }
    }
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}

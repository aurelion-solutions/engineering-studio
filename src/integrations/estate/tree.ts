import * as vscode from "vscode"
import { describeFailure } from "../../api/errors"
import { fetchDiscovered } from "../../api/platformClient"
import type { DiscoveredFromApi } from "../../api/types"

/** What each kind found looks like in the tree. */
const KIND_ICON: Record<string, string> = { vm: "vm", host: "server", netdevice: "radio-tower" }
const KIND_LABEL: Record<string, string> = { vm: "VM", host: "host", netdevice: "network device" }

// ─── Node classes ─────────────────────────────────────────────────────────────

/** The group of objects found that no system is made of yet. */
export class FoundGroupNode extends vscode.TreeItem {
  readonly kind = "found" as const

  constructor(count: number) {
    super("Found, not a system yet", vscode.TreeItemCollapsibleState.Expanded)
    this.id = "aurelion.estate.found"
    this.iconPath = new vscode.ThemeIcon("search")
    this.description = String(count)
    this.tooltip =
      "VMs, hosts and devices the backplane knows of that no system reaches yet. Make one a system to connect to it."
  }
}

/** One object found: a VM, a host or a device. */
export class DiscoveredNode extends vscode.TreeItem {
  readonly kind = "discovered" as const
  readonly object: DiscoveredFromApi

  constructor(item: DiscoveredFromApi) {
    super(item.name, vscode.TreeItemCollapsibleState.None)
    this.object = item
    this.id = `aurelion.estate.${item.id}`
    this.contextValue = "aurelion.discovered"
    this.iconPath = new vscode.ThemeIcon(KIND_ICON[item.kind] ?? "circle-outline")
    const kind = KIND_LABEL[item.kind] ?? item.kind
    this.description = item.addresses.length > 0 ? `${kind} · ${item.addresses[0]}` : kind
    const lines = [
      `${item.name} — ${kind}`,
      item.addresses.length > 0 ? `Answers at: ${item.addresses.join(", ")}` : "No address known.",
      item.site ? `Site: ${item.site}` : undefined,
      `Last seen: ${item.last_seen_at}`,
      `Id: ${item.id}`,
    ]
    this.tooltip = lines.filter((l) => l !== undefined).join("\n")
  }
}

type EstateNode = FoundGroupNode | DiscoveredNode

export function isDiscoveredNode(arg: unknown): arg is DiscoveredNode {
  return arg instanceof DiscoveredNode
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export class EstateTreeDataProvider
  implements vscode.TreeDataProvider<EstateNode>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<EstateNode | undefined | void>()
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event

  private found: DiscoveredNode[] = []
  private loaded = false
  private isRefreshing = false
  private treeView: vscode.TreeView<EstateNode> | undefined

  // NOT owned — do not dispose.
  private readonly extensionChannel: vscode.LogOutputChannel

  constructor(extensionChannel: vscode.LogOutputChannel) {
    this.extensionChannel = extensionChannel
  }

  setTreeView(view: vscode.TreeView<EstateNode>): void {
    this.treeView = view
  }

  getTreeItem(element: EstateNode): vscode.TreeItem {
    return element
  }

  async getChildren(element?: EstateNode): Promise<EstateNode[]> {
    if (element instanceof DiscoveredNode) return []
    if (!this.loaded) await this.refresh()
    if (element instanceof FoundGroupNode) return this.found
    return this.treeView?.message === undefined ? [new FoundGroupNode(this.found.length)] : []
  }

  async refresh(): Promise<void> {
    if (this.isRefreshing) return
    this.isRefreshing = true
    try {
      const items = await fetchDiscovered()
      this.found = items.map((it) => new DiscoveredNode(it))
      if (this.treeView) this.treeView.message = undefined
    } catch (e) {
      this.extensionChannel.error("Estate refresh failed", String(e))
      this.found = []
      if (this.treeView) this.treeView.message = describeFailure(e)
    } finally {
      this.loaded = true
      this.isRefreshing = false
      this._onDidChangeTreeData.fire()
    }
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose()
  }
}

import * as vscode from "vscode"
import { describeFailure } from "../../api/errors"
import { fetchConnectorInstances, fetchConnectorPackages } from "../../api/platformClient"
import type { ConnectorInstanceFromApi, ConnectorPackageFromApi } from "../../api/types"
import { connectorDescription, connectorIconColor, connectorTooltip } from "./connectorView"
import { packageDescription } from "./install"

// ─── Node classes ─────────────────────────────────────────────────────────────

export class ConnectorNode extends vscode.TreeItem {
  readonly kind = "connector" as const
  readonly instanceId: string
  readonly tags: string[]

  constructor(item: ConnectorInstanceFromApi) {
    super(item.instance_id, vscode.TreeItemCollapsibleState.None)
    this.instanceId = item.instance_id
    this.tags = item.tags
    this.id = `aurelion.connectors.${item.id}`
    this.contextValue = "aurelion.connector"
    this.iconPath = new vscode.ThemeIcon("plug", new vscode.ThemeColor(connectorIconColor(item)))
    this.description = connectorDescription(item)
    this.tooltip = connectorTooltip(item)
  }
}

export function isConnectorNode(arg: unknown): arg is ConnectorNode {
  return arg instanceof ConnectorNode
}

/** A group of the view: the connectors registered, or the agent packages kept. */
export class ConnectorsGroupNode extends vscode.TreeItem {
  readonly kind = "group" as const

  constructor(
    readonly group: "registered" | "packages",
    count: number,
  ) {
    super(
      group === "registered" ? "Registered" : "Agent packages",
      vscode.TreeItemCollapsibleState.Expanded,
    )
    this.id = `aurelion.connectors.group.${group}`
    this.contextValue = `aurelion.connectorsGroup.${group}`
    this.iconPath = new vscode.ThemeIcon(group === "registered" ? "plug" : "package")
    this.description = String(count)
    if (group === "packages") {
      this.tooltip =
        "Installers of the agent. Install agent on a system sends them all to its connector, which takes the one for the machine."
    }
  }
}

/** An agent package kept. */
export class PackageNode extends vscode.TreeItem {
  readonly kind = "package" as const
  readonly sha256: string
  readonly fileName: string

  constructor(item: ConnectorPackageFromApi) {
    super(item.name, vscode.TreeItemCollapsibleState.None)
    this.sha256 = item.sha256
    this.fileName = item.name
    this.id = `aurelion.connectors.package.${item.sha256}`
    this.contextValue = "aurelion.connectorPackage"
    this.iconPath = new vscode.ThemeIcon("file-binary")
    this.description = packageDescription(item)
    this.tooltip = `${item.name}\nAdded ${item.added_at}\nsha256 ${item.sha256}`
  }
}

export function isPackageNode(arg: unknown): arg is PackageNode {
  return arg instanceof PackageNode
}

type ConnectorsTreeNode = ConnectorsGroupNode | ConnectorNode | PackageNode

// ─── Provider ─────────────────────────────────────────────────────────────────

export class ConnectorsTreeDataProvider
  implements vscode.TreeDataProvider<ConnectorsTreeNode>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    ConnectorsTreeNode | undefined | void
  >()
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event

  private nodes: ConnectorNode[] = []
  private packages: PackageNode[] = []
  private isRefreshing = false
  /**
   * Resolved on the first `refresh()` completion, so the very first
   * getChildren shows VS Code's progress indicator instead of an empty pane.
   */
  private firstLoadPromise: Promise<void> | null = null
  private firstLoadResolve: (() => void) | null = null

  private treeView: vscode.TreeView<ConnectorsTreeNode> | undefined

  // NOT owned — do not dispose.
  private readonly extensionChannel: vscode.LogOutputChannel

  constructor(extensionChannel: vscode.LogOutputChannel) {
    this.extensionChannel = extensionChannel
    this.firstLoadPromise = new Promise<void>((resolve) => {
      this.firstLoadResolve = resolve
    })
  }

  setTreeView(view: vscode.TreeView<ConnectorsTreeNode>): void {
    this.treeView = view
  }

  getTreeItem(element: ConnectorsTreeNode): vscode.TreeItem {
    return element
  }

  getChildren(element?: ConnectorsTreeNode): vscode.ProviderResult<ConnectorsTreeNode[]> {
    if (element instanceof ConnectorsGroupNode) {
      return element.group === "registered" ? this.nodes : this.packages
    }
    if (element !== undefined) {
      return []
    }
    const groups = () =>
      this.treeView?.message === undefined
        ? [
            new ConnectorsGroupNode("registered", this.nodes.length),
            new ConnectorsGroupNode("packages", this.packages.length),
          ]
        : []
    if (this.firstLoadPromise !== null) {
      return this.firstLoadPromise.then(groups)
    }
    return groups()
  }

  async refresh(): Promise<void> {
    if (this.isRefreshing) {
      return
    }
    this.isRefreshing = true
    try {
      const [items, packages] = await Promise.all([
        fetchConnectorInstances(),
        fetchConnectorPackages(),
      ])
      this.nodes = items.map((it) => new ConnectorNode(it))
      this.packages = packages.map((p) => new PackageNode(p))
      if (this.treeView) {
        this.treeView.message = undefined
      }
      this._onDidChangeTreeData.fire()
    } catch (e) {
      this.extensionChannel.error("Connectors refresh failed", String(e))
      this.nodes = []
      this.packages = []
      if (this.treeView) {
        this.treeView.message = describeFailure(e)
      }
      this._onDidChangeTreeData.fire()
    } finally {
      this.isRefreshing = false
      if (this.firstLoadResolve !== null) {
        const resolve = this.firstLoadResolve
        this.firstLoadResolve = null
        this.firstLoadPromise = null
        resolve()
      }
    }
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose()
  }
}

import * as vscode from "vscode"
import { buildWorkflowStatusDefs, type WorkflowStatusDef } from "./workflowStatusDefs"

export type { WorkflowStatusDef } from "./workflowStatusDefs"

// ─── Node classes ─────────────────────────────────────────────────────────────

export class WorkflowStatusNode extends vscode.TreeItem {
  readonly kind = "workflowStatus" as const
  readonly statusKey: string

  constructor(def: WorkflowStatusDef) {
    super(def.label, vscode.TreeItemCollapsibleState.None)
    this.statusKey = def.key
    this.id = `aurelion.workflows.status.${def.key}`
    this.contextValue = "aurelion.workflowStatus"
    this.iconPath = new vscode.ThemeIcon(def.iconId)
    this.command = {
      command: "aurelion.openDetailPanel",
      title: "Open workflow runs",
      arguments: [
        {
          kind: "workflowRuns",
          ctxKey: `workflow-runs:${def.key}`,
          statusKey: def.key,
          label: def.label,
        },
      ],
    }
  }
}

/** Divider between the runs by status and the other entries: opens nothing. */
export class WorkflowSeparatorNode extends vscode.TreeItem {
  readonly kind = "workflowSeparator" as const

  constructor() {
    super("———", vscode.TreeItemCollapsibleState.None)
    this.id = "aurelion.workflows.separator"
    this.contextValue = "aurelion.workflowSeparator"
    this.description = ""
    this.tooltip = ""
  }
}

/** Opens the list of every workflow, those that cannot run included. */
export class WorkflowDefinitionsNode extends vscode.TreeItem {
  readonly kind = "workflowDefinitions" as const

  constructor() {
    super("All workflows", vscode.TreeItemCollapsibleState.None)
    this.id = "aurelion.workflows.definitions"
    this.contextValue = "aurelion.workflowDefinitions"
    this.iconPath = new vscode.ThemeIcon("type-hierarchy")
    this.command = {
      command: "aurelion.openDetailPanel",
      title: "Open all workflows",
      arguments: [{ kind: "workflowDefinitions", ctxKey: "workflow-definitions" }],
    }
  }
}

/** Opens the panel of the workers that carry steps out. */
export class WorkersEntryNode extends vscode.TreeItem {
  readonly kind = "workersEntry" as const

  constructor() {
    super("Workers", vscode.TreeItemCollapsibleState.None)
    this.id = "aurelion.workflows.workersEntry"
    this.contextValue = "aurelion.workersEntry"
    this.iconPath = new vscode.ThemeIcon("server-process")
    this.command = {
      command: "aurelion.openDetailPanel",
      title: "Open workers overview",
      arguments: [
        {
          kind: "workers",
          ctxKey: "workers",
        },
      ],
    }
  }
}

type WorkflowNode =
  | WorkflowStatusNode
  | WorkflowSeparatorNode
  | WorkflowDefinitionsNode
  | WorkersEntryNode

// ─── Provider ─────────────────────────────────────────────────────────────────

export class WorkflowsTreeDataProvider
  implements vscode.TreeDataProvider<WorkflowNode>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<WorkflowNode | undefined | void>()
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event

  private readonly nodes: WorkflowNode[]

  constructor() {
    this.nodes = [
      ...buildWorkflowStatusDefs().map((def) => new WorkflowStatusNode(def)),
      new WorkflowSeparatorNode(),
      new WorkflowDefinitionsNode(),
      new WorkersEntryNode(),
    ]
  }

  getTreeItem(element: WorkflowNode): vscode.TreeItem {
    return element
  }

  getChildren(element?: WorkflowNode): vscode.ProviderResult<WorkflowNode[]> {
    if (element === undefined) {
      return this.nodes
    }
    return []
  }

  refresh(): void {
    this._onDidChangeTreeData.fire()
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose()
  }
}

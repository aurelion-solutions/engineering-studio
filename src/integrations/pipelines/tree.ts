import * as vscode from "vscode"
import { buildPipelineStatusDefs, type PipelineStatusDef } from "./pipelineStatusDefs"

export type { PipelineStatusDef } from "./pipelineStatusDefs"

// ─── Node classes ─────────────────────────────────────────────────────────────

export class PipelineStatusNode extends vscode.TreeItem {
  readonly kind = "pipelineStatus" as const
  readonly statusKey: string

  constructor(def: PipelineStatusDef) {
    super(def.label, vscode.TreeItemCollapsibleState.None)
    this.statusKey = def.key
    this.id = `aurelion.pipelines.status.${def.key}`
    this.contextValue = "aurelion.pipelineStatus"
    this.iconPath = new vscode.ThemeIcon(def.iconId)
    this.command = {
      command: "aurelion.openDetailPanel",
      title: "Open pipeline runs",
      arguments: [
        {
          kind: "pipelineRuns",
          ctxKey: `pipeline-runs:${def.key}`,
          statusKey: def.key,
          label: def.label,
        },
      ],
    }
  }
}

/** Non-clickable divider between the run-status buckets and the
 *  Workers entry. Render-only — no command. */
export class PipelineSeparatorNode extends vscode.TreeItem {
  readonly kind = "pipelineSeparator" as const

  constructor() {
    super("———", vscode.TreeItemCollapsibleState.None)
    this.id = "aurelion.pipelines.separator.workers"
    this.contextValue = "aurelion.pipelineSeparator"
    this.description = ""
    this.tooltip = ""
  }
}

/** Single entry that opens the Workers overview panel — no children
 *  in the sidebar. The accordion (one block per PID) lives in the
 *  detail panel. */
export class WorkersEntryNode extends vscode.TreeItem {
  readonly kind = "workersEntry" as const

  constructor() {
    super("Workers", vscode.TreeItemCollapsibleState.None)
    this.id = "aurelion.pipelines.workersEntry"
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

type PipelineNode = PipelineStatusNode | PipelineSeparatorNode | WorkersEntryNode

// ─── Provider ─────────────────────────────────────────────────────────────────

export class PipelinesTreeDataProvider
  implements vscode.TreeDataProvider<PipelineNode>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<PipelineNode | undefined | void>()
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event

  private readonly nodes: PipelineNode[]

  constructor() {
    this.nodes = [
      ...buildPipelineStatusDefs().map((def) => new PipelineStatusNode(def)),
      new PipelineSeparatorNode(),
      new WorkersEntryNode(),
    ]
  }

  getTreeItem(element: PipelineNode): vscode.TreeItem {
    return element
  }

  getChildren(element?: PipelineNode): vscode.ProviderResult<PipelineNode[]> {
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

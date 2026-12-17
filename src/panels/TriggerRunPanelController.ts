import * as vscode from "vscode"
import { describeFailure } from "../api/errors"
import { fetchWorkflows, TriggerWorkflowRunError, triggerWorkflowRun } from "../api/platformClient"
import { parseArgsJson } from "../integrations/workflows/triggerForm/triggerFormModel"
import {
  closeCurrentPreviewIfUnpinned,
  getAurelionColumn,
  markPanelAsPreview,
  rememberAurelionColumn,
} from "./panelLifecycle"
import { renderTriggerRunPanelHtml } from "./triggerRunPanelHtml"

type TriggerRunPanelControllerOptions = {
  extensionChannel: vscode.LogOutputChannel
  extensionUri: vscode.Uri
  /** Who starts the run: told to the backplane. */
  person: () => Promise<string>
}

/** Single-instance webview panel controller for the trigger workflow run form. */
export class TriggerRunPanelController implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined
  private messageDisposable: vscode.Disposable | undefined
  private readonly extensionChannel: vscode.LogOutputChannel
  private readonly extensionUri: vscode.Uri
  private readonly person: () => Promise<string>

  constructor(options: TriggerRunPanelControllerOptions) {
    this.extensionChannel = options.extensionChannel
    this.extensionUri = options.extensionUri
    this.person = options.person
  }

  /** Open the panel (create if not existing, reveal if already open). */
  openOrReveal(): void {
    if (this.panel !== undefined) {
      this.panel.reveal()
      return
    }

    // Preview-tab behavior: replace the current preview unless the user pinned
    // it. Drill-down parents (which were promoted via releaseCurrentPreview)
    // stay open.
    closeCurrentPreviewIfUnpinned()

    const panel = vscode.window.createWebviewPanel(
      "aurelion.triggerRunPanel",
      "Aurelion: Trigger Workflow Run",
      getAurelionColumn(),
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")],
      },
    )
    rememberAurelionColumn(panel.viewColumn)
    markPanelAsPreview(panel)

    this.panel = panel

    const nonce = _generateNonce()
    const scriptUri = panel.webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "media", "trigger-run-webview.js"),
    )
    const cspSource = panel.webview.cspSource

    panel.webview.html = renderTriggerRunPanelHtml(nonce, cspSource, scriptUri.toString())

    this.messageDisposable = panel.webview.onDidReceiveMessage((msg: unknown) => {
      void this._handleMessage(msg)
    })

    panel.onDidDispose(() => {
      this.messageDisposable?.dispose()
      this.messageDisposable = undefined
      this.panel = undefined
    })
  }

  /** Called when apiBaseUrl config changes — tell webview to reload workflows list. */
  notifyApiBaseChanged(): void {
    if (this.panel !== undefined) {
      void this.panel.webview.postMessage({ type: "reload" })
    }
  }

  private async _handleMessage(msg: unknown): Promise<void> {
    if (typeof msg !== "object" || msg === null) {
      return
    }
    const m = msg as Record<string, unknown>

    switch (m.type) {
      case "loadWorkflows":
        await this._handleLoadWorkflows()
        break

      case "submit":
        await this._handleSubmit(
          String(m.workflowName ?? ""),
          m.args as Record<string, unknown> | undefined,
        )
        break

      default:
        break
    }
  }

  private async _handleLoadWorkflows(): Promise<void> {
    try {
      const workflows = await fetchWorkflows()
      // One with a problem cannot be run.
      const names = workflows.filter((w) => w.problem === "").map((w) => w.name)
      void this.panel?.webview.postMessage({ type: "workflows", names })
    } catch (e) {
      this.extensionChannel.error("TriggerRunPanelController: fetchWorkflows failed", String(e))
      void this.panel?.webview.postMessage({
        type: "submitError",
        detail: `Failed to load workflows: ${describeFailure(e)}`,
      })
    }
  }

  private async _handleSubmit(
    workflowName: string,
    args: Record<string, unknown> | undefined,
  ): Promise<void> {
    // PII guard: log only the name, never args payload.
    this.extensionChannel.info("TriggerRunPanelController: submit", workflowName)

    // Defensive guard: re-validate args as a JSON object before POST.
    // Protects against tampered postMessage from a compromised webview.
    const argsForPost = args ?? {}
    const argsGuard = parseArgsJson(JSON.stringify(argsForPost))
    if (!argsGuard.ok) {
      void this.panel?.webview.postMessage({
        type: "submitError",
        detail: `Invalid args: ${argsGuard.error}`,
      })
      return
    }

    try {
      const response = await triggerWorkflowRun(workflowName, {
        args: argsForPost,
        by: await this.person(),
      })
      // Log only the run's id, not args.
      this.extensionChannel.info("TriggerRunPanelController: run created", response.id)
      void this.panel?.webview.postMessage({ type: "submitOk" })
      void vscode.commands.executeCommand("aurelion.refreshWorkflows")
      this.panel?.dispose()
    } catch (e) {
      if (e instanceof TriggerWorkflowRunError) {
        void this.panel?.webview.postMessage({
          type: "submitError",
          detail: e.detail,
        })
      } else {
        this.extensionChannel.error("TriggerRunPanelController: submit failed", String(e))
        void this.panel?.webview.postMessage({
          type: "submitError",
          detail: describeFailure(e),
        })
      }
    }
  }

  dispose(): void {
    this.messageDisposable?.dispose()
    this.messageDisposable = undefined
    this.panel?.dispose()
    this.panel = undefined
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function _generateNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
  let result = ""
  for (let i = 0; i < 32; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

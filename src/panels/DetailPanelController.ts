import * as vscode from "vscode"
import { describeFailure } from "../api/errors"
import {
  cancelPipelineRun,
  fetchApplications,
  fetchApplicationTarget,
  fetchCapabilities,
  fetchCapabilityGrants,
  fetchCapabilityMappings,
  fetchCartridgeDetail,
  fetchCartridgePipelines,
  fetchCartridgePolicies,
  fetchCustomers,
  fetchEmployeeRecordAttributes,
  fetchEmployeeRecordMatch,
  fetchEmployeeRecordMatches,
  fetchEmployeeRecords,
  fetchEmployment,
  fetchEmploymentsByPerson,
  fetchFeedbacks,
  fetchFindings,
  fetchLlmExecutionProfiles,
  fetchLlmModels,
  fetchMatchingConnectorInstances,
  fetchMitigations,
  fetchOrgUnits,
  fetchPersonAttributes,
  fetchPersons,
  fetchPipelineDetail,
  fetchPipelineRunDetail,
  fetchPipelineRuns,
  fetchPipelineSource,
  fetchPipelineStepDetail,
  fetchPipelines,
  fetchPlatformEvents,
  fetchPlatformLogs,
  fetchPrincipal,
  fetchPrincipalAttributes,
  fetchPrincipals,
  fetchScanRuns,
  fetchSodRuleConditions,
  fetchSodRules,
  fetchStepDetail,
  fetchWorkers,
  fetchWorkloadAttributes,
  fetchWorkloads,
  lockPrincipal,
  retryPipelineRun,
  setApplicationTarget,
  unlockPrincipal,
  updateApplication,
} from "../api/platformClient"
import type { ApplicationFromApi, PipelineRunStatus, PipelineRunSummaryFromApi } from "../api/types"
import type { AccessAnalysisCategoryFetcherName } from "../integrations/accessAnalysis/accessAnalysisCategories"
import { ACCESS_ANALYSIS_CATEGORIES } from "../integrations/accessAnalysis/accessAnalysisCategories"
import { buildTargetBlock, type FieldInput } from "../integrations/applications/targetForm"
import type { InventoryCategoryFetcherName } from "../integrations/inventory/inventoryCategories"
import {
  flattenOrgUnitsTree,
  INVENTORY_CATEGORIES,
} from "../integrations/inventory/inventoryCategories"
import { renderPanelHtml } from "./panelHtml"
import {
  closeCurrentPreviewIfUnpinned,
  getAurelionColumn,
  handleDrillDownFrom,
  markPanelAsPreview,
  rememberAurelionColumn,
} from "./panelLifecycle"
import type { PipelineActionMsg } from "./pipelineActionDispatch"
import { dispatchPipelineAction } from "./pipelineActionDispatch"
import type {
  AppBody,
  AppHeader,
  AppTargetForm,
  EditConfig,
  EntityHeader,
  PanelOpenArgs,
  PanelRow,
  Section,
} from "./types"

type InventoryFetcher = () => Promise<unknown[]>

const INVENTORY_FETCHERS: Record<InventoryCategoryFetcherName, InventoryFetcher> = {
  fetchCustomers: () => fetchCustomers(),
  fetchPrincipals: () => fetchPrincipals(),
  fetchPersons: () => fetchPersons({ limit: 1000, offset: 0 }).then((r) => r.items),
  fetchWorkloads: () => fetchWorkloads(),
  fetchOrgUnits: () => fetchOrgUnits().then((items) => flattenOrgUnitsTree(items)),
  fetchEmployeeRecords: async () => {
    const [records, matches, personsEnvelope, apps] = await Promise.all([
      fetchEmployeeRecords(),
      fetchEmployeeRecordMatches().catch(() => []),
      fetchPersons({ limit: 1000, offset: 0 }).catch(() => ({
        items: [],
        total: 0,
        limit: 1000,
        offset: 0,
      })),
      fetchApplications().catch(() => [] as ApplicationFromApi[]),
    ])
    const matchByRecord = new Map(matches.map((m) => [m.employee_record_id, m]))
    const personById = new Map(personsEnvelope.items.map((p) => [p.id, p]))
    const appById = new Map(apps.map((a) => [a.id, a]))
    return records.map((r) => {
      const match = matchByRecord.get(r.id)
      const person = match != null ? personById.get(match.person_id) : undefined
      const app = appById.get(r.application_id)
      return {
        ...r,
        _person_full_name: person != null ? person.full_name : "",
        _person_id: match != null ? match.person_id : "",
        _employment_id: match != null ? match.employment_id : "",
        _application_name: app != null ? app.name : "",
      }
    })
  },
}

type AccessAnalysisFetcher = () => Promise<unknown[]>

const ACCESS_ANALYSIS_FETCHERS: Record<AccessAnalysisCategoryFetcherName, AccessAnalysisFetcher> = {
  fetchCapabilities: () => fetchCapabilities(),
  fetchCapabilityMappings: () => fetchCapabilityMappings(),
  fetchCapabilityGrants: () => fetchCapabilityGrants(),
  fetchSodRules: () => fetchSodRules(),
  fetchFindings: () => fetchFindings(),
  fetchMitigations: () => fetchMitigations(),
  fetchScanRuns: () => fetchScanRuns(),
  fetchFeedbacks: () => fetchFeedbacks(),
}

import { levelsForMinimum } from "../integrations/logs/levelFilter"
import {
  accessAnalysisColumns,
  buildAccessAnalysisRows,
} from "./renderers/accessAnalysisListRenderer"
import {
  applicationColumns,
  buildApplicationBody,
  buildApplicationHeader,
  buildApplicationRows,
  buildConnectorSection,
  buildEditConfig,
  buildTargetForm,
} from "./renderers/applicationRenderer"
import {
  buildCartridgeEntityHeader,
  buildPipelinesSection,
  buildPoliciesSection,
} from "./renderers/cartridgeDetailRenderer"
import { buildEventsRows, eventsColumns } from "./renderers/eventsListRenderer"
import {
  buildInventoryRows,
  inventoryColumns,
  TS_FILTERED_CATEGORY_KEYS,
} from "./renderers/inventoryListRenderer"
import {
  buildItemDetailRows,
  buildSodConditionsSection,
  itemDetailColumns,
} from "./renderers/itemDetailRenderer"
import {
  buildLlmModelProfilesSection,
  buildLlmModelRows,
  llmModelColumns,
} from "./renderers/llmModelRenderer"
import { buildLogsRows, logsColumns } from "./renderers/logsListRenderer"
import type { DagDescriptor } from "./renderers/pipelineDefinitionDetailRenderer"
import {
  buildPipelineDefinitionDag,
  buildPipelineDefinitionEntityHeader,
  buildPipelineDefinitionRunsSection,
  buildPipelineDefinitionTriggersSection,
} from "./renderers/pipelineDefinitionDetailRenderer"
import {
  buildPipelineDefinitionsRows,
  pipelineDefinitionsColumns,
} from "./renderers/pipelineDefinitionsListRenderer"
import {
  buildPipelineRunArgsSection,
  buildPipelineRunDag,
  buildPipelineRunEntityHeader,
  TERMINAL_RUN_STATUSES,
} from "./renderers/pipelineRunDetailRenderer"
import { pickRunListRenderer } from "./renderers/pipelineRunsListRenderer"
import {
  buildPipelineStepDetailHeaderRows,
  pipelineStepDetailHeaderColumns,
} from "./renderers/pipelineStepDetailRenderer"
import {
  buildProcessSections,
  buildWorkersOverviewHeader,
} from "./renderers/workersOverviewRenderer"

export type { PanelOpenArgs }

export interface DetailPanelControllerOptions {
  readonly extensionChannel: vscode.LogOutputChannel
  readonly refreshSecondsProvider: () => number
  readonly extensionUri: vscode.Uri
}

type PanelEntry = {
  panel: vscode.WebviewPanel
  timer: ReturnType<typeof setInterval> | undefined
  insertionOrder: number
  messageDisposable?: vscode.Disposable
  /**
   * Stable hash of the last successful payload posted to the webview.
   * Used by silent (timer-driven) refreshes to skip the message when
   * the data hasn't changed — that's what prevents the periodic
   * blink on auto-refreshing run / runs panels.
   */
  lastPayloadHash?: string
}

/**
 * Deterministic stringify with sorted object keys. Used as a cheap
 * "did the payload change?" check before re-rendering an auto-
 * refreshing panel.
 */
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      const sorted: Record<string, unknown> = {}
      const obj = val as Record<string, unknown>
      for (const k of Object.keys(obj).sort()) {
        sorted[k] = obj[k]
      }
      return sorted
    }
    return val
  })
}

const MAX_PANELS = 8

export class DetailPanelController implements vscode.Disposable {
  private readonly panels = new Map<string, PanelEntry>()
  private insertionCounter = 0
  private readonly extensionChannel: vscode.LogOutputChannel
  private readonly refreshSecondsProvider: () => number
  private readonly extensionUri: vscode.Uri
  // Maps panel key → last fetched raw items (for row-click drill-down)
  private readonly _itemCache = new Map<string, Record<string, unknown>[]>()
  /**
   * Pagination state, keyed by the same `${kind}:${ctxKey}` key as `panels`.
   * Cleared with the panel.
   */
  private readonly _pageState = new Map<string, { runsPage: number }>()
  private static readonly PIPELINE_RUNS_PAGE_SIZE = 20

  constructor(options: DetailPanelControllerOptions) {
    this.extensionChannel = options.extensionChannel
    this.refreshSecondsProvider = options.refreshSecondsProvider
    this.extensionUri = options.extensionUri
  }

  openOrReveal(
    args: PanelOpenArgs,
    opts?: { drillDown?: boolean; fromPanel?: vscode.WebviewPanel },
  ): void {
    const key = `${args.kind}:${args.ctxKey}`
    const existing = this.panels.get(key)

    if (existing) {
      existing.panel.reveal(existing.panel.viewColumn ?? getAurelionColumn())
      void this._refresh(key, args)
      return
    }

    // Preview-tab behavior:
    //  - drillDown from current preview: promote parent, new panel = preview
    //  - drill-down from already-promoted parent (sibling navigation): close
    //    previous sibling preview, new panel = preview
    //  - non-drill-down (treeview/command): always close current preview
    if (opts?.drillDown === true) {
      handleDrillDownFrom(opts.fromPanel)
    } else {
      closeCurrentPreviewIfUnpinned()
    }

    // Enforce cap
    if (this.panels.size >= MAX_PANELS) {
      this._disposeOldest()
    }

    const panel = vscode.window.createWebviewPanel(
      "aurelionDetail",
      this._titleForArgs(args),
      getAurelionColumn(),
      { enableScripts: true, retainContextWhenHidden: true },
    )
    rememberAurelionColumn(panel.viewColumn)
    markPanelAsPreview(panel)

    const nonce = this._nonce()
    const scriptUri = panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "panel-webview.js"))
      .toString()
    const cytoscapeUri = panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "cytoscape.min.js"))
      .toString()
    const dagreUri = panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "dagre.min.js"))
      .toString()
    const cytoscapeDagreUri = panel.webview
      .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "cytoscape-dagre.js"))
      .toString()
    panel.webview.html = renderPanelHtml({
      nonce,
      cspSource: panel.webview.cspSource,
      scriptUri,
      cytoscapeUri,
      dagreUri,
      cytoscapeDagreUri,
    })

    const entry: PanelEntry = {
      panel,
      timer: undefined,
      insertionOrder: this.insertionCounter++,
    }

    this.panels.set(key, entry)

    entry.messageDisposable = panel.webview.onDidReceiveMessage(
      async (msg: {
        type: string
        appId?: string
        payload?: Record<string, unknown>
        id?: string
        verb?: string
        runId?: string
        section?: string
        stepName?: string
        stepId?: string | null
        message?: string
        tab?: string
        text?: string
        actionId?: string
        value?: string
        delta?: number
        inputs?: Record<string, FieldInput>
      }) => {
        if (msg.type === "copy-to-clipboard" && typeof msg.text === "string") {
          await vscode.env.clipboard.writeText(msg.text)
          return
        }
        if (msg.type === "refresh") {
          void this._refresh(key, args)
          return
        }
        if (
          msg.type === "target-save" &&
          typeof msg.appId === "string" &&
          typeof msg.inputs === "object" &&
          msg.inputs !== null
        ) {
          await this._saveTarget(entry.panel, key, args, msg.appId, msg.inputs)
          return
        }
        if (msg.type === "install-agent" && typeof msg.appId === "string") {
          await vscode.commands.executeCommand("aurelion.installAgent", { appId: msg.appId })
          return
        }
        if (msg.type === "entity-action" && typeof msg.actionId === "string") {
          const m = /^principal-lock-toggle:(.+)$/.exec(msg.actionId)
          if (m) {
            const principalId = m[1]
            const shouldLock = msg.value === "true"
            try {
              if (shouldLock) {
                await lockPrincipal(principalId)
              } else {
                await unlockPrincipal(principalId)
              }
              void this._refresh(key, args)
            } catch (err) {
              this.extensionChannel.error(
                `DetailPanelController: principal lock toggle failed`,
                String(err),
              )
              void entry.panel.webview.postMessage({
                type: "error",
                message: describeFailure(err),
              })
            }
          }
          return
        }
        if (msg.type === "dagWarning" && typeof msg.message === "string") {
          this.extensionChannel.warn(`[DAG] ${msg.message}`)
          return
        }
        if (msg.type === "dagNodeClick" && typeof msg.stepName === "string") {
          this.extensionChannel.info(
            `DetailPanelController: dagNodeClick step="${msg.stepName}" panel="${key}"`,
          )
          // Lazy fetch for run-detail DAG node click. When stepId is null
          // (orphan node — step never executed), the webview already has the
          // sentinel including planned `definition_args` and renders it
          // directly; we skip the round-trip and don't send `dagNodeDetail`
          // (which would overwrite the richer client-side payload).
          if (args.kind === "pipelineRunDetail") {
            const stepId = msg.stepId ?? null
            const stepName = msg.stepName
            if (stepId === null) {
              // No-op — webview handles orphan node locally.
            } else {
              try {
                const detail = await fetchStepDetail(args.runId, stepId)
                void entry.panel.webview.postMessage({
                  type: "dagNodeDetail",
                  stepName,
                  detail: {
                    args: detail.args,
                    result: detail.result,
                    error: detail.error,
                    status: detail.status,
                    attempt: detail.attempt,
                    started_at: detail.started_at,
                    finished_at: detail.finished_at,
                  },
                })
              } catch (err) {
                this.extensionChannel.error(
                  `DetailPanelController: fetchStepDetail error for step=${stepId}`,
                  String(err),
                )
                void entry.panel.webview.postMessage({
                  type: "dagNodeDetail",
                  stepName,
                  error: describeFailure(err),
                })
              }
            }
          }
          return
        }
        if (
          msg.type === "pipelineAction" &&
          (msg.verb === "cancel" || msg.verb === "retry") &&
          typeof msg.runId === "string"
        ) {
          const actionMsg: PipelineActionMsg = {
            verb: msg.verb,
            runId: msg.runId,
          }
          await dispatchPipelineAction(
            {
              cancelFn: cancelPipelineRun,
              retryFn: retryPipelineRun,
              confirm: async (prompt) => {
                const answer = await vscode.window.showWarningMessage(
                  prompt,
                  { modal: true },
                  "Confirm",
                )
                return answer === "Confirm"
              },
              showInfo: (message) => {
                void vscode.window.showInformationMessage(message)
              },
              showError: (message) => {
                void vscode.window.showErrorMessage(message)
              },
              logError: (message) => {
                this.extensionChannel.error(`DetailPanelController: pipeline action error`, message)
              },
              refresh: () => {
                void this._refresh(key, args)
              },
            },
            actionMsg,
          )
        }
        if (msg.type === "patch" && msg.appId && msg.payload) {
          try {
            await updateApplication(msg.appId, msg.payload)
            void this._refresh(key, args)
          } catch (err) {
            this.extensionChannel.error(
              `DetailPanelController: patch error for ${key}`,
              String(err),
            )
            void entry.panel.webview.postMessage({
              type: "error",
              message: describeFailure(err),
            })
          }
        }
        if (
          msg.type === "stepClick" &&
          msg.section === "cartridgePipeline" &&
          typeof msg.id === "string" &&
          msg.id.length > 0 &&
          args.kind === "cartridge"
        ) {
          // Pipelines section in a Cartridge panel — open the same panel
          // the Pipelines → Definitions list opens (full DAG, triggers,
          // schema). row.id is already the pipeline-registry name.
          this.openOrReveal(
            {
              kind: "pipelineDefinitionDetail",
              ctxKey: `pipeline-def:${msg.id}`,
              name: msg.id,
            },
            { drillDown: true, fromPanel: entry.panel },
          )
          return
        }
        if (
          msg.type === "stepClick" &&
          msg.section === "pipelineDefinitionRun" &&
          typeof msg.id === "string" &&
          msg.id.length > 0 &&
          args.kind === "pipelineDefinitionDetail"
        ) {
          // Runs section in the definition panel — drill into the run.
          const runs = this._itemCache.get(key) ?? []
          const run = runs.find((r) => String(r.id) === msg.id)
          if (!run) {
            return
          }
          this.openOrReveal(
            {
              kind: "pipelineRunDetail",
              ctxKey: `run:${msg.id}`,
              runId: msg.id,
              pipelineName: String(run.pipeline_name ?? args.name),
              status: run.status as PipelineRunStatus | undefined,
            },
            { drillDown: true, fromPanel: entry.panel },
          )
          return
        }
        if (
          msg.type === "itemClick" &&
          typeof msg.id === "string" &&
          msg.id.length > 0 &&
          args.kind === "workers"
        ) {
          // Slot row in a process accordion — drill into the run that
          // slot currently holds. Cache stores the WorkerSummary list
          // keyed by worker_id (row id).
          const slots = this._itemCache.get(key) ?? []
          const slot = slots.find((s) => String(s.worker_id) === msg.id)
          const runId = slot?.current_run_id
          const pipelineName = slot?.current_pipeline_name
          if (typeof runId !== "string" || runId.length === 0) {
            return
          }
          this.openOrReveal(
            {
              kind: "pipelineRunDetail",
              ctxKey: `run:${runId}`,
              runId,
              pipelineName: typeof pipelineName === "string" ? pipelineName : runId.slice(0, 8),
              status: "running" as PipelineRunStatus,
            },
            { drillDown: true, fromPanel: entry.panel },
          )
          return
        }
        if (
          msg.type === "pageChange" &&
          msg.section === "pipelineDefinitionRun" &&
          args.kind === "pipelineDefinitionDetail" &&
          (msg.delta === 1 || msg.delta === -1)
        ) {
          const cur = this._pageState.get(key)?.runsPage ?? 0
          const next = Math.max(0, cur + msg.delta)
          if (next === cur) {
            return
          }
          this._pageState.set(key, { runsPage: next })
          void this._refresh(key, args)
          return
        }
        if (msg.type === "itemClick" && msg.id) {
          if (args.kind === "pipelineRuns") {
            const runs = this._itemCache.get(key) ?? []
            const run = runs.find((r) => String(r.id) === msg.id)
            if (!run) {
              return
            }
            this.openOrReveal(
              {
                kind: "pipelineRunDetail",
                ctxKey: `run:${msg.id}`,
                runId: msg.id,
                pipelineName: String(run.pipeline_name ?? msg.id.slice(0, 8)),
                status: run.status as PipelineRunStatus | undefined,
              },
              { drillDown: true, fromPanel: entry.panel },
            )
            return
          }
          if (args.kind === "pipelineDefinitions") {
            this.openOrReveal(
              {
                kind: "pipelineDefinitionDetail",
                ctxKey: `pipeline-def:${msg.id}`,
                name: msg.id,
              },
              { drillDown: true, fromPanel: entry.panel },
            )
            return
          }
          const items = this._itemCache.get(key) ?? []
          const item = items.find(
            (it) => String(it.id) === msg.id || String(it.external_id) === msg.id,
          )
          if (!item) {
            return
          }
          const parentKind =
            args.kind === "inventory" || args.kind === "accessAnalysis" ? args.kind : undefined
          if (!parentKind) {
            return
          }
          const categoryKey = (args as { categoryKey?: string }).categoryKey ?? ""
          const label = String(
            item.name ??
              item.slug ??
              item.code ??
              item.username ??
              item.external_id ??
              msg.id.slice(0, 8),
          )
          this.openOrReveal(
            {
              kind: "itemDetail",
              ctxKey: `item:${msg.id}`,
              parentKind,
              categoryKey,
              itemId: msg.id,
              label,
              item,
            },
            { drillDown: true, fromPanel: entry.panel },
          )
        }
      },
    )

    panel.onDidDispose(() => {
      this._cleanup(key)
    })

    // Start auto-refresh if needed. Timer ticks are silent — they
    // only post an update message when the payload changed, so the
    // panel never blinks on an unchanged refresh.
    const refreshSecs = this._refreshSecsForArgs(args)
    if (refreshSecs !== null) {
      entry.timer = setInterval(() => {
        void this._refresh(key, args, { silent: true })
      }, refreshSecs * 1000)
    }

    // Initial load — loud so the user sees the "Loading…" state.
    void this._refresh(key, args)
  }

  /**
   * Saves the connection block the panel's form sent. The form's text is
   * parsed here, against the fields the backplane described; problems go
   * back to the form, field by field or as one sentence.
   */
  private async _saveTarget(
    panel: vscode.WebviewPanel,
    key: string,
    args: PanelOpenArgs,
    appId: string,
    inputs: Record<string, FieldInput>,
  ): Promise<void> {
    try {
      const target = await fetchApplicationTarget(appId)
      const built = buildTargetBlock(target.fields, inputs)
      if (!built.ok) {
        void panel.webview.postMessage({ type: "target-errors", errors: built.errors })
        return
      }
      await setApplicationTarget(appId, built.block)
    } catch (err) {
      this.extensionChannel.error(`DetailPanelController: target save for ${appId}`, String(err))
      void panel.webview.postMessage({ type: "target-errors", message: describeFailure(err) })
      return
    }
    void vscode.window.showInformationMessage("Connection saved.")
    await this._refresh(key, args)
  }

  async refresh(key: string): Promise<void> {
    const entry = this.panels.get(key)
    if (!entry) {
      return
    }
    await this._refreshByEntry(key, entry)
  }

  /** Closes the panel open under `key`, if any — e.g. for an entity just deleted. */
  close(key: string): void {
    this.panels.get(key)?.panel.dispose()
  }

  refreshAll(): void {
    for (const key of this.panels.keys()) {
      const entry = this.panels.get(key)
      if (entry) {
        void this._refreshByEntry(key, entry)
      }
    }
  }

  restartAllTimers(): void {
    for (const [key, entry] of this.panels.entries()) {
      if (entry.timer !== undefined) {
        clearInterval(entry.timer)
        entry.timer = undefined
      }
      const args = this._argsCache.get(key)
      if (!args) {
        continue
      }
      const refreshSecs = this._refreshSecsForArgs(args)
      if (refreshSecs !== null) {
        entry.timer = setInterval(() => {
          void this._refresh(key, args, { silent: true })
        }, refreshSecs * 1000)
      }
    }
  }

  dispose(): void {
    for (const [key, entry] of this.panels.entries()) {
      if (entry.timer !== undefined) {
        clearInterval(entry.timer)
      }
      try {
        entry.panel.dispose()
      } catch (err) {
        this.extensionChannel.error(`DetailPanelController: dispose error for ${key}`, String(err))
      }
    }
    this.panels.clear()
    this._argsCache.clear()
    this._itemCache.clear()
  }

  // ─── Private ─────────────────────────────────────────────────────────────────

  // Store args alongside panels for refresh/restartAllTimers
  private readonly _argsCache = new Map<string, PanelOpenArgs>()

  private _titleForArgs(args: PanelOpenArgs): string {
    switch (args.kind) {
      case "application":
        return `Application: ${args.appName}`
      case "inventory":
        return args.label
      case "events":
        return `Events · ${args.domain}`
      case "logs":
        return `Logs · ${args.minLevel}+`
      case "accessAnalysis":
        return args.label
      case "itemDetail":
        return args.label
      case "llmModel":
        return `LLM Model: ${args.label}`
      case "llmModelsList":
        return "LLM Models"
      case "pipelineRuns":
        return `Pipeline runs · ${args.label}`
      case "pipelineRunDetail":
        return `Run · ${args.pipelineName} · ${args.runId.slice(0, 8)}`
      case "pipelineStepDetail":
        return `Step · ${args.pipelineName} · ${args.stepName}`
      case "pipelineDefinitions":
        return "Pipeline definitions"
      case "pipelineDefinitionDetail":
        return `Pipeline · ${args.name}`
      case "cartridge":
        return `Cartridge · ${args.label}`
      case "workers":
        return "Workers"
    }
  }

  private _refreshSecsForArgs(args: PanelOpenArgs): number | null {
    if (args.kind === "events" || args.kind === "logs" || args.kind === "pipelineRuns") {
      return this.refreshSecondsProvider()
    }
    if (args.kind === "pipelineRunDetail") {
      return args.status !== undefined && TERMINAL_RUN_STATUSES.has(args.status)
        ? null
        : this.refreshSecondsProvider()
    }
    if (args.kind === "llmModel") {
      return null
    }
    if (args.kind === "pipelineStepDetail") {
      return null
    }
    if (args.kind === "pipelineDefinitions" || args.kind === "pipelineDefinitionDetail") {
      return null
    }
    if (args.kind === "workers") {
      // Workers overview is live — auto-refresh on the same cadence
      // the user picked for runs panels.
      return this.refreshSecondsProvider()
    }
    return null
  }

  private _disposeOldest(): void {
    let oldestKey: string | undefined
    let oldestOrder = Infinity

    for (const [key, entry] of this.panels.entries()) {
      if (entry.insertionOrder < oldestOrder) {
        oldestOrder = entry.insertionOrder
        oldestKey = key
      }
    }

    if (oldestKey !== undefined) {
      const entry = this.panels.get(oldestKey)
      if (entry) {
        if (entry.timer !== undefined) {
          clearInterval(entry.timer)
        }
        entry.messageDisposable?.dispose()
        try {
          entry.panel.dispose()
        } catch {
          // ignore
        }
      }
      this.panels.delete(oldestKey)
      this._argsCache.delete(oldestKey)
      this._itemCache.delete(oldestKey)
      this._pageState.delete(oldestKey)
    }
  }

  private _cleanup(key: string): void {
    const entry = this.panels.get(key)
    if (entry?.timer !== undefined) {
      clearInterval(entry.timer)
    }
    entry?.messageDisposable?.dispose()
    this.panels.delete(key)
    this._argsCache.delete(key)
    this._itemCache.delete(key)
    this._pageState.delete(key)
  }

  private _nonce(): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
    let result = ""
    for (let i = 0; i < 32; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length))
    }
    return result
  }

  private async _refresh(
    key: string,
    args: PanelOpenArgs,
    opts: { silent?: boolean } = {},
  ): Promise<void> {
    const entry = this.panels.get(key)
    if (!entry) {
      return
    }

    // Cache args for future refresh calls
    this._argsCache.set(key, args)

    const silent = opts.silent === true

    // Loud refreshes (initial load + manual user-triggered) put the
    // panel into a visible loading state. Silent refreshes (timer-
    // driven polling) must NOT touch the visible state — otherwise
    // the table flashes empty every poll interval.
    if (!silent) {
      void entry.panel.webview.postMessage({ type: "loading" })
    }

    try {
      const {
        rows,
        columns,
        filters,
        filterByTs,
        extraSections,
        editConfig,
        dag,
        dagIsRunDag,
        appHeader,
        appBody,
        appTarget,
        entityHeader,
        sourceCode,
        sourceLanguage,
      } = await this._fetchAndBuild(args)
      const showRefresh = args.kind === "inventory"
      const payload = {
        type: "update" as const,
        columns,
        rows,
        filters,
        filterByTs,
        extraSections,
        editConfig,
        dag,
        dagIsRunDag,
        appHeader,
        appBody,
        appTarget,
        entityHeader,
        sourceCode,
        sourceLanguage,
        showRefresh,
      }

      // Skip the postMessage entirely when the silent payload matches
      // the last one we sent — that's the no-blink path.
      const hash = stableStringify(payload)
      if (silent && entry.lastPayloadHash === hash) {
        return
      }
      entry.lastPayloadHash = hash

      if (!silent) {
        void entry.panel.webview.postMessage({ type: "clear-tabs" })
      }
      void entry.panel.webview.postMessage(payload)
    } catch (err) {
      this.extensionChannel.error(`DetailPanelController: fetch error for ${key}`, String(err))
      if (!silent) {
        void entry.panel.webview.postMessage({
          type: "error",
          message: describeFailure(err),
        })
      }
    }
  }

  private async _refreshByEntry(key: string, _entry: PanelEntry): Promise<void> {
    const args = this._argsCache.get(key)
    if (!args) {
      return
    }
    await this._refresh(key, args)
  }

  private async _fetchAndBuild(args: PanelOpenArgs): Promise<{
    rows: PanelRow[]
    columns: string[]
    filters?: Array<{
      label: string
      columnIndex: number
      kind?: "text" | "toggleNonEmpty"
    }>
    filterByTs?: boolean
    extraSections?: Section[]
    editConfig?: EditConfig
    dag?: DagDescriptor
    dagIsRunDag?: boolean
    appHeader?: AppHeader
    appBody?: AppBody
    appTarget?: AppTargetForm
    entityHeader?: EntityHeader
    sourceCode?: string
    sourceLanguage?: string
  }> {
    switch (args.kind) {
      case "application": {
        const [apps, connectors, target] = await Promise.all([
          fetchApplications(),
          fetchMatchingConnectorInstances(args.appId, {
            onlineOnly: false,
          }).catch((): [] => []),
          fetchApplicationTarget(args.appId).catch((err: unknown) => {
            this.extensionChannel.error(
              `DetailPanelController: target of ${args.appId}`,
              String(err),
            )
            return describeFailure(err)
          }),
        ])
        const app = apps.find((a) => a.id === args.appId)
        if (!app) {
          throw new Error(`Application not found: ${args.appId}`)
        }
        const typedApp = app as ApplicationFromApi
        const data = { app: typedApp, connectors }
        return {
          rows: buildApplicationRows(data),
          columns: applicationColumns(),
          extraSections: [buildConnectorSection(connectors)],
          appTarget: buildTargetForm(
            args.appId,
            target,
            connectors.some((c) => c.operations.includes("install")),
          ),
          editConfig: buildEditConfig(typedApp),
          appHeader: buildApplicationHeader(typedApp),
          appBody: buildApplicationBody(typedApp),
        }
      }

      case "inventory": {
        const catDef = INVENTORY_CATEGORIES.find((c) => c.key === args.categoryKey)
        if (!catDef) {
          throw new Error(`Unknown inventory category: ${args.categoryKey}`)
        }
        const fetcherName = catDef.fetcherName as InventoryCategoryFetcherName
        const fetcher = INVENTORY_FETCHERS[fetcherName]
        const panelKey = `${args.kind}:${args.ctxKey}`

        let items = await fetcher()

        if (args.categoryKey === "employees") {
          const personsEnvelope = await fetchPersons({
            limit: 1000,
            offset: 0,
          }).catch(() => ({
            items: [] as import("../api/types").PersonFromApi[],
            total: 0,
            limit: 1000,
            offset: 0,
          }))
          const personMap = new Map(personsEnvelope.items.map((p) => [p.id, p]))
          items = (items as Record<string, unknown>[]).map((emp) => {
            const personId = emp.person_id as string | undefined
            const person = personId ? personMap.get(personId) : undefined
            return { ...emp, _person_full_name: person?.full_name ?? "" }
          })
        }

        this._itemCache.set(panelKey, items as Record<string, unknown>[])
        const cols = inventoryColumns(args.categoryKey)
        const nameFilters: Array<{
          label: string
          columnIndex: number
          kind?: "text" | "toggleNonEmpty"
        }> = (() => {
          switch (args.categoryKey) {
            case "persons":
              return [{ label: "Full Name", columnIndex: cols.indexOf("Full Name") }]
            case "employees":
              return [{ label: "Person", columnIndex: cols.indexOf("Person") }]
            case "orgUnits":
            case "customers":
            case "principals":
            case "workloads":
              return [{ label: "Name", columnIndex: cols.indexOf("Name") }]
            case "employeeRecords":
              return [
                { label: "Person", columnIndex: cols.indexOf("Person") },
                {
                  label: "Application",
                  columnIndex: cols.indexOf("Application"),
                },
                {
                  label: "Has person mapped",
                  columnIndex: cols.indexOf("Person"),
                  kind: "toggleNonEmpty",
                },
              ]
            default:
              return []
          }
        })()
        return {
          rows: buildInventoryRows(args.categoryKey, items),
          columns: cols,
          filters: nameFilters.length > 0 ? nameFilters : undefined,
          filterByTs: TS_FILTERED_CATEGORY_KEYS.has(args.categoryKey),
        }
      }

      case "accessAnalysis": {
        const catDef = ACCESS_ANALYSIS_CATEGORIES.find((c) => c.key === args.categoryKey)
        if (!catDef) {
          throw new Error(`Unknown access analysis category: ${args.categoryKey}`)
        }
        const fetcherName = catDef.fetcherName as AccessAnalysisCategoryFetcherName
        const fetcher = ACCESS_ANALYSIS_FETCHERS[fetcherName]
        const items = await fetcher()
        const panelKey = `${args.kind}:${args.ctxKey}`
        this._itemCache.set(panelKey, items as Record<string, unknown>[])
        return {
          rows: buildAccessAnalysisRows(args.categoryKey, items),
          columns: accessAnalysisColumns(),
        }
      }

      case "itemDetail": {
        const extraSections: Section[] = []

        // Strip synthetic enrichment fields before rendering main detail rows
        const cleanItem = Object.fromEntries(
          Object.entries(args.item).filter(([k]) => !k.startsWith("_")),
        )

        if (args.categoryKey === "sodRules" && typeof args.item.id === "number") {
          const [conditions, caps] = await Promise.all([
            fetchSodRuleConditions(args.item.id as number),
            fetchCapabilities(),
          ])
          extraSections.push(buildSodConditionsSection(conditions, caps))
        }

        if (args.categoryKey === "persons" && typeof args.item.id === "string") {
          const personId = args.item.id
          const personExternalId = (args.item.external_id as string | undefined) ?? ""
          const personFullName = (args.item.full_name as string | undefined) ?? personExternalId

          const [attrs, employments, orgUnits] = await Promise.all([
            fetchPersonAttributes(personId).catch(() => []),
            fetchEmploymentsByPerson(personId).catch(() => []),
            fetchOrgUnits().catch(() => []),
          ])

          const orgUnitNameById = new Map<string, string>()
          for (const ou of orgUnits) {
            orgUnitNameById.set(ou.id, ou.name)
          }

          const entityHeader: EntityHeader = {
            title: personFullName,
            fields: [
              { label: "Local ID", value: personId },
              { label: "External ID", value: personExternalId },
            ],
          }

          extraSections.push({
            title: "Attributes",
            columns: ["Key", "Value"],
            rows:
              attrs.length > 0
                ? attrs.map((a) => ({
                    id: a.id,
                    cells: [
                      { kind: "kv" as const, value: a.key },
                      { kind: "text" as const, value: a.value },
                    ],
                  }))
                : [
                    {
                      id: "no-attrs",
                      cells: [
                        { kind: "text" as const, value: "No attributes" },
                        { kind: "text" as const, value: "" },
                      ],
                    },
                  ],
          })

          extraSections.push({
            title: "Employments",
            columns: ["Code", "Start", "End", "Org Unit", "Description"],
            rows:
              employments.length > 0
                ? employments.map((e) => ({
                    id: e.id,
                    meta: e.end_date != null ? { tone: "closed" } : undefined,
                    cells: [
                      { kind: "badge" as const, value: e.code },
                      {
                        kind: "text" as const,
                        value: (e.start_date ?? "").slice(0, 10),
                      },
                      {
                        kind: "text" as const,
                        value: e.end_date != null ? e.end_date.slice(0, 10) : "—",
                      },
                      {
                        kind: "text" as const,
                        value:
                          e.org_unit_id != null
                            ? (orgUnitNameById.get(e.org_unit_id) ?? e.org_unit_id)
                            : "—",
                      },
                      { kind: "text" as const, value: e.description ?? "" },
                    ],
                  }))
                : [
                    {
                      id: "no-employments",
                      cells: [
                        { kind: "text" as const, value: "No employments" },
                        { kind: "text" as const, value: "" },
                        { kind: "text" as const, value: "" },
                        { kind: "text" as const, value: "" },
                        { kind: "text" as const, value: "" },
                      ],
                    },
                  ],
          })

          return {
            rows: [],
            columns: [],
            extraSections,
            entityHeader,
          }
        }

        if (args.categoryKey === "principals" && typeof args.item.id === "string") {
          const principalId = args.item.id
          // Read the principal fresh on every render so lock/unlock
          // toggles see the actual current state, not the cached row
          // captured when the user clicked into the list.
          const fresh = await fetchPrincipal(principalId).catch(() => null)
          const externalId = ((fresh?.external_id ?? args.item.external_id) as string) ?? ""
          const kind = ((fresh?.kind ?? args.item.kind) as string) ?? ""
          const status = ((fresh?.status ?? args.item.status) as string) ?? ""
          const isLocked = fresh != null ? fresh.is_locked === true : args.item.is_locked === true
          const empId =
            fresh?.principal_employment_id ??
            (args.item.principal_employment_id as string | null | undefined) ??
            null
          const wlId =
            fresh?.principal_workload_id ??
            (args.item.principal_workload_id as string | null | undefined) ??
            null
          const custId =
            fresh?.principal_customer_id ??
            (args.item.principal_customer_id as string | null | undefined) ??
            null

          const [attrs, persEnv, workloads, customers] = await Promise.all([
            fetchPrincipalAttributes(principalId).catch(() => []),
            empId != null
              ? fetchPersons({ limit: 1000, offset: 0 }).catch(() => ({
                  items: [],
                  total: 0,
                  limit: 1000,
                  offset: 0,
                }))
              : Promise.resolve({
                  items: [],
                  total: 0,
                  limit: 1000,
                  offset: 0,
                }),
            wlId != null
              ? fetchWorkloads().catch(() => [])
              : Promise.resolve([] as import("../api/types").WorkloadFromApi[]),
            custId != null
              ? fetchCustomers().catch(() => [])
              : Promise.resolve([] as import("../api/types").CustomerFromApi[]),
          ])

          // Employment kind: resolve via the employment → person link.
          const employment = empId != null ? await fetchEmployment(empId).catch(() => null) : null
          const person =
            employment != null
              ? (persEnv.items.find((p) => p.id === employment.person_id) ?? null)
              : null
          const workload = wlId != null ? (workloads.find((w) => w.id === wlId) ?? null) : null
          const customer = custId != null ? (customers.find((c) => c.id === custId) ?? null) : null

          const bodyLabel =
            kind === "employment"
              ? "Employment"
              : kind === "workload"
                ? "Workload"
                : kind === "customer"
                  ? "Customer"
                  : "Body"
          let bodyValue = "—"
          let bodySubline: string | null = null
          if (kind === "employment" && employment != null) {
            const who = person != null ? person.full_name : `${employment.person_id.slice(0, 8)}…`
            bodyValue = `${who} · ${employment.code}`
            bodySubline = empId
          } else if (kind === "workload" && workload != null) {
            bodyValue = workload.name || workload.external_id
            bodySubline = wlId
          } else if (kind === "customer" && customer != null) {
            bodyValue = customer.external_id
            bodySubline = custId
          }

          const fields: EntityHeader["fields"] = [
            { label: "Local ID", value: principalId },
            { label: "External ID", value: externalId },
            {
              label: "Kind",
              value: kind || "—",
              display: "badge",
              tone: kind || undefined,
            },
            { label: "Status", value: status || "—" },
            {
              label: "",
              value: isLocked ? "true" : "false",
              display: "toggle",
              actionId: `principal-lock-toggle:${principalId}`,
              onLabel: "Locked",
              offLabel: "Unlocked",
              onTone: "danger",
              offTone: "muted",
            },
          ]
          fields.push({
            label: bodyLabel,
            value: bodyValue,
            subline: bodySubline != null ? { value: bodySubline } : undefined,
          })

          const entityHeader: EntityHeader = {
            title: externalId || "Principal",
            fields,
          }

          extraSections.push({
            title: "Attributes",
            columns: ["Key", "Value"],
            rows:
              attrs.length > 0
                ? attrs.map((a) => ({
                    id: a.id,
                    cells: [
                      { kind: "kv" as const, value: a.key },
                      { kind: "text" as const, value: a.value },
                    ],
                  }))
                : [
                    {
                      id: "no-attrs",
                      cells: [
                        { kind: "text" as const, value: "No attributes" },
                        { kind: "text" as const, value: "" },
                      ],
                    },
                  ],
          })

          return {
            rows: [],
            columns: [],
            extraSections,
            entityHeader,
          }
        }

        if (args.categoryKey === "employeeRecords" && typeof args.item.id === "string") {
          const recordId = args.item.id
          const externalId = (args.item.external_id as string | undefined) ?? ""
          const description = (args.item.description as string | undefined) ?? ""
          const applicationId = (args.item.application_id as string | undefined) ?? ""

          const [attrs, match, apps] = await Promise.all([
            fetchEmployeeRecordAttributes(recordId).catch(() => []),
            fetchEmployeeRecordMatch(recordId).catch(() => null),
            fetchApplications().catch(() => [] as ApplicationFromApi[]),
          ])

          const application = apps.find((a) => a.id === applicationId) ?? null

          const matchedPerson =
            match != null
              ? await fetchPersons({ limit: 1000, offset: 0 })
                  .then((r) => r.items.find((p) => p.id === match.person_id) ?? null)
                  .catch(() => null)
              : null

          const fields: EntityHeader["fields"] = [
            { label: "Local ID", value: recordId },
            { label: "External ID", value: externalId },
            {
              label: "Application",
              value: application != null ? application.name : "—",
              subline: applicationId ? { value: applicationId } : undefined,
            },
          ]
          if (match != null) {
            fields.push({
              label: "Person",
              value: matchedPerson != null ? matchedPerson.full_name : "—",
              subline: { value: match.person_id },
            })
            fields.push({
              label: "Employment",
              value: match.matched_via_determinator ? "auto-matched" : "manual",
              subline: { value: match.employment_id },
            })
          } else {
            fields.push({ label: "Person", value: "— (unmatched)" })
          }
          if (description) {
            fields.push({ label: "Description", value: description })
          }

          const entityHeader: EntityHeader = {
            title: externalId || "Employee Record",
            fields,
          }

          extraSections.push({
            title: "Attributes",
            columns: ["Key", "Value"],
            rows:
              attrs.length > 0
                ? attrs.map((a) => ({
                    id: a.id,
                    cells: [
                      { kind: "kv" as const, value: a.key },
                      { kind: "text" as const, value: a.value },
                    ],
                  }))
                : [
                    {
                      id: "no-attrs",
                      cells: [
                        { kind: "text" as const, value: "No attributes" },
                        { kind: "text" as const, value: "" },
                      ],
                    },
                  ],
          })

          return {
            rows: [],
            columns: [],
            extraSections,
            entityHeader,
          }
        }

        if (args.categoryKey === "orgUnits" && typeof args.item.id === "string") {
          const ouId = args.item.id
          const name = (args.item.name as string | undefined) ?? ""
          const externalId = (args.item.external_id as string | undefined) ?? ""
          const description = (args.item.description as string | undefined) ?? ""
          const parentId = (args.item.parent_id as string | null | undefined) ?? null
          const isInternal = args.item.is_internal === true

          const allOrgUnits = await fetchOrgUnits().catch(
            () => [] as import("../api/types").OrgUnitFromApi[],
          )
          const byId = new Map(allOrgUnits.map((ou) => [ou.id, ou]))
          const parent = parentId != null ? (byId.get(parentId) ?? null) : null
          const children = allOrgUnits
            .filter((ou) => ou.parent_id === ouId)
            .sort((a, b) => a.name.localeCompare(b.name))

          const fields: EntityHeader["fields"] = [
            { label: "Local ID", value: ouId },
            { label: "External ID", value: externalId },
          ]
          if (parentId != null) {
            fields.push({
              label: "Parent",
              value: parent != null ? parent.name : "—",
              subline: { value: parentId },
            })
          } else {
            fields.push({ label: "Parent", value: "— (root)" })
          }
          fields.push({
            label: "Scope",
            value: isInternal ? "internal" : "external",
          })
          if (description) {
            fields.push({ label: "Description", value: description })
          }

          const entityHeader: EntityHeader = {
            title: name || externalId || "Org Unit",
            fields,
          }

          extraSections.push({
            title: "Child Org Units",
            columns: ["External ID", "Name", "Scope"],
            rows:
              children.length > 0
                ? children.map((ou) => ({
                    id: ou.id,
                    cells: [
                      { kind: "text" as const, value: ou.external_id },
                      { kind: "text" as const, value: ou.name },
                      {
                        kind: "badge" as const,
                        value: ou.is_internal ? "internal" : "external",
                      },
                    ],
                  }))
                : [
                    {
                      id: "no-children",
                      cells: [
                        { kind: "text" as const, value: "No child org units" },
                        { kind: "text" as const, value: "" },
                        { kind: "text" as const, value: "" },
                      ],
                    },
                  ],
          })

          return {
            rows: [],
            columns: [],
            extraSections,
            entityHeader,
          }
        }

        if (args.categoryKey === "workloads" && typeof args.item.id === "string") {
          const workloadId = args.item.id
          const name = (args.item.name as string | undefined) ?? ""
          const externalId = (args.item.external_id as string | undefined) ?? ""
          const description = (args.item.description as string | undefined) ?? ""
          const ownerEmpId = (args.item.owner_employment_id as string | null | undefined) ?? null
          const applicationId = (args.item.application_id as string | null | undefined) ?? null

          const [attrs, ownerEmp, apps] = await Promise.all([
            fetchWorkloadAttributes(workloadId).catch(() => []),
            ownerEmpId ? fetchEmployment(ownerEmpId).catch(() => null) : Promise.resolve(null),
            applicationId
              ? fetchApplications().catch(() => [] as ApplicationFromApi[])
              : Promise.resolve([] as ApplicationFromApi[]),
          ])

          const ownerPerson =
            ownerEmp != null
              ? await fetchPersons({ limit: 1000, offset: 0 })
                  .then((r) => r.items.find((p) => p.id === ownerEmp.person_id) ?? null)
                  .catch(() => null)
              : null

          const ownerName =
            ownerEmp != null
              ? `${ownerPerson != null ? ownerPerson.full_name : `${ownerEmp.person_id.slice(0, 8)}…`} · ${ownerEmp.code}`
              : "—"

          const application =
            applicationId != null ? (apps.find((a) => a.id === applicationId) ?? null) : null
          const applicationName = application != null ? application.name : "—"

          const fields: EntityHeader["fields"] = [
            { label: "Local ID", value: workloadId },
            { label: "External ID", value: externalId },
            {
              label: "Owner",
              value: ownerName,
              subline: ownerEmpId != null ? { value: ownerEmpId } : undefined,
            },
            {
              label: "Application",
              value: applicationName,
              subline: applicationId != null ? { value: applicationId } : undefined,
            },
          ]
          if (description) {
            fields.push({ label: "Description", value: description })
          }

          const entityHeader: EntityHeader = {
            title: name || externalId || "Workload",
            fields,
          }

          extraSections.push({
            title: "Attributes",
            columns: ["Key", "Value"],
            rows:
              attrs.length > 0
                ? attrs.map((a) => ({
                    id: a.id,
                    cells: [
                      { kind: "kv" as const, value: a.key },
                      { kind: "text" as const, value: a.value },
                    ],
                  }))
                : [
                    {
                      id: "no-attrs",
                      cells: [
                        { kind: "text" as const, value: "No attributes" },
                        { kind: "text" as const, value: "" },
                      ],
                    },
                  ],
          })

          return {
            rows: [],
            columns: [],
            extraSections,
            entityHeader,
          }
        }

        return {
          rows: buildItemDetailRows(cleanItem),
          columns: itemDetailColumns(),
          extraSections,
        }
      }

      case "events": {
        const events = await fetchPlatformEvents(50)
        return {
          rows: buildEventsRows(args.domain, events),
          columns: eventsColumns(),
        }
      }

      case "logs": {
        const levels = levelsForMinimum(args.minLevel)
        let logs: Awaited<ReturnType<typeof fetchPlatformLogs>>
        if (levels === null) {
          logs = await fetchPlatformLogs({ limit: 50 })
        } else {
          const results = await Promise.allSettled(
            levels.map((l) => fetchPlatformLogs({ limit: 50, level: l })),
          )
          const merged: import("../api/types").PlatformLogEntry[] = []
          for (const r of results) {
            if (r.status === "fulfilled") {
              merged.push(...r.value)
            }
          }
          logs = merged
        }
        const cols = logsColumns()
        return {
          rows: buildLogsRows(logs),
          columns: cols,
          filters: [
            {
              label: "Correlation ID",
              columnIndex: cols.indexOf("Correlation ID"),
            },
            { label: "Message", columnIndex: cols.indexOf("Message") },
          ],
          filterByTs: true,
        }
      }

      case "llmModel": {
        const [models, profiles] = await Promise.all([
          fetchLlmModels(),
          fetchLlmExecutionProfiles(),
        ])
        const model = models.find((m) => m.id === args.modelId)
        if (!model) {
          throw new Error(`LLM model not found: ${args.modelId}`)
        }
        const modelProfiles = profiles.filter((p) => p.model_id === args.modelId)
        return {
          rows: buildLlmModelRows(model),
          columns: llmModelColumns(),
          extraSections: [buildLlmModelProfilesSection(modelProfiles)],
        }
      }

      case "llmModelsList": {
        const models = await fetchLlmModels()
        return {
          rows: models.map((m) => ({
            id: m.id,
            cells: [
              { kind: "text" as const, value: m.name },
              { kind: "badge" as const, value: m.provider },
              {
                kind: "status" as const,
                value: m.is_active ? "active" : "inactive",
              },
            ],
          })),
          columns: ["Name", "Provider", "Status"],
        }
      }

      case "pipelineRuns": {
        const status = args.statusKey as PipelineRunStatus
        const runs = await fetchPipelineRuns({
          status: [status],
          limit: 100,
        })
        const panelKey = `${args.kind}:${args.ctxKey}`
        this._itemCache.set(panelKey, runs as unknown as Record<string, unknown>[])
        // Each status (running / pending / awaiting_event / ...) has its
        // own renderer, so columns and cells are customisable per panel.
        const renderer = pickRunListRenderer(status)
        return {
          rows: renderer.rows(runs),
          columns: renderer.columns(),
        }
      }

      case "pipelineRunDetail": {
        const [detail, definition] = await Promise.all([
          fetchPipelineRunDetail(args.runId),
          fetchPipelineDetail(args.pipelineName).catch((err: unknown) => {
            this.extensionChannel.error(
              `DetailPanelController: fetchPipelineDetail failed for run ${args.runId}`,
              String(err),
            )
            return null
          }),
        ])
        const key = `${args.kind}:${args.ctxKey}`
        this._argsCache.set(key, { ...args, status: detail.status })
        if (TERMINAL_RUN_STATUSES.has(detail.status)) {
          const entry = this.panels.get(key)
          if (entry?.timer !== undefined) {
            clearInterval(entry.timer)
            entry.timer = undefined
          }
        }
        const dag = definition !== null ? buildPipelineRunDag(detail, definition) : undefined
        const argsSection = buildPipelineRunArgsSection(detail)
        const extraSections: Section[] = []
        if (argsSection !== undefined) {
          extraSections.push(argsSection)
        }
        return {
          rows: [],
          columns: [],
          entityHeader: buildPipelineRunEntityHeader(detail),
          extraSections,
          dag,
          dagIsRunDag: dag !== undefined,
        }
      }

      case "pipelineStepDetail": {
        const detail = await fetchPipelineStepDetail(args.runId, args.stepName)
        return {
          rows: buildPipelineStepDetailHeaderRows(detail),
          columns: pipelineStepDetailHeaderColumns(),
        }
      }

      case "pipelineDefinitions": {
        const defs = await fetchPipelines()
        const panelKey = `${args.kind}:${args.ctxKey}`
        this._itemCache.set(panelKey, defs as unknown as Record<string, unknown>[])
        return {
          rows: buildPipelineDefinitionsRows(defs),
          columns: pipelineDefinitionsColumns(),
          extraSections: [],
        }
      }

      case "pipelineDefinitionDetail": {
        const panelKey = `${args.kind}:${args.ctxKey}`
        const pageSize = DetailPanelController.PIPELINE_RUNS_PAGE_SIZE
        const page = this._pageState.get(panelKey)?.runsPage ?? 0
        // Fetch one extra row beyond the page so we can tell if there is
        // a next page without a separate count query.
        const [detail, runs, source] = await Promise.all([
          fetchPipelineDetail(args.name),
          fetchPipelineRuns({
            pipeline: args.name,
            limit: pageSize + 1,
            offset: page * pageSize,
          }).catch((err: unknown) => {
            this.extensionChannel.error(
              `DetailPanelController: fetchPipelineRuns failed for ${args.name}`,
              String(err),
            )
            return [] as PipelineRunSummaryFromApi[]
          }),
          fetchPipelineSource(args.name).catch((err: unknown) => {
            this.extensionChannel.error(
              `DetailPanelController: fetchPipelineSource failed for ${args.name}`,
              String(err),
            )
            return ""
          }),
        ])
        const hasMore = runs.length > pageSize
        const pageRuns = hasMore ? runs.slice(0, pageSize) : runs
        const dag = buildPipelineDefinitionDag(detail)
        // Cache run rows so the page-row click handler can map id → run.
        this._itemCache.set(panelKey, pageRuns as unknown as Record<string, unknown>[])
        return {
          rows: [],
          columns: [],
          entityHeader: buildPipelineDefinitionEntityHeader(detail),
          extraSections: [
            buildPipelineDefinitionTriggersSection(detail),
            buildPipelineDefinitionRunsSection(pageRuns, page, pageSize, hasMore),
          ],
          dag,
          sourceCode: source,
          sourceLanguage: "yaml",
        }
      }

      case "cartridge": {
        // Four reads in parallel — detail + the two file lists + the
        // pipeline registry. Cartridge pipeline files map to registry
        // names through their on-disk path (loader stamps `source_path`
        // on every PipelineSummary); the file basename alone is not
        // enough — e.g. `journey/joiner.yaml` is `journey.joiner`,
        // not `joiner`.
        const [detail, pipelines, policies, allPipelines] = await Promise.all([
          fetchCartridgeDetail(args.cartridgeId),
          fetchCartridgePipelines(args.cartridgeId),
          fetchCartridgePolicies(args.cartridgeId),
          fetchPipelines().catch((err: unknown) => {
            // The cartridge view should still render even if the
            // pipeline registry is unreachable; clicks will just
            // fall back to filename-derived names.
            this.extensionChannel.error(
              `DetailPanelController: fetchPipelines failed while building cartridge ${args.cartridgeId}`,
              String(err),
            )
            return []
          }),
        ])
        const nameByPath = new Map<string, string>(
          allPipelines
            .filter((p) => typeof p.source_path === "string" && p.source_path.length > 0)
            .map((p) => [p.source_path as string, p.name]),
        )
        return {
          rows: [],
          columns: [],
          entityHeader: buildCartridgeEntityHeader(detail),
          extraSections: [
            buildPipelinesSection(pipelines, nameByPath),
            buildPoliciesSection(policies),
          ],
        }
      }

      case "workers": {
        const panelKey = `${args.kind}:${args.ctxKey}`
        const workers = await fetchWorkers()
        // Cache the flat slot list so the row click handler can find
        // the slot by worker_id and drill into its current run.
        this._itemCache.set(panelKey, workers as unknown as Record<string, unknown>[])
        return {
          rows: [],
          columns: [],
          entityHeader: buildWorkersOverviewHeader(workers),
          extraSections: buildProcessSections(workers),
        }
      }
    }
  }
}

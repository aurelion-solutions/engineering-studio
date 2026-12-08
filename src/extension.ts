import * as fs from "node:fs"
import * as vscode from "vscode"
import { BACKPLANE_SETTING } from "./api/backplanes"
import { describeFailure } from "./api/errors"
import {
  addConnectorPackage,
  createApplication,
  deleteApplication,
  fetchConnectorTask,
  fetchLakeBatches,
  fetchLakeStatus,
  getApiBaseUrl,
  getBackplanes,
  installAgent,
  removeConnectorInstance,
  removeConnectorPackage,
  setAuth,
  setConnectorTags,
} from "./api/platformClient"
import { backplaneReachability } from "./api/reachability"
import type { ApplicationFromApi, ConnectorTaskFromApi } from "./api/types"
import { AccessAnalysisTreeDataProvider } from "./integrations/accessAnalysis/tree"
import { codeProblem, nameProblem, suggestCode } from "./integrations/applications/newApplication"
import { ApplicationsTreeDataProvider } from "./integrations/applications/tree"
import {
  AUTH_PROVIDER_ID,
  AurelionAuthProvider,
  backplaneScope,
} from "./integrations/auth/provider"
import { BackplaneSwitcher } from "./integrations/backplaneSwitcher/controller"
import { CartridgesTreeDataProvider } from "./integrations/cartridges/tree"
import { isAppNode, isOpenDetailPanelArg, isOpenLogsArg } from "./integrations/commands/guards"
import { parseTags } from "./integrations/connectors/connectorView"
import { installOutcome } from "./integrations/connectors/install"
import {
  ConnectorsTreeDataProvider,
  isConnectorNode,
  isPackageNode,
} from "./integrations/connectors/tree"
import { EstateTreeDataProvider, isDiscoveredNode } from "./integrations/estate/tree"
import { EventsTreeDataProvider } from "./integrations/events/tree"
import { InventoryTreeDataProvider } from "./integrations/inventory/tree"
import { LakeViewProvider } from "./integrations/lake/tree"
import { LlmTreeDataProvider } from "./integrations/llm/tree"
import { LogDocumentContentProvider } from "./integrations/logs/contentProvider"
import { LogStreamer } from "./integrations/logs/streamer"
import { LOGS_SCHEME } from "./integrations/logs/uri"
import { LogsLevelsTreeDataProvider } from "./integrations/logsLevels/tree"
import { LiveSchemaCache } from "./integrations/pipelines/schema/liveSchemaCache"
import { fetchLivePipelineSchema } from "./integrations/pipelines/schema/liveSchemaFetcher"
import * as yamlSchemaContributor from "./integrations/pipelines/schema/yamlSchemaContributor"
import { PipelinesTreeDataProvider } from "./integrations/pipelines/tree"
import { StatusBarController } from "./integrations/statusBar/controller"
import { DetailPanelController } from "./panels/DetailPanelController"
import { InferencePanelController } from "./panels/InferencePanelController"
import { TriggerRunPanelController } from "./panels/TriggerRunPanelController"

export function activate(context: vscode.ExtensionContext): void {
  // ─── Extension-level log channel ─────────────────────────────────────────────
  // Single owner: context.subscriptions. Used for internal extension errors.
  const extensionChannel = vscode.window.createOutputChannel("Aurelion · Extension", { log: true })
  context.subscriptions.push(extensionChannel)

  // Full error to the log; the person sees one short sentence.
  const reportFailure = (what: string, e: unknown): void => {
    extensionChannel.error(what, String(e))
    void vscode.window.showErrorMessage(`${what}: ${describeFailure(e)}`)
  }

  // ─── Detail panel controller ─────────────────────────────────────────────────
  const detailPanels = new DetailPanelController({
    extensionChannel,
    extensionUri: context.extensionUri,
    refreshSecondsProvider: () =>
      Math.max(
        2,
        vscode.workspace
          .getConfiguration("aurelion.engineeringStudio")
          .get<number>("eventsRefreshSeconds", 5),
      ),
  })
  context.subscriptions.push(detailPanels)

  // ─── Applications tree ───────────────────────────────────────────────────────
  const applicationsProvider = new ApplicationsTreeDataProvider(extensionChannel)
  const applicationsTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.applicationsView",
    { treeDataProvider: applicationsProvider },
  )
  context.subscriptions.push(applicationsTreeView)
  context.subscriptions.push(applicationsProvider)

  applicationsProvider.setTreeView(applicationsTreeView)

  // ─── Inventory tree ──────────────────────────────────────────────────────────
  const inventoryProvider = new InventoryTreeDataProvider()
  const inventoryTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.inventoryView",
    { treeDataProvider: inventoryProvider },
  )
  context.subscriptions.push(inventoryTreeView)
  context.subscriptions.push(inventoryProvider)

  // ─── Access Analysis tree ────────────────────────────────────────────────────
  const accessAnalysisProvider = new AccessAnalysisTreeDataProvider()
  const accessAnalysisTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.accessAnalysisView",
    { treeDataProvider: accessAnalysisProvider },
  )
  context.subscriptions.push(accessAnalysisTreeView)
  context.subscriptions.push(accessAnalysisProvider)

  // ─── Events tree ─────────────────────────────────────────────────────────────
  const eventsProvider = new EventsTreeDataProvider()
  const eventsTreeView = vscode.window.createTreeView("aurelion.engineeringStudio.eventsView", {
    treeDataProvider: eventsProvider,
  })
  context.subscriptions.push(eventsTreeView)
  context.subscriptions.push(eventsProvider)

  // ─── Logs levels tree ─────────────────────────────────────────────────────────
  const logsLevelsProvider = new LogsLevelsTreeDataProvider()
  const logsLevelsTreeView = vscode.window.createTreeView("aurelion.engineeringStudio.logsView", {
    treeDataProvider: logsLevelsProvider,
  })
  context.subscriptions.push(logsLevelsTreeView)
  context.subscriptions.push(logsLevelsProvider)

  // ─── Lake tree ────────────────────────────────────────────────────────────────
  const lakeProvider = new LakeViewProvider(fetchLakeStatus, () => fetchLakeBatches({ limit: 50 }))
  const lakeTreeView = vscode.window.createTreeView("aurelion.engineeringStudio.lakeView", {
    treeDataProvider: lakeProvider,
  })
  context.subscriptions.push(lakeTreeView)
  context.subscriptions.push(lakeProvider)

  // ─── Pipelines tree (status buckets + Workers entry) ─────────────────────────
  const pipelinesProvider = new PipelinesTreeDataProvider()
  const pipelinesTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.pipelinesView",
    { treeDataProvider: pipelinesProvider },
  )
  context.subscriptions.push(pipelinesTreeView)
  context.subscriptions.push(pipelinesProvider)

  // ─── Cartridges tree ──────────────────────────────────────────────────────────
  const cartridgesProvider = new CartridgesTreeDataProvider(extensionChannel)
  const cartridgesTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.cartridgesView",
    { treeDataProvider: cartridgesProvider },
  )
  cartridgesProvider.setTreeView(cartridgesTreeView)
  context.subscriptions.push(cartridgesTreeView)
  context.subscriptions.push(cartridgesProvider)

  // ─── Connectors tree ──────────────────────────────────────────────────────────
  const connectorsProvider = new ConnectorsTreeDataProvider(extensionChannel)
  const connectorsTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.connectorsView",
    { treeDataProvider: connectorsProvider },
  )
  connectorsProvider.setTreeView(connectorsTreeView)
  context.subscriptions.push(connectorsTreeView)
  context.subscriptions.push(connectorsProvider)

  // ─── Estate tree ──────────────────────────────────────────────────────────────
  const estateProvider = new EstateTreeDataProvider(extensionChannel)
  const estateTreeView = vscode.window.createTreeView("aurelion.engineeringStudio.estateView", {
    treeDataProvider: estateProvider,
  })
  estateProvider.setTreeView(estateTreeView)
  context.subscriptions.push(estateTreeView)
  context.subscriptions.push(estateProvider)

  // ─── Live pipeline schema merge ───────────────────────────────────────────────
  // Bundled schema loaded once at activation (25d-1 drift guard keeps it valid).
  const bundledSchemaPath = context.asAbsolutePath("schemas/aurelion-pipeline.schema.json")
  let bundledSchema: unknown
  try {
    bundledSchema = JSON.parse(fs.readFileSync(bundledSchemaPath, "utf8")) as unknown
  } catch (err: unknown) {
    extensionChannel.warn(`pipeline_schema.bundled_schema_unreadable error=${String(err)}`)
    bundledSchema = {}
  }

  const liveCache = new LiveSchemaCache()
  const contributor = yamlSchemaContributor.register({
    cache: liveCache,
    bundled: bundledSchema,
    extensionChannel,
  })
  context.subscriptions.push(contributor)

  /** Redact userinfo (user:pass@) between "://" and host for safe logging. */
  function redactUrl(url: string): string {
    return url.replace(/(:\/{2})[^@/]*@/, "$1")
  }

  const refreshLiveSchema = async (): Promise<void> => {
    const apiBaseUrl = getApiBaseUrl()
    const result = await fetchLivePipelineSchema(apiBaseUrl)
    if (result.ok) {
      liveCache.setLive(result.schema)
      contributor.notifyChanged()
      extensionChannel.info(
        `pipeline_schema.live_override_applied apiBaseUrl=${redactUrl(apiBaseUrl)} sizeBytes=${result.sizeBytes}`,
      )
    } else {
      liveCache.clearLive()
      contributor.notifyChanged()
      extensionChannel.warn(
        `pipeline_schema.fallback apiBaseUrl=${redactUrl(apiBaseUrl)} reason=${result.reason}`,
      )
    }
  }

  void refreshLiveSchema()

  // ─── LLM tree (Models + Inference) ───────────────────────────────────────────
  const llmProvider = new LlmTreeDataProvider()
  const llmTreeView = vscode.window.createTreeView("aurelion.engineeringStudio.llmView", {
    treeDataProvider: llmProvider,
  })
  context.subscriptions.push(llmTreeView)
  context.subscriptions.push(llmProvider)

  // ─── Inference panel controller ───────────────────────────────────────────────
  const inferencePanels = new InferencePanelController({
    extensionChannel,
    extensionUri: context.extensionUri,
  })
  context.subscriptions.push(inferencePanels)

  // ─── Trigger run panel controller ────────────────────────────────────────────
  const triggerRunPanels = new TriggerRunPanelController({
    extensionChannel,
    extensionUri: context.extensionUri,
  })
  context.subscriptions.push(triggerRunPanels)

  // ─── Status bar ──────────────────────────────────────────────────────────────
  const statusBar = new StatusBarController({
    onClickCommand: "aurelion.focusApplicationsView",
  })
  context.subscriptions.push(statusBar)

  const backplaneSwitcher = new BackplaneSwitcher()
  context.subscriptions.push(backplaneSwitcher)

  // ─── Signing in to the backplane ─────────────────────────────────────────────
  const auth = new AurelionAuthProvider(context.secrets)
  context.subscriptions.push(auth)
  const signIn = async (): Promise<void> => {
    const { current } = getBackplanes()
    if (!current.issuer) {
      void vscode.window.showWarningMessage(
        `The backplane '${current.name}' has no issuer: add one to aurelion.engineeringStudio.backplane to sign in.`,
      )
      return
    }
    try {
      await vscode.authentication.getSession(AUTH_PROVIDER_ID, [backplaneScope(current.name)], {
        createIfNone: true,
      })
    } catch (e) {
      void vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e))
    }
  }
  context.subscriptions.push(vscode.commands.registerCommand("aurelion.signIn", signIn))
  let askingToSignIn = false
  setAuth(
    async () => {
      try {
        const { current } = getBackplanes()
        if (!current.issuer) return undefined
        const session = await vscode.authentication.getSession(
          AUTH_PROVIDER_ID,
          [backplaneScope(current.name)],
          {
            silent: true,
          },
        )
        return session?.accessToken
      } catch {
        return undefined
      }
    },
    () => {
      if (askingToSignIn) return
      askingToSignIn = true
      const name = (() => {
        try {
          return getBackplanes().current.name
        } catch {
          return "the backplane"
        }
      })()
      void vscode.window
        .showWarningMessage(`${name} wants you to sign in.`, "Sign in")
        .then((choice) => (choice === "Sign in" ? signIn() : undefined))
        .then(() => {
          askingToSignIn = false
        })
    },
  )

  // The status bar reflects two pieces of state:
  //  - Application count (from the applications provider).
  //  - Backplane reachability (from the process-wide monitor that
  //    every safeFetch reports into — so any HTTP fetcher across
  //    the extension, not just the apps poller, can light up the
  //    footer the instant the backplane port goes down).
  const pushStatus = (): void => {
    statusBar.update({
      total: applicationsProvider.getAppCount(),
      unreachable: backplaneReachability.current === "unreachable",
    })
  }
  context.subscriptions.push(applicationsProvider.onDidChangeState(pushStatus))
  context.subscriptions.push(backplaneReachability.onDidChange(pushStatus))

  // The status bar item only shows up while the user is actually
  // looking at the Aurelion activity container. We track that by
  // OR-ing the .visible flag of every tree view we own: when the
  // user switches to a different activity (Explorer, SCM, …) all of
  // them flip to invisible at once.
  const aurelionTreeViews: vscode.TreeView<unknown>[] = [
    applicationsTreeView as vscode.TreeView<unknown>,
    connectorsTreeView as vscode.TreeView<unknown>,
    inventoryTreeView as vscode.TreeView<unknown>,
    accessAnalysisTreeView as vscode.TreeView<unknown>,
    eventsTreeView as vscode.TreeView<unknown>,
    logsLevelsTreeView as vscode.TreeView<unknown>,
    lakeTreeView as vscode.TreeView<unknown>,
    pipelinesTreeView as vscode.TreeView<unknown>,
    cartridgesTreeView as vscode.TreeView<unknown>,
    llmTreeView as vscode.TreeView<unknown>,
  ]
  const refreshActivity = (): void => {
    statusBar.setActivityActive(aurelionTreeViews.some((v) => v.visible))
  }
  for (const view of aurelionTreeViews) {
    context.subscriptions.push(view.onDidChangeVisibility(refreshActivity))
  }
  refreshActivity()

  // ─── Log infrastructure ──────────────────────────────────────────────────────
  const logsProvider = new LogDocumentContentProvider()
  context.subscriptions.push(logsProvider)
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(LOGS_SCHEME, logsProvider),
  )

  const streamer = new LogStreamer({
    provider: logsProvider,
    extensionChannel,
    pollMsProvider: () =>
      vscode.workspace
        .getConfiguration("aurelion.engineeringStudio")
        .get<number>("logStreamPollMs", 2500),
  })
  context.subscriptions.push(streamer)

  // ─── Commands ────────────────────────────────────────────────────────────────

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.openDetailPanel", (arg: unknown) => {
      if (!isOpenDetailPanelArg(arg)) {
        extensionChannel.warn("openDetailPanel: invalid argument")
        return
      }
      detailPanels.openOrReveal(arg)
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshEvents", () => {
      eventsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshLogs", () => {
      logsLevelsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshLake", () => {
      lakeProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshPipelines", () => {
      pipelinesProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshCartridges", () => {
      void cartridgesProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.createApplication", async () => {
      const asked = await askNewApplication("New application")
      if (asked === undefined) return
      try {
        await createApplication(asked)
      } catch (e) {
        reportFailure("Application not created", e)
        return
      }
      await applicationsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.makeSystem", async (arg: unknown) => {
      if (!isDiscoveredNode(arg)) {
        extensionChannel.warn("makeSystem: invalid argument")
        return
      }
      const found = arg.object
      const asked = await askNewApplication(`System of ${found.name}`, found.name)
      if (asked === undefined) return
      let app: ApplicationFromApi
      try {
        app = await createApplication({ ...asked, object_id: found.id })
      } catch (e) {
        reportFailure("System not made", e)
        return
      }
      await Promise.all([applicationsProvider.refresh(), estateProvider.refresh()])
      detailPanels.openOrReveal({
        kind: "application",
        ctxKey: app.id,
        appId: app.id,
        appName: app.name,
      })
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshEstate", () => {
      void estateProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.deleteApplication", async (arg: unknown) => {
      if (!isAppNode(arg)) {
        extensionChannel.warn("deleteApplication: invalid argument")
        return
      }
      const node = applicationsProvider.getAppNodeById(arg.appId)
      const label = node?.appName ?? arg.appId
      const pick = await vscode.window.showWarningMessage(
        `Delete application "${label}"?`,
        {
          modal: true,
          detail: "Its settings and secrets are deleted with it. Connectors stay registered.",
        },
        "Delete",
      )
      if (pick !== "Delete") return
      try {
        await deleteApplication(arg.appId)
      } catch (e) {
        reportFailure("Application not deleted", e)
        return
      }
      detailPanels.close(`application:${arg.appId}`)
      await applicationsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshConnectors", () => {
      void connectorsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.editConnectorTags", async (arg: unknown) => {
      if (!isConnectorNode(arg)) {
        extensionChannel.warn("editConnectorTags: invalid argument")
        return
      }
      const typed = await vscode.window.showInputBox({
        title: `Tags of ${arg.instanceId}`,
        prompt: "Comma-separated. Empty leaves the connector with no tags.",
        value: arg.tags.join(", "),
      })
      if (typed === undefined) return
      try {
        await setConnectorTags(arg.instanceId, parseTags(typed))
      } catch (e) {
        reportFailure("Tags not saved", e)
        return
      }
      await connectorsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.removeConnector", async (arg: unknown) => {
      if (!isConnectorNode(arg)) {
        extensionChannel.warn("removeConnector: invalid argument")
        return
      }
      const pick = await vscode.window.showWarningMessage(
        `Remove connector "${arg.instanceId}"?`,
        {
          modal: true,
          detail: "Its registration stops working; the connector has to be registered again.",
        },
        "Remove",
      )
      if (pick !== "Remove") return
      try {
        await removeConnectorInstance(arg.instanceId)
      } catch (e) {
        reportFailure("Connector not removed", e)
        return
      }
      await connectorsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.addConnectorPackage", async () => {
      const picked = await vscode.window.showOpenDialog({
        title: "Add agent package",
        openLabel: "Upload",
        canSelectMany: false,
      })
      const file = picked?.[0]
      if (file === undefined) return
      const name = file.path.split("/").pop() ?? "package"
      try {
        const content = await vscode.workspace.fs.readFile(file)
        const added = await addConnectorPackage(name, content)
        if (added.format === null) {
          void vscode.window.showWarningMessage(
            `${added.name} is kept, but its name says no machine it is for, so it is offered to no install. Name it like agent_0.2.0-1_amd64.deb.`,
          )
        }
      } catch (e) {
        reportFailure("Package not added", e)
        return
      }
      await connectorsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.removeConnectorPackage", async (arg: unknown) => {
      if (!isPackageNode(arg)) {
        extensionChannel.warn("removeConnectorPackage: invalid argument")
        return
      }
      const pick = await vscode.window.showWarningMessage(
        `Remove package "${arg.fileName}"?`,
        { modal: true, detail: "Connectors can no longer install it." },
        "Remove",
      )
      if (pick !== "Remove") return
      try {
        await removeConnectorPackage(arg.sha256)
      } catch (e) {
        reportFailure("Package not removed", e)
        return
      }
      await connectorsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.installAgent", async (arg: unknown) => {
      const appId = isAppNode(arg)
        ? arg.appId
        : typeof arg === "object" && arg !== null && "appId" in arg
          ? String(arg.appId)
          : undefined
      if (appId === undefined) {
        extensionChannel.warn("installAgent: invalid argument")
        return
      }
      const pick = await vscode.window.showWarningMessage(
        "Install the agent on this system's machine?",
        {
          modal: true,
          detail:
            "Its connector reaches the machine with the connection saved and installs the agent package for the machine's platform. The agent is registered anew; one installed before stops being trusted.",
        },
        "Install",
      )
      if (pick !== "Install") return
      let task: ConnectorTaskFromApi
      try {
        task = await installAgent(appId)
      } catch (e) {
        reportFailure("Agent install not sent", e)
        return
      }
      const outcome = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "Installing the agent" },
        async (progress) => {
          const deadline = Date.now() + 10 * 60 * 1000
          let read = installOutcome(task)
          progress.report({ message: read.message })
          while (!read.done && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 2000))
            try {
              read = installOutcome(await fetchConnectorTask(task.id))
            } catch (e) {
              extensionChannel.error("installAgent: task read failed", String(e))
            }
            progress.report({ message: read.message })
          }
          return read
        },
      )
      extensionChannel.info(
        `Agent install on ${task.target_name} (task ${task.id}): ${outcome.message}`,
      )
      for (const step of outcome.steps) extensionChannel.info(`  ${step}`)
      if (!outcome.done) {
        void vscode.window.showWarningMessage(
          `${task.connector} has not answered yet. Task ${task.id} is still open.`,
        )
        return
      }
      if (outcome.ok) {
        void vscode.window.showInformationMessage(outcome.message)
        return
      }
      const shown = await vscode.window.showErrorMessage(outcome.message, "Show steps")
      if (shown === "Show steps") extensionChannel.show(true)
    }),
  )

  // Palette-hidden commands — dispatch happens exclusively through the panel
  // webview message handler (pipelineAction). Registered here only to satisfy
  // the package.json ↔ activate completeness gate.
  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.cancelPipelineRun", () => {
      // no-op: invoked only via panel webview message, not the command palette
    }),
  )
  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.retryPipelineRun", () => {
      // no-op: invoked only via panel webview message, not the command palette
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.openInferencePanel", () => {
      inferencePanels.openOrReveal()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.triggerPipelineRun", () => {
      triggerRunPanels.openOrReveal()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusLlmView", () => {
      void vscode.commands.executeCommand("aurelion.engineeringStudio.llmView.focus")
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshApplications", () => {
      void applicationsProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusApplicationsView", () => {
      void vscode.commands.executeCommand("workbench.view.extension.aurelion-engineering-studio")
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusInventoryView", () => {
      void vscode.commands.executeCommand("aurelion.engineeringStudio.inventoryView.focus")
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshAccessAnalysis", () => {
      accessAnalysisProvider.refresh()
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusAccessAnalysisView", () => {
      void vscode.commands.executeCommand("aurelion.engineeringStudio.accessAnalysisView.focus")
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshApplication", (node: { appId: string }) => {
      void applicationsProvider.refreshApplication(node.appId)
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.openLogs", async (arg?: unknown): Promise<void> => {
      let target: { appId: string; appName: string } | undefined

      if (isOpenLogsArg(arg)) {
        target = { appId: arg.appId, appName: arg.appName }
      } else {
        const apps = applicationsProvider.getAppNodesForQuickPick()

        if (apps.length === 0) {
          void vscode.window.showInformationMessage("No applications loaded. Refresh first.")
          return
        }

        const items = apps.map((a) => ({
          label: a.name,
          detail: a.id,
          appId: a.id,
          appName: a.name,
        }))

        const picked = await vscode.window.showQuickPick(items, {
          placeHolder: "Select an application to show logs",
        })

        if (picked === undefined) {
          return
        }

        const currentApps = applicationsProvider.getAppNodesForQuickPick()
        const stillValid = currentApps.some((a) => a.id === picked.appId)
        if (!stillValid) {
          void vscode.window.showInformationMessage("Application no longer available.")
          return
        }

        target = { appId: picked.appId, appName: picked.appName }
      }

      const uri = logsProvider.buildUri({
        id: target.appId,
        name: target.appName,
      })
      const doc = await vscode.workspace.openTextDocument(uri)
      await vscode.window.showTextDocument(doc, {
        viewColumn: vscode.ViewColumn.Beside,
        preview: false,
        preserveFocus: false,
      })
      streamer.enable({ id: target.appId, name: target.appName })
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "aurelion.focusApplication",
      async (arg: unknown): Promise<void> => {
        const safeReveal = async (
          node: Parameters<typeof applicationsTreeView.reveal>[0],
        ): Promise<void> => {
          try {
            await applicationsTreeView.reveal(node, {
              select: true,
              focus: true,
              expand: true,
            })
          } catch (err) {
            extensionChannel.error("focusApplication: reveal failed", String(err))
          }
        }

        if (isAppNode(arg)) {
          const node = applicationsProvider.getAppNodeById(arg.appId)
          if (!node) {
            return
          }
          await safeReveal(node)
          return
        }

        const apps = applicationsProvider.getAppNodesForQuickPick()
        if (apps.length === 0) {
          void vscode.window.showInformationMessage(
            'Aurelion: no applications loaded. Run "Aurelion: Refresh applications" first.',
          )
          return
        }

        const items = apps.map((a) => ({
          label: a.name,
          description: "",
          id: a.id,
        }))

        const picked = await vscode.window.showQuickPick(items, {
          placeHolder: "Select application to focus",
          matchOnDescription: true,
        })

        if (!picked) {
          return
        }

        const node = applicationsProvider.getAppNodeById(picked.id)
        if (!node) {
          return
        }
        await safeReveal(node)
      },
    ),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.toggleLogStreaming", async () => {
      const apps = applicationsProvider.getAppNodesForQuickPick()

      if (apps.length === 0) {
        void vscode.window.showInformationMessage("No applications loaded. Refresh first.")
        return
      }

      const items = apps.map((a) => ({
        label: a.name,
        detail: a.id,
        description: streamer.isEnabled(a.id) ? "[streaming]" : undefined,
        appId: a.id,
        appName: a.name,
      }))

      const picked = await vscode.window.showQuickPick(items, {
        placeHolder: "Select an application to toggle log streaming",
      })

      if (picked === undefined) {
        return
      }

      const currentApps = applicationsProvider.getAppNodesForQuickPick()
      const stillValid = currentApps.some((a) => a.id === picked.appId)
      if (!stillValid) {
        void vscode.window.showInformationMessage("Application no longer available.")
        return
      }

      if (streamer.isEnabled(picked.appId)) {
        streamer.disable(picked.appId)
        void vscode.window.showInformationMessage(`Log streaming disabled for "${picked.appName}".`)
      } else {
        streamer.enable({ id: picked.appId, name: picked.appName })
        void vscode.window.showInformationMessage(`Log streaming enabled for "${picked.appName}".`)
      }
    }),
  )

  // Everything that shows the backplane's data reads it again: after a
  // switch of backplane, and after signing in or out.
  const reloadFromBackplane = (): void => {
    void applicationsProvider.refresh()
    streamer.resetAllNewestTs()
    streamer.restartTick()
    detailPanels.refreshAll()
    inferencePanels.notifyApiBaseChanged()
    triggerRunPanels.notifyApiBaseChanged()
    lakeProvider.refresh()
    pipelinesProvider.refresh()
    void cartridgesProvider.refresh()
    void connectorsProvider.refresh()
    void refreshLiveSchema()
  }
  context.subscriptions.push(auth.onDidChangeSessions(reloadFromBackplane))

  // ─── Config change listener ───────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(BACKPLANE_SETTING)) {
        backplaneSwitcher.update()
        reloadFromBackplane()
      }
      if (e.affectsConfiguration("aurelion.engineeringStudio.logStreamPollMs")) {
        streamer.restartTick()
      }
      if (e.affectsConfiguration("aurelion.engineeringStudio.refreshIntervalMs")) {
        const v = vscode.workspace
          .getConfiguration("aurelion.engineeringStudio")
          .get<number>("refreshIntervalMs", 0)
        applicationsProvider.setAutoRefreshIntervalMs(v)
      }
      if (e.affectsConfiguration("aurelion.engineeringStudio.eventsRefreshSeconds")) {
        detailPanels.restartAllTimers()
      }
    }),
  )

  void applicationsProvider.refresh()
  void cartridgesProvider.refresh()
  void connectorsProvider.refresh()

  const initialInterval = vscode.workspace
    .getConfiguration("aurelion.engineeringStudio")
    .get<number>("refreshIntervalMs", 0)
  applicationsProvider.setAutoRefreshIntervalMs(initialInterval)
}

export function deactivate(): void {}

/**
 * Asks, step by step, what a new application is called and which
 * connectors serve it; undefined when the person backs out.
 */
async function askNewApplication(
  title: string,
  name?: string,
): Promise<{ name: string; code: string; required_connector_tags: string[] } | undefined> {
  const given = await vscode.window.showInputBox({
    title: `${title} (1/3): name`,
    prompt: "Shown everywhere the application appears, e.g. Microsoft AD.",
    value: name,
    validateInput: nameProblem,
  })
  if (given === undefined) return undefined
  const code = await vscode.window.showInputBox({
    title: `${title} (2/3): code`,
    prompt: "Short stable identifier; policies and tasks refer to it. Cannot be taken twice.",
    value: suggestCode(given),
    validateInput: codeProblem,
  })
  if (code === undefined) return undefined
  const tags = await vscode.window.showInputBox({
    title: `${title} (3/3): connector tags`,
    prompt:
      "Comma-separated. A connector serves the application when it carries every one of them.",
  })
  if (tags === undefined) return undefined
  return { name: given.trim(), code, required_connector_tags: parseTags(tags) }
}

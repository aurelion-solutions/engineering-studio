import * as vscode from "vscode";
import * as fs from "node:fs";
import { ApplicationsTreeDataProvider } from "./integrations/applications/tree";
import { InventoryTreeDataProvider } from "./integrations/inventory/tree";
import { AccessAnalysisTreeDataProvider } from "./integrations/accessAnalysis/tree";
import { StatusBarController } from "./integrations/statusBar/controller";
import { backplaneReachability } from "./api/reachability";
import { LogDocumentContentProvider } from "./integrations/logs/contentProvider";
import { LOGS_SCHEME } from "./integrations/logs/uri";
import { LogStreamer } from "./integrations/logs/streamer";
import {
  isAppNode,
  isOpenLogsArg,
  isOpenDetailPanelArg,
} from "./integrations/commands/guards";
import { DetailPanelController } from "./panels/DetailPanelController";
import { EventsTreeDataProvider } from "./integrations/events/tree";
import { LogsLevelsTreeDataProvider } from "./integrations/logsLevels/tree";
import { LlmTreeDataProvider } from "./integrations/llm/tree";
import { InferencePanelController } from "./panels/InferencePanelController";
import { TriggerRunPanelController } from "./panels/TriggerRunPanelController";
import { LakeViewProvider } from "./integrations/lake/tree";
import { fetchLakeBatches, fetchLakeStatus, getApiBaseUrl } from "./api/platformClient";
import { PipelinesTreeDataProvider } from "./integrations/pipelines/tree";
import { CartridgesTreeDataProvider } from "./integrations/cartridges/tree";
import { LiveSchemaCache } from "./integrations/pipelines/schema/liveSchemaCache";
import { fetchLivePipelineSchema } from "./integrations/pipelines/schema/liveSchemaFetcher";
import * as yamlSchemaContributor from "./integrations/pipelines/schema/yamlSchemaContributor";

export function activate(context: vscode.ExtensionContext): void {
  // ─── Extension-level log channel ─────────────────────────────────────────────
  // Single owner: context.subscriptions. Used for internal extension errors.
  const extensionChannel = vscode.window.createOutputChannel(
    "Aurelion · Extension",
    { log: true },
  );
  context.subscriptions.push(extensionChannel);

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
  });
  context.subscriptions.push(detailPanels);

  // ─── Applications tree ───────────────────────────────────────────────────────
  const applicationsProvider = new ApplicationsTreeDataProvider(extensionChannel);
  const applicationsTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.applicationsView",
    { treeDataProvider: applicationsProvider },
  );
  context.subscriptions.push(applicationsTreeView);
  context.subscriptions.push(applicationsProvider);

  applicationsProvider.setTreeView(applicationsTreeView);

  // ─── Inventory tree ──────────────────────────────────────────────────────────
  const inventoryProvider = new InventoryTreeDataProvider();
  const inventoryTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.inventoryView",
    { treeDataProvider: inventoryProvider },
  );
  context.subscriptions.push(inventoryTreeView);
  context.subscriptions.push(inventoryProvider);

  // ─── Access Analysis tree ────────────────────────────────────────────────────
  const accessAnalysisProvider = new AccessAnalysisTreeDataProvider();
  const accessAnalysisTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.accessAnalysisView",
    { treeDataProvider: accessAnalysisProvider },
  );
  context.subscriptions.push(accessAnalysisTreeView);
  context.subscriptions.push(accessAnalysisProvider);

  // ─── Events tree ─────────────────────────────────────────────────────────────
  const eventsProvider = new EventsTreeDataProvider();
  const eventsTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.eventsView",
    { treeDataProvider: eventsProvider },
  );
  context.subscriptions.push(eventsTreeView);
  context.subscriptions.push(eventsProvider);

  // ─── Logs levels tree ─────────────────────────────────────────────────────────
  const logsLevelsProvider = new LogsLevelsTreeDataProvider();
  const logsLevelsTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.logsView",
    { treeDataProvider: logsLevelsProvider },
  );
  context.subscriptions.push(logsLevelsTreeView);
  context.subscriptions.push(logsLevelsProvider);

  // ─── Lake tree ────────────────────────────────────────────────────────────────
  const lakeProvider = new LakeViewProvider(fetchLakeStatus, () =>
    fetchLakeBatches({ limit: 50 }),
  );
  const lakeTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.lakeView",
    { treeDataProvider: lakeProvider },
  );
  context.subscriptions.push(lakeTreeView);
  context.subscriptions.push(lakeProvider);

  // ─── Pipelines tree (status buckets + Workers entry) ─────────────────────────
  const pipelinesProvider = new PipelinesTreeDataProvider();
  const pipelinesTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.pipelinesView",
    { treeDataProvider: pipelinesProvider },
  );
  context.subscriptions.push(pipelinesTreeView);
  context.subscriptions.push(pipelinesProvider);

  // ─── Cartridges tree ──────────────────────────────────────────────────────────
  const cartridgesProvider = new CartridgesTreeDataProvider(extensionChannel);
  const cartridgesTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.cartridgesView",
    { treeDataProvider: cartridgesProvider },
  );
  cartridgesProvider.setTreeView(cartridgesTreeView);
  context.subscriptions.push(cartridgesTreeView);
  context.subscriptions.push(cartridgesProvider);

  // ─── Live pipeline schema merge ───────────────────────────────────────────────
  // Bundled schema loaded once at activation (25d-1 drift guard keeps it valid).
  const bundledSchemaPath = context.asAbsolutePath(
    "schemas/aurelion-pipeline.schema.json",
  );
  let bundledSchema: unknown;
  try {
    bundledSchema = JSON.parse(
      fs.readFileSync(bundledSchemaPath, "utf8"),
    ) as unknown;
  } catch (err: unknown) {
    extensionChannel.warn(
      `pipeline_schema.bundled_schema_unreadable error=${String(err)}`,
    );
    bundledSchema = {};
  }

  const liveCache = new LiveSchemaCache();
  const contributor = yamlSchemaContributor.register({
    cache: liveCache,
    bundled: bundledSchema,
    extensionChannel,
  });
  context.subscriptions.push(contributor);

  /** Redact userinfo (user:pass@) between "://" and host for safe logging. */
  function redactUrl(url: string): string {
    return url.replace(/(:\/{2})[^@/]*@/, "$1");
  }

  const refreshLiveSchema = async (): Promise<void> => {
    const apiBaseUrl = getApiBaseUrl();
    const result = await fetchLivePipelineSchema(apiBaseUrl);
    if (result.ok) {
      liveCache.setLive(result.schema);
      contributor.notifyChanged();
      extensionChannel.info(
        `pipeline_schema.live_override_applied apiBaseUrl=${redactUrl(apiBaseUrl)} sizeBytes=${result.sizeBytes}`,
      );
    } else {
      liveCache.clearLive();
      contributor.notifyChanged();
      extensionChannel.warn(
        `pipeline_schema.fallback apiBaseUrl=${redactUrl(apiBaseUrl)} reason=${result.reason}`,
      );
    }
  };

  void refreshLiveSchema();

  // ─── LLM tree (Models + Inference) ───────────────────────────────────────────
  const llmProvider = new LlmTreeDataProvider();
  const llmTreeView = vscode.window.createTreeView(
    "aurelion.engineeringStudio.llmView",
    { treeDataProvider: llmProvider },
  );
  context.subscriptions.push(llmTreeView);
  context.subscriptions.push(llmProvider);

  // ─── Inference panel controller ───────────────────────────────────────────────
  const inferencePanels = new InferencePanelController({
    extensionChannel,
    extensionUri: context.extensionUri,
  });
  context.subscriptions.push(inferencePanels);

  // ─── Trigger run panel controller ────────────────────────────────────────────
  const triggerRunPanels = new TriggerRunPanelController({
    extensionChannel,
    extensionUri: context.extensionUri,
  });
  context.subscriptions.push(triggerRunPanels);

  // ─── Status bar ──────────────────────────────────────────────────────────────
  const statusBar = new StatusBarController({
    onClickCommand: "aurelion.focusApplicationsView",
  });
  context.subscriptions.push(statusBar);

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
    });
  };
  context.subscriptions.push(applicationsProvider.onDidChangeState(pushStatus));
  context.subscriptions.push(backplaneReachability.onDidChange(pushStatus));

  // The status bar item only shows up while the user is actually
  // looking at the Aurelion activity container. We track that by
  // OR-ing the .visible flag of every tree view we own: when the
  // user switches to a different activity (Explorer, SCM, …) all of
  // them flip to invisible at once.
  const aurelionTreeViews: vscode.TreeView<unknown>[] = [
    applicationsTreeView as vscode.TreeView<unknown>,
    inventoryTreeView as vscode.TreeView<unknown>,
    accessAnalysisTreeView as vscode.TreeView<unknown>,
    eventsTreeView as vscode.TreeView<unknown>,
    logsLevelsTreeView as vscode.TreeView<unknown>,
    lakeTreeView as vscode.TreeView<unknown>,
    pipelinesTreeView as vscode.TreeView<unknown>,
    cartridgesTreeView as vscode.TreeView<unknown>,
    llmTreeView as vscode.TreeView<unknown>,
  ];
  const refreshActivity = (): void => {
    statusBar.setActivityActive(aurelionTreeViews.some((v) => v.visible));
  };
  for (const view of aurelionTreeViews) {
    context.subscriptions.push(view.onDidChangeVisibility(refreshActivity));
  }
  refreshActivity();

  // ─── Log infrastructure ──────────────────────────────────────────────────────
  const logsProvider = new LogDocumentContentProvider();
  context.subscriptions.push(logsProvider);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(LOGS_SCHEME, logsProvider),
  );

  const streamer = new LogStreamer({
    provider: logsProvider,
    extensionChannel,
    pollMsProvider: () =>
      vscode.workspace
        .getConfiguration("aurelion.engineeringStudio")
        .get<number>("logStreamPollMs", 2500),
  });
  context.subscriptions.push(streamer);

  // ─── Commands ────────────────────────────────────────────────────────────────

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.openDetailPanel", (arg: unknown) => {
      if (!isOpenDetailPanelArg(arg)) {
        extensionChannel.warn("openDetailPanel: invalid argument");
        return;
      }
      detailPanels.openOrReveal(arg);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshEvents", () => {
      eventsProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshLogs", () => {
      logsLevelsProvider.refresh();
    }),
  );



  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshLake", () => {
      lakeProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshPipelines", () => {
      pipelinesProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshCartridges", () => {
      void cartridgesProvider.refresh();
    }),
  );

  // Palette-hidden commands — dispatch happens exclusively through the panel
  // webview message handler (pipelineAction). Registered here only to satisfy
  // the package.json ↔ activate completeness gate.
  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.cancelPipelineRun", () => {
      // no-op: invoked only via panel webview message, not the command palette
    }),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.retryPipelineRun", () => {
      // no-op: invoked only via panel webview message, not the command palette
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.openInferencePanel", () => {
      inferencePanels.openOrReveal();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.triggerPipelineRun", () => {
      triggerRunPanels.openOrReveal();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusLlmView", () => {
      void vscode.commands.executeCommand(
        "aurelion.engineeringStudio.llmView.focus",
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshApplications", () => {
      void applicationsProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusApplicationsView", () => {
      void vscode.commands.executeCommand(
        "workbench.view.extension.aurelion-engineering-studio",
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusInventoryView", () => {
      void vscode.commands.executeCommand(
        "aurelion.engineeringStudio.inventoryView.focus",
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.refreshAccessAnalysis", () => {
      accessAnalysisProvider.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.focusAccessAnalysisView", () => {
      void vscode.commands.executeCommand(
        "aurelion.engineeringStudio.accessAnalysisView.focus",
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "aurelion.refreshApplication",
      (node: { appId: string }) => {
        void applicationsProvider.refreshApplication(node.appId);
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "aurelion.openLogs",
      async (arg?: unknown): Promise<void> => {
        let target: { appId: string; appName: string } | undefined;

        if (isOpenLogsArg(arg)) {
          target = { appId: arg.appId, appName: arg.appName };
        } else {
          const apps = applicationsProvider.getAppNodesForQuickPick();

          if (apps.length === 0) {
            void vscode.window.showInformationMessage(
              "No applications loaded. Refresh first.",
            );
            return;
          }

          const items = apps.map((a) => ({
            label: a.name,
            detail: a.id,
            appId: a.id,
            appName: a.name,
          }));

          const picked = await vscode.window.showQuickPick(items, {
            placeHolder: "Select an application to show logs",
          });

          if (picked === undefined) {
            return;
          }

          const currentApps = applicationsProvider.getAppNodesForQuickPick();
          const stillValid = currentApps.some((a) => a.id === picked.appId);
          if (!stillValid) {
            void vscode.window.showInformationMessage(
              "Application no longer available.",
            );
            return;
          }

          target = { appId: picked.appId, appName: picked.appName };
        }

        const uri = logsProvider.buildUri({
          id: target.appId,
          name: target.appName,
        });
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, {
          viewColumn: vscode.ViewColumn.Beside,
          preview: false,
          preserveFocus: false,
        });
        streamer.enable({ id: target.appId, name: target.appName });
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "aurelion.focusApplication",
      async (arg: unknown): Promise<void> => {
        const safeReveal = async (node: Parameters<typeof applicationsTreeView.reveal>[0]): Promise<void> => {
          try {
            await applicationsTreeView.reveal(node, {
              select: true,
              focus: true,
              expand: true,
            });
          } catch (err) {
            extensionChannel.error(
              "focusApplication: reveal failed",
              String(err),
            );
          }
        };

        if (isAppNode(arg)) {
          const node = applicationsProvider.getAppNodeById(arg.appId);
          if (!node) {
            return;
          }
          await safeReveal(node);
          return;
        }

        const apps = applicationsProvider.getAppNodesForQuickPick();
        if (apps.length === 0) {
          void vscode.window.showInformationMessage(
            'Aurelion: no applications loaded. Run "Aurelion: Refresh applications" first.',
          );
          return;
        }

        const items = apps.map((a) => ({
          label: a.name,
          description: "",
          id: a.id,
        }));

        const picked = await vscode.window.showQuickPick(items, {
          placeHolder: "Select application to focus",
          matchOnDescription: true,
        });

        if (!picked) {
          return;
        }

        const node = applicationsProvider.getAppNodeById(picked.id);
        if (!node) {
          return;
        }
        await safeReveal(node);
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("aurelion.toggleLogStreaming", async () => {
      const apps = applicationsProvider.getAppNodesForQuickPick();

      if (apps.length === 0) {
        void vscode.window.showInformationMessage(
          "No applications loaded. Refresh first.",
        );
        return;
      }

      const items = apps.map((a) => ({
        label: a.name,
        detail: a.id,
        description: streamer.isEnabled(a.id) ? "[streaming]" : undefined,
        appId: a.id,
        appName: a.name,
      }));

      const picked = await vscode.window.showQuickPick(items, {
        placeHolder: "Select an application to toggle log streaming",
      });

      if (picked === undefined) {
        return;
      }

      const currentApps = applicationsProvider.getAppNodesForQuickPick();
      const stillValid = currentApps.some((a) => a.id === picked.appId);
      if (!stillValid) {
        void vscode.window.showInformationMessage(
          "Application no longer available.",
        );
        return;
      }

      if (streamer.isEnabled(picked.appId)) {
        streamer.disable(picked.appId);
        void vscode.window.showInformationMessage(
          `Log streaming disabled for "${picked.appName}".`,
        );
      } else {
        streamer.enable({ id: picked.appId, name: picked.appName });
        void vscode.window.showInformationMessage(
          `Log streaming enabled for "${picked.appName}".`,
        );
      }
    }),
  );

  // ─── Config change listener ───────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("aurelion.engineeringStudio.apiBaseUrl")) {
        void applicationsProvider.refresh();
        streamer.resetAllNewestTs();
        streamer.restartTick();
        detailPanels.refreshAll();
        inferencePanels.notifyApiBaseChanged();
        triggerRunPanels.notifyApiBaseChanged();
        lakeProvider.refresh();
        pipelinesProvider.refresh();
        void cartridgesProvider.refresh();
        void refreshLiveSchema();
      }
      if (
        e.affectsConfiguration(
          "aurelion.engineeringStudio.logStreamPollMs",
        )
      ) {
        streamer.restartTick();
      }
      if (
        e.affectsConfiguration(
          "aurelion.engineeringStudio.refreshIntervalMs",
        )
      ) {
        const v = vscode.workspace
          .getConfiguration("aurelion.engineeringStudio")
          .get<number>("refreshIntervalMs", 0);
        applicationsProvider.setAutoRefreshIntervalMs(v);
      }
      if (
        e.affectsConfiguration(
          "aurelion.engineeringStudio.eventsRefreshSeconds",
        )
      ) {
        detailPanels.restartAllTimers();
      }
    }),
  );

  void applicationsProvider.refresh();
  void cartridgesProvider.refresh();

  const initialInterval = vscode.workspace
    .getConfiguration("aurelion.engineeringStudio")
    .get<number>("refreshIntervalMs", 0);
  applicationsProvider.setAutoRefreshIntervalMs(initialInterval);
}

export function deactivate(): void {}

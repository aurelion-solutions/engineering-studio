import * as vscode from "vscode";

export interface StatusBarControllerOptions {
  readonly onClickCommand: string;
}

export interface StatusBarState {
  readonly total: number;
  readonly unreachable: boolean;
}

/**
 * Owns a single `vscode.StatusBarItem` that displays the aggregated connector summary.
 *
 * The controller is a pure observer — it does not fetch data itself.
 * All state changes come through `update()`.
 *
 * Lifecycle note: the caller (`extension.ts`) pushes this controller into
 * `context.subscriptions`. When VS Code deactivates the extension it will call
 * `dispose()` on every subscription. The `disposed` guard below ensures that
 * multiple dispose calls are safe even if VS Code calls it more than once.
 *
 * The `StatusBarItem` is created and fully owned by this controller, so
 * `item.dispose()` is correct and called exactly once, protected by the
 * `disposed` guard.
 */
export class StatusBarController implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private disposed = false;
  private lastState: StatusBarState = { total: 0, unreachable: false };
  // Tracks whether the user is currently looking at the Aurelion
  // activity container (any of our tree views is visible). When false
  // the item is hidden regardless of data state so the footer doesn't
  // pollute the workbench while the user is in another extension.
  private activityActive = false;

  constructor(options: StatusBarControllerOptions) {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100,
    );
    // item.name is shown in the status bar context-menu as "Hide 'Aurelion connectors'"
    this.item.name = "Aurelion connectors";
    this.item.command = options.onClickCommand;
    // Item starts hidden; first update() call from the onDidChangeState subscription
    // will show it when data is available.
  }

  /**
   * Redraws the status bar item based on the provided state.
   *
   * Rules (in evaluation order):
   *  1. `activityActive === false` → hide. The user is in a different
   *     activity container; the footer stays out of their way.
   *  2. `unreachable === true` → warning background, regardless of total.
   *  3. `total === 0 && !unreachable` → hide the item (no useful info to show).
   *  4. Otherwise → show connector counts with normal background.
   *
   * `offline` is derived as `total - online`; there is no separate `offline` field
   * in `StatusBarState` (C-3 from architecture-guardian review).
   */
  update(state: StatusBarState): void {
    this.lastState = state;
    this.render();
  }

  /**
   * Signal whether the Aurelion activity container is currently in
   * focus (any of our tree views visible). Hides the footer outside
   * of it so the user only sees Aurelion's status while they are
   * actually working with the extension.
   */
  setActivityActive(active: boolean): void {
    if (this.activityActive === active) {
      return;
    }
    this.activityActive = active;
    this.render();
  }

  private render(): void {
    if (this.disposed) {
      return;
    }
    if (!this.activityActive) {
      this.item.hide();
      return;
    }
    const { total, unreachable } = this.lastState;

    if (unreachable) {
      this.item.text = "$(warning) Aurelion backplane unreachable";
      this.item.backgroundColor = new vscode.ThemeColor(
        "statusBarItem.warningBackground",
      );
      this.item.tooltip = "Backplane unreachable — click to open Applications view";
      this.item.show();
      return;
    }

    if (total === 0) {
      this.item.hide();
      return;
    }

    // Normal state: show app count
    this.item.text = `$(plug) ${total} app${total === 1 ? "" : "s"}`;
    this.item.backgroundColor = undefined;
    this.item.tooltip = `${total} application${total === 1 ? "" : "s"} loaded`;
    this.item.show();
  }

  /**
   * Idempotent dispose — safe to call multiple times.
   * `item.dispose()` is called exactly once, guarded by `this.disposed`.
   * We do NOT rely on any implicit idempotency of `StatusBarItem.dispose()` —
   * the guard here is the only guarantee.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.item.dispose();
  }
}

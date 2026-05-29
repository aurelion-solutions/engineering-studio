/**
 * Process-wide observer of backplane network reachability.
 *
 * `safeFetch` in `platformClient.ts` is the only writer:
 *  - every successful native fetch marks the backplane as "reachable"
 *  - every BackplaneUnreachableError marks it as "unreachable"
 *
 * HTTP 4xx / 5xx responses do NOT touch this monitor — they are
 * route-level failures, not platform-down signals.
 *
 * The status bar in `extension.ts` subscribes to the monitor so the
 * footer indicator lights up the moment ANY fetcher (applications,
 * pipelines, cartridges, logs, …) hits a TCP failure, not just the
 * applications poller.
 *
 * State starts at "unknown" — neither reachable nor unreachable — so
 * the UI doesn't flash a spurious warning before the first request
 * has been attempted.
 *
 * The monitor lives in `api/` so it does NOT depend on `vscode` — the
 * shared test harness shims that module away, and pulling it in here
 * would force every fetcher test to grow a fake EventEmitter.
 */
export type ReachabilityState = "unknown" | "reachable" | "unreachable";

export type ReachabilityListener = (state: ReachabilityState) => void;

export interface ReachabilitySubscription {
  dispose(): void;
}

class BackplaneReachabilityMonitor {
  private state: ReachabilityState = "unknown";
  private listeners: ReachabilityListener[] = [];

  /** Last observed state. */
  get current(): ReachabilityState {
    return this.state;
  }

  /**
   * Subscribe to transitions — repeated marks of the same state are
   * de-duplicated so subscribers see one event per real change.
   *
   * The returned object has a `dispose()` method so the value can be
   * pushed straight into `context.subscriptions` from `extension.ts`.
   */
  onDidChange(listener: ReachabilityListener): ReachabilitySubscription {
    this.listeners.push(listener);
    return {
      dispose: () => {
        const i = this.listeners.indexOf(listener);
        if (i >= 0) {
          this.listeners.splice(i, 1);
        }
      },
    };
  }

  markReachable(): void {
    this.transition("reachable");
  }

  markUnreachable(): void {
    this.transition("unreachable");
  }

  private transition(next: ReachabilityState): void {
    if (this.state === next) {
      return;
    }
    this.state = next;
    for (const listener of this.listeners.slice()) {
      listener(next);
    }
  }

  /** Reset to the "unknown" sentinel — test-only helper. */
  resetForTests(): void {
    this.state = "unknown";
    this.listeners = [];
  }
}

export const backplaneReachability = new BackplaneReachabilityMonitor();

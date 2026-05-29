/**
 * Behavioural contract of the process-wide reachability monitor.
 *
 * Pure unit tests: the module has no vscode dependency, so no shim
 * is required.
 */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { backplaneReachability, type ReachabilityState } from "../reachability";

describe("backplaneReachability monitor", () => {
  beforeEach(() => {
    backplaneReachability.resetForTests();
  });

  it("starts in unknown state", () => {
    assert.equal(backplaneReachability.current, "unknown");
  });

  it("markReachable transitions to reachable and fires once", () => {
    const events: ReachabilityState[] = [];
    backplaneReachability.onDidChange((s) => events.push(s));

    backplaneReachability.markReachable();

    assert.equal(backplaneReachability.current, "reachable");
    assert.deepEqual(events, ["reachable"]);
  });

  it("markUnreachable transitions to unreachable and fires once", () => {
    const events: ReachabilityState[] = [];
    backplaneReachability.onDidChange((s) => events.push(s));

    backplaneReachability.markUnreachable();

    assert.equal(backplaneReachability.current, "unreachable");
    assert.deepEqual(events, ["unreachable"]);
  });

  it("repeated marks of the same state are de-duped — listener only sees transitions", () => {
    const events: ReachabilityState[] = [];
    backplaneReachability.onDidChange((s) => events.push(s));

    backplaneReachability.markReachable();
    backplaneReachability.markReachable();
    backplaneReachability.markReachable();
    backplaneReachability.markUnreachable();
    backplaneReachability.markUnreachable();
    backplaneReachability.markReachable();

    assert.deepEqual(events, ["reachable", "unreachable", "reachable"]);
  });

  it("dispose() detaches the listener", () => {
    const events: ReachabilityState[] = [];
    const sub = backplaneReachability.onDidChange((s) => events.push(s));

    backplaneReachability.markUnreachable();
    sub.dispose();
    backplaneReachability.markReachable();

    assert.deepEqual(events, ["unreachable"]);
  });
});

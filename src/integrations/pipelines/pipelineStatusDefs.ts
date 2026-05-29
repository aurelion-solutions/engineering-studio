/**
 * Pure domain definitions for the Pipelines tree.
 * No `vscode` import — unit-testable via `node --test`.
 *
 * Status key order — chronological from the run's point of view:
 *   pending, running, awaiting_event, failed,
 *   failed_timeout, cancelled, completed
 *
 * All 7 keys are real PipelineRunStatus enum values
 * (aurelion-kernel/src/platform/orchestrator/models.py:26–41).
 * `cancelling` is deliberately omitted — it is a transient state
 * surfaced under `running` in Step 25b.
 * `failed_timeout` is a real kernel enum value (models.py:40).
 */

export type PipelineStatusKey =
  | "running"
  | "pending"
  | "awaiting_event"
  | "failed"
  | "failed_timeout"
  | "cancelled"
  | "completed";

export type PipelineStatusDef = {
  key: PipelineStatusKey;
  label: string;
  iconId: string;
};

export function buildPipelineStatusDefs(): PipelineStatusDef[] {
  return [
    { key: "pending", label: "Pending", iconId: "clock" },
    { key: "running", label: "Running", iconId: "sync" },
    { key: "awaiting_event", label: "Awaiting Event", iconId: "bell" },
    { key: "failed", label: "Failed", iconId: "error" },
    { key: "failed_timeout", label: "Failed (Timeout)", iconId: "watch" },
    { key: "cancelled", label: "Cancelled", iconId: "circle-slash" },
    { key: "completed", label: "Completed", iconId: "check" },
  ];
}

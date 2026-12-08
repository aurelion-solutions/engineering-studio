import * as vscode from "vscode"
import type { Backplanes } from "./backplanes"
import { DEFAULT_BACKPLANES, resolveBackplanes } from "./backplanes"
import { BackplaneHttpError, BackplaneUnreachableError } from "./errors"
import { backplaneReachability } from "./reachability"
import type { SseParserOptions } from "./sseParser"
import { parseSseStream } from "./sseParser"
import type {
  AccessArtifactFromApi,
  AccessFactFromApi,
  AccessStateDiffCount,
  AccessUsageFactCreatePayload,
  AccessUsageFactFromApi,
  AccountFromApi,
  AccountPatchPayload,
  AccountStatus,
  ApplicationCreatePayload,
  ApplicationFromApi,
  ApplicationPatchPayload,
  ApplicationTargetBlock,
  ApplicationTargetFromApi,
  ArtifactBindingFromApi,
  CancelPipelineRunResponseFromApi,
  CapabilityFromApi,
  CapabilityGrantFromApi,
  CapabilityMappingFromApi,
  CartridgeDetailFromApi,
  CartridgeFileItemFromApi,
  CartridgeListItemFromApi,
  ConnectorInstanceFromApi,
  ConnectorPackageFromApi,
  ConnectorTaskFromApi,
  CreatePipelineRunRequest,
  CreatePipelineRunResponseFromApi,
  CustomerAttributeCreatePayload,
  CustomerAttributeFromApi,
  CustomerCreatePayload,
  CustomerFromApi,
  CustomerPatchPayload,
  CustomerPlanTier,
  DeltaItemsResponseFromApi,
  DiscoveredFromApi,
  EmployeeRecordFromApi,
  EmploymentFromApi,
  FeedbackFromApi,
  FindingFromApi,
  InitiativeCreatePayload,
  InitiativeFromApi,
  InitiativePatchPayload,
  InitiativeType,
  LakeBatchListResponseFromApi,
  LakeStatusFromApi,
  LLMExecutionProfileFromApi,
  LLMInferenceRequest,
  LLMInferenceResponse,
  LLMInferenceStreamChunk,
  LLMModelFromApi,
  LogBufferEvent,
  MitigationFromApi,
  OrgUnitFromApi,
  OwnershipAssignmentCreatePayload,
  OwnershipAssignmentFromApi,
  OwnershipKind,
  PersonListResponse,
  PipelineDetailFromApi,
  PipelineRunDetailEnvelopeFromApi,
  PipelineRunDetailFromApi,
  PipelineRunStatus,
  PipelineRunSummaryFromApi,
  PipelineRunsEnvelopeFromApi,
  PipelineSummaryFromApi,
  PlanItemsResponseFromApi,
  PlatformEventEntry,
  PlatformLogEntry,
  ResourceAttributeCreatePayload,
  ResourceAttributeFromApi,
  ResourceCreatePayload,
  ResourceDataSensitivity,
  ResourceEnvironment,
  ResourceFromApi,
  ResourcePatchPayload,
  ResourcePrivilegeLevel,
  RetryPipelineRunResponseFromApi,
  ScanRunFromApi,
  SodRuleConditionFromApi,
  SodRuleFromApi,
  StepRunDetailFromApi,
  SubjectAttributeCreatePayload,
  SubjectAttributeFromApi,
  SubjectCreatePayload,
  SubjectFromApi,
  SubjectPatchPayload,
  ThreatFactFromApi,
  ThreatFactUpsertPayload,
  WorkerListResponseFromApi,
  WorkerSummaryFromApi,
  WorkloadFromApi,
} from "./types"

export { BackplaneHttpError, BackplaneSettingsError, BackplaneUnreachableError } from "./errors"

/** The backplanes in the settings; throws BackplaneSettingsError when they do not fit. */
export function getBackplanes(): Backplanes {
  return resolveBackplanes(
    vscode.workspace
      .getConfiguration("aurelion.engineeringStudio")
      .get("backplane", DEFAULT_BACKPLANES),
  )
}

/** The address of the backplane in use. */
export function getApiBaseUrl(): string {
  return getBackplanes().current.url
}

/**
 * Makes `name` the backplane in use, in the settings scope that already
 * names one (workspace folder, workspace, then user), or the user's.
 */
export async function setCurrentBackplane(name: string): Promise<void> {
  const config = vscode.workspace.getConfiguration("aurelion.engineeringStudio")
  const seen = config.inspect<Record<string, unknown>>("backplane")
  const scopes = [
    [seen?.workspaceFolderValue, vscode.ConfigurationTarget.WorkspaceFolder],
    [seen?.workspaceValue, vscode.ConfigurationTarget.Workspace],
    [seen?.globalValue, vscode.ConfigurationTarget.Global],
  ] as const
  const [value, target] = scopes.find(([v]) => v !== undefined) ?? [
    {},
    vscode.ConfigurationTarget.Global,
  ]
  await config.update("backplane", { ...value, current_backplane: name }, target)
}

/**
 * Wrapper around the global `fetch` that converts native fetch
 * failures (the only thing it raises by spec — `TypeError`) into a
 * typed `BackplaneUnreachableError`. Successful responses with any
 * status code pass through unchanged so the per-fetcher 4xx/5xx
 * handling keeps working.
 */
/**
 * Where the token for the backplane in use comes from, and who hears that
 * the backplane refused one (401). The extension sets both; without them
 * requests go without a token.
 */
let tokenSource: () => Promise<string | undefined> = async () => undefined
let onUnauthorized: () => void = () => {}

export function setAuth(source: () => Promise<string | undefined>, unauthorized: () => void): void {
  tokenSource = source
  onUnauthorized = unauthorized
}

async function withToken(init?: RequestInit): Promise<RequestInit | undefined> {
  const token = await tokenSource()
  if (!token) return init
  const headers = new Headers(init?.headers)
  headers.set("authorization", `Bearer ${token}`)
  return { ...init, headers }
}

async function safeFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    const res = await globalThis.fetch(input, await withToken(init))
    if (res.status === 401) onUnauthorized()
    // Any HTTP response (200 or 500) proves the backplane port is
    // reachable. Only the TCP-level catch below marks it down.
    backplaneReachability.markReachable()
    return res
  } catch (cause) {
    // AbortError is an explicit caller-driven cancellation
    // (AbortController.abort()) — not a network failure. Re-throw
    // unchanged so the caller can distinguish.
    if (cause instanceof Error && cause.name === "AbortError") {
      throw cause
    }
    backplaneReachability.markUnreachable()
    throw new BackplaneUnreachableError(cause)
  }
}

export async function fetchApplications(): Promise<ApplicationFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/applications`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Applications request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ApplicationFromApi[]>
}

export async function updateApplication(
  id: string,
  payload: ApplicationPatchPayload,
): Promise<ApplicationFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/applications/${id}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Update application request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ApplicationFromApi>
}

export async function createApplication(
  payload: ApplicationCreatePayload,
): Promise<ApplicationFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/applications`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Application not created (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ApplicationFromApi>
}

export async function deleteApplication(id: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/applications/${encodeURIComponent(id)}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Application not deleted (${res.status}): ${await failureDetail(res)}`,
    )
  }
}

export async function fetchMatchingConnectorInstances(
  applicationId: string,
  options?: { onlineOnly?: boolean },
): Promise<ConnectorInstanceFromApi[]> {
  const onlineOnly = options?.onlineOnly ?? true
  const qs = onlineOnly === false ? "?online_only=false" : ""
  const url = `${getApiBaseUrl()}/api/v0/applications/${applicationId}/matching-connector-instances${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Matching connectors request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ConnectorInstanceFromApi[]>
}

async function failureDetail(res: Response): Promise<string> {
  const text = await res.text().catch(() => "")
  try {
    const body = JSON.parse(text) as { detail?: unknown }
    if (typeof body.detail === "string") return body.detail
  } catch {
    // not JSON — fall back to the raw text
  }
  return text || res.statusText
}

/** The agent packages kept, newest first. */
export async function fetchConnectorPackages(): Promise<ConnectorPackageFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/connector-packages`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Packages request failed (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ConnectorPackageFromApi[]>
}

/** Uploads a package file under its own name. */
export async function addConnectorPackage(
  name: string,
  content: Uint8Array,
): Promise<ConnectorPackageFromApi> {
  const form = new FormData()
  form.append("file", new Blob([content]), name)
  const url = `${getApiBaseUrl()}/api/v0/connector-packages`
  const res = await safeFetch(url, { method: "POST", body: form })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Package not added (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ConnectorPackageFromApi>
}

export async function removeConnectorPackage(sha256: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/connector-packages/${encodeURIComponent(sha256)}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Package not removed (${res.status}): ${await failureDetail(res)}`,
    )
  }
}

/** Sends the system's connector a task to install the agent on its machine. */
export async function installAgent(application: string): Promise<ConnectorTaskFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/connector-tasks/install`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ application }),
  })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Agent install not sent (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ConnectorTaskFromApi>
}

export async function fetchConnectorTask(id: string): Promise<ConnectorTaskFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/connector-tasks/${encodeURIComponent(id)}`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Task request failed (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ConnectorTaskFromApi>
}

/** Objects the estate found that no system is made of yet. */
export async function fetchDiscovered(): Promise<DiscoveredFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/estate/discovered`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Estate request failed (${res.status}): ${await failureDetail(res)}`,
    )
  }
  const body = (await res.json()) as { discovered: DiscoveredFromApi[] }
  return body.discovered
}

export async function fetchConnectorInstances(): Promise<ConnectorInstanceFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/connector-instances`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Connectors request failed (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ConnectorInstanceFromApi[]>
}

export async function setConnectorTags(
  instanceId: string,
  tags: string[],
): Promise<ConnectorInstanceFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/connector-instances/${encodeURIComponent(instanceId)}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tags }),
  })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Tags not saved (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ConnectorInstanceFromApi>
}

export async function fetchApplicationTarget(id: string): Promise<ApplicationTargetFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/applications/${encodeURIComponent(id)}/target`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Connection request failed (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ApplicationTargetFromApi>
}

export async function setApplicationTarget(
  id: string,
  block: ApplicationTargetBlock,
): Promise<ApplicationTargetFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/applications/${encodeURIComponent(id)}/target`
  const res = await safeFetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(block),
  })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Connection not saved (${res.status}): ${await failureDetail(res)}`,
    )
  }
  return res.json() as Promise<ApplicationTargetFromApi>
}

export async function removeConnectorInstance(instanceId: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/connector-instances/${encodeURIComponent(instanceId)}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Connector not removed (${res.status}): ${await failureDetail(res)}`,
    )
  }
}

export type FetchLogBufferParams = {
  targetType: string
  targetId: string
  limit?: number
  order: "asc" | "desc"
  fromTs?: string
}

export async function fetchLogBufferEvents(
  params: FetchLogBufferParams,
): Promise<LogBufferEvent[]> {
  const search = new URLSearchParams()
  search.set("target_type", params.targetType)
  search.set("target_id", params.targetId)
  search.set("limit", String(params.limit ?? 50))
  search.set("order", params.order)
  if (params.fromTs !== undefined && params.fromTs !== "") {
    search.set("from_ts", params.fromTs)
  }
  const url = `${getApiBaseUrl()}/api/v0/log-buffer?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Log buffer request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Log buffer response is not a JSON array")
  }
  return data as LogBufferEvent[]
}

// ─── Customer client methods ─────────────────────────────────────────────────

export async function fetchCustomers(params?: {
  plan_tier?: CustomerPlanTier
  limit?: number
  offset?: number
}): Promise<CustomerFromApi[]> {
  const search = new URLSearchParams()
  if (params?.plan_tier !== undefined) {
    search.set("plan_tier", params.plan_tier)
  }
  search.set("limit", String(params?.limit ?? 1000))
  search.set("offset", String(params?.offset ?? 0))
  const url = `${getApiBaseUrl()}/api/v0/customers?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Customers request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data = (await res.json()) as { items: CustomerFromApi[] }
  return data.items
}

export async function fetchCustomer(id: string): Promise<CustomerFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/customers/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Customer request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<CustomerFromApi>
}

export async function createCustomer(payload: CustomerCreatePayload): Promise<CustomerFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/customers`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Create customer request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<CustomerFromApi>
}

export async function updateCustomer(
  id: string,
  payload: CustomerPatchPayload,
): Promise<CustomerFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/customers/${id}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Update customer request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<CustomerFromApi>
}

export async function fetchCustomerAttributes(id: string): Promise<CustomerAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/customers/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Customer attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<CustomerAttributeFromApi[]>
}

export async function addCustomerAttribute(
  id: string,
  payload: CustomerAttributeCreatePayload,
): Promise<CustomerAttributeFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/customers/${id}/attributes`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Add customer attribute request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<CustomerAttributeFromApi>
}

export async function removeCustomerAttribute(id: string, key: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/customers/${id}/attributes/${encodeURIComponent(key)}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Remove customer attribute request failed (${res.status}): ${text || res.statusText}`,
    )
  }
}

// ─── Principal client methods ────────────────────────────────────────────────

export async function fetchPrincipal(id: string): Promise<import("./types").PrincipalFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/principals/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Principal request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<import("./types").PrincipalFromApi>
}

export async function lockPrincipal(id: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/principals/${id}/lock`
  const res = await safeFetch(url, { method: "POST" })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Lock principal request failed (${res.status}): ${text || res.statusText}`,
    )
  }
}

export async function unlockPrincipal(id: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/principals/${id}/unlock`
  const res = await safeFetch(url, { method: "POST" })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Unlock principal request failed (${res.status}): ${text || res.statusText}`,
    )
  }
}

export async function fetchPrincipalAttributes(
  id: string,
): Promise<import("./types").PrincipalAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/principals/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Principal attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<import("./types").PrincipalAttributeFromApi[]>
}

export async function fetchPrincipals(params?: {
  limit?: number
  offset?: number
}): Promise<SubjectFromApi[]> {
  const search = new URLSearchParams()
  search.set("limit", String(params?.limit ?? 1000))
  search.set("offset", String(params?.offset ?? 0))
  const url = `${getApiBaseUrl()}/api/v0/principals?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Principals request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data = (await res.json()) as { items: SubjectFromApi[] }
  return data.items
}

export async function fetchSubject(id: string): Promise<SubjectFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/subjects/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Subject request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<SubjectFromApi>
}

export async function createSubject(payload: SubjectCreatePayload): Promise<SubjectFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/subjects`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Create subject request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<SubjectFromApi>
}

export async function updateSubject(
  id: string,
  payload: SubjectPatchPayload,
): Promise<SubjectFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/subjects/${id}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Update subject request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<SubjectFromApi>
}

export async function fetchSubjectAttributes(id: string): Promise<SubjectAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/subjects/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Subject attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<SubjectAttributeFromApi[]>
}

export async function addSubjectAttribute(
  id: string,
  payload: SubjectAttributeCreatePayload,
): Promise<SubjectAttributeFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/subjects/${id}/attributes`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Add subject attribute request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<SubjectAttributeFromApi>
}

export async function removeSubjectAttribute(id: string, key: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/subjects/${id}/attributes/${encodeURIComponent(key)}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Remove subject attribute request failed (${res.status}): ${text || res.statusText}`,
    )
  }
}

// ─── Account client methods ──────────────────────────────────────────────────

export async function fetchAccounts(params?: {
  application_id?: string
  status?: AccountStatus
  subject_id?: string
}): Promise<AccountFromApi[]> {
  const search = new URLSearchParams()
  if (params?.application_id !== undefined) {
    search.set("application_id", params.application_id)
  }
  if (params?.status !== undefined) {
    search.set("status", params.status)
  }
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/accounts${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Accounts request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccountFromApi[]>
}

export async function fetchAccount(id: string): Promise<AccountFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/accounts/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Account request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccountFromApi>
}

export async function updateAccount(
  id: string,
  payload: AccountPatchPayload,
): Promise<AccountFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/accounts/${id}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Update account request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccountFromApi>
}

// ─── Resource client methods ─────────────────────────────────────────────────

export async function fetchResources(params?: {
  application_id?: string
  kind?: string
  privilege_level?: ResourcePrivilegeLevel
  environment?: ResourceEnvironment
  data_sensitivity?: ResourceDataSensitivity
}): Promise<ResourceFromApi[]> {
  const search = new URLSearchParams()
  if (params?.application_id !== undefined) {
    search.set("application_id", params.application_id)
  }
  if (params?.kind !== undefined) {
    search.set("kind", params.kind)
  }
  if (params?.privilege_level !== undefined) {
    search.set("privilege_level", params.privilege_level)
  }
  if (params?.environment !== undefined) {
    search.set("environment", params.environment)
  }
  if (params?.data_sensitivity !== undefined) {
    search.set("data_sensitivity", params.data_sensitivity)
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/resources${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Resources request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ResourceFromApi[]>
}

export async function fetchResource(id: string): Promise<ResourceFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/resources/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Resource request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ResourceFromApi>
}

export async function createResource(payload: ResourceCreatePayload): Promise<ResourceFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/resources`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Create resource request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ResourceFromApi>
}

export async function updateResource(
  id: string,
  payload: ResourcePatchPayload,
): Promise<ResourceFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/resources/${id}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Update resource request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ResourceFromApi>
}

export async function fetchResourceAttributes(id: string): Promise<ResourceAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/resources/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Resource attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ResourceAttributeFromApi[]>
}

export async function addResourceAttribute(
  id: string,
  payload: ResourceAttributeCreatePayload,
): Promise<ResourceAttributeFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/resources/${id}/attributes`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Add resource attribute request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ResourceAttributeFromApi>
}

export async function removeResourceAttribute(id: string, key: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/resources/${id}/attributes/${encodeURIComponent(key)}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Remove resource attribute request failed (${res.status}): ${text || res.statusText}`,
    )
  }
}

// ─── AccessArtifact client methods ───────────────────────────────────────────

export async function fetchAccessArtifacts(params?: {
  application_id?: string
  source_kind?: string
  limit?: number
  offset?: number
}): Promise<AccessArtifactFromApi[]> {
  const search = new URLSearchParams()
  if (params?.application_id !== undefined) {
    search.set("application_id", params.application_id)
  }
  if (params?.source_kind !== undefined) {
    search.set("source_kind", params.source_kind)
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/access-artifacts${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Access artifacts request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessArtifactFromApi[]>
}

export async function fetchAccessArtifact(id: string): Promise<AccessArtifactFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/access-artifacts/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Access artifact request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessArtifactFromApi>
}

// ─── AccessFact client methods ────────────────────────────────────────────────

export async function fetchAccessFacts(params?: {
  subject_id?: string
  resource_id?: string
  account_id?: string
  action?: string
  effect?: string
  valid_at?: string
  limit?: number
  offset?: number
}): Promise<AccessFactFromApi[]> {
  const search = new URLSearchParams()
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  if (params?.resource_id !== undefined) {
    search.set("resource_id", params.resource_id)
  }
  if (params?.account_id !== undefined) {
    search.set("account_id", params.account_id)
  }
  if (params?.action !== undefined) {
    search.set("action", params.action)
  }
  if (params?.effect !== undefined) {
    search.set("effect", params.effect)
  }
  if (params?.valid_at !== undefined) {
    search.set("valid_at", params.valid_at)
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/access-facts${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Access facts request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessFactFromApi[]>
}

export async function fetchAccessFact(id: string): Promise<AccessFactFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/access-facts/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Access fact request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessFactFromApi>
}

// ─── ArtifactBinding client methods ──────────────────────────────────────────

export async function fetchArtifactBindings(params?: {
  artifact_id?: string
  access_fact_id?: string
  resource_id?: string
  account_id?: string
  limit?: number
  offset?: number
}): Promise<ArtifactBindingFromApi[]> {
  const search = new URLSearchParams()
  if (params?.artifact_id !== undefined) {
    search.set("artifact_id", params.artifact_id)
  }
  if (params?.access_fact_id !== undefined) {
    search.set("access_fact_id", params.access_fact_id)
  }
  if (params?.resource_id !== undefined) {
    search.set("resource_id", params.resource_id)
  }
  if (params?.account_id !== undefined) {
    search.set("account_id", params.account_id)
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/artifact-bindings${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Artifact bindings request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ArtifactBindingFromApi[]>
}

export async function fetchArtifactBinding(id: string): Promise<ArtifactBindingFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/artifact-bindings/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Artifact binding request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ArtifactBindingFromApi>
}

// ─── Initiative client methods ────────────────────────────────────────────────

export async function fetchInitiatives(params?: {
  access_fact_id?: string
  type?: InitiativeType
  limit?: number
  offset?: number
}): Promise<InitiativeFromApi[]> {
  const search = new URLSearchParams()
  if (params?.access_fact_id !== undefined) {
    search.set("access_fact_id", params.access_fact_id)
  }
  if (params?.type !== undefined) {
    search.set("type", params.type)
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/initiatives${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Initiatives request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<InitiativeFromApi[]>
}

export async function fetchInitiative(id: string): Promise<InitiativeFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/initiatives/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Initiative request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<InitiativeFromApi>
}

export async function createInitiative(
  payload: InitiativeCreatePayload,
): Promise<InitiativeFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/initiatives`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Create initiative request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<InitiativeFromApi>
}

export async function updateInitiative(
  id: string,
  payload: InitiativePatchPayload,
): Promise<InitiativeFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/initiatives/${id}`
  const res = await safeFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Update initiative request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<InitiativeFromApi>
}

// ─── Ownership Assignment client methods ─────────────────────────────────────

export async function fetchOwnershipAssignments(params?: {
  subject_id?: string
  resource_id?: string
  account_id?: string
  kind?: OwnershipKind
  limit?: number
  offset?: number
}): Promise<OwnershipAssignmentFromApi[]> {
  const search = new URLSearchParams()
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  if (params?.resource_id !== undefined) {
    search.set("resource_id", params.resource_id)
  }
  if (params?.account_id !== undefined) {
    search.set("account_id", params.account_id)
  }
  if (params?.kind !== undefined) {
    search.set("kind", params.kind)
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/ownership-assignments${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Ownership assignments request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<OwnershipAssignmentFromApi[]>
}

export async function fetchOwnershipAssignment(id: string): Promise<OwnershipAssignmentFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/ownership-assignments/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Ownership assignment request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<OwnershipAssignmentFromApi>
}

export async function createOwnershipAssignment(
  payload: OwnershipAssignmentCreatePayload,
): Promise<OwnershipAssignmentFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/ownership-assignments`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Create ownership assignment request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<OwnershipAssignmentFromApi>
}

export async function deleteOwnershipAssignment(id: string): Promise<void> {
  const url = `${getApiBaseUrl()}/api/v0/ownership-assignments/${id}`
  const res = await safeFetch(url, { method: "DELETE" })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Delete ownership assignment request failed (${res.status}): ${text || res.statusText}`,
    )
  }
}

// ─── AccessUsageFact client methods ──────────────────────────────────────────

export async function fetchAccessUsageFacts(params?: {
  subject_id?: string
  resource_id?: string
  access_fact_id?: string
  since?: string
  limit?: number
  offset?: number
}): Promise<AccessUsageFactFromApi[]> {
  const search = new URLSearchParams()
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  if (params?.resource_id !== undefined) {
    search.set("resource_id", params.resource_id)
  }
  if (params?.access_fact_id !== undefined) {
    search.set("access_fact_id", params.access_fact_id)
  }
  if (params?.since !== undefined) {
    search.set("since", params.since)
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/access-usage-facts${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Access usage facts request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessUsageFactFromApi[]>
}

export async function fetchAccessUsageFact(id: string): Promise<AccessUsageFactFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/access-usage-facts/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Access usage fact request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessUsageFactFromApi>
}

export async function createAccessUsageFact(
  payload: AccessUsageFactCreatePayload,
): Promise<AccessUsageFactFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/access-usage-facts`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Create access usage fact request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<AccessUsageFactFromApi>
}

// ─── ThreatFact client methods ────────────────────────────────────────────────

export async function fetchThreatFacts(params?: {
  subject_id?: string
  account_id?: string
  min_risk_score?: number
  limit?: number
  offset?: number
}): Promise<ThreatFactFromApi[]> {
  const search = new URLSearchParams()
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  if (params?.account_id !== undefined) {
    search.set("account_id", params.account_id)
  }
  if (params?.min_risk_score !== undefined) {
    search.set("min_risk_score", String(params.min_risk_score))
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/threat-facts${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Threat facts request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ThreatFactFromApi[]>
}

export async function fetchThreatFact(id: string): Promise<ThreatFactFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/threat-facts/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Threat fact request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ThreatFactFromApi>
}

export async function upsertThreatFact(
  subjectId: string,
  payload: ThreatFactUpsertPayload,
): Promise<ThreatFactFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/threat-facts/${subjectId}`
  const res = await safeFetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Upsert threat fact request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<ThreatFactFromApi>
}

// ─── Platform observability (Events & Logs panel) ────────────────────────────

export async function fetchPlatformEvents(limit?: number): Promise<PlatformEventEntry[]> {
  const search = new URLSearchParams()
  search.set("limit", String(limit ?? 50))
  const url = `${getApiBaseUrl()}/api/v0/platform/events?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Platform events request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Platform events response is not a JSON array")
  }
  return data as PlatformEventEntry[]
}

// ─── Person client methods ────────────────────────────────────────────────────

export async function fetchPersons(params: {
  limit: number
  offset: number
}): Promise<PersonListResponse> {
  const url = `${getApiBaseUrl()}/api/v0/persons?limit=${params.limit}&offset=${params.offset}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Persons request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<PersonListResponse>
}

export async function fetchPersonAttributes(
  id: string,
): Promise<import("./types").PersonAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/persons/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Person attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<import("./types").PersonAttributeFromApi[]>
}

// ─── Employment client methods ────────────────────────────────────────────────

export async function fetchEmployment(id: string): Promise<EmploymentFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/employments/${id}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Employment request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<EmploymentFromApi>
}

export async function fetchEmploymentsByPerson(personId: string): Promise<EmploymentFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/persons/${personId}/employments`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Person employments request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Person employments response is not a JSON array")
  }
  return data as EmploymentFromApi[]
}

// ─── Workload client methods ─────────────────────────────────────────────────

export async function fetchWorkloadAttributes(
  id: string,
): Promise<import("./types").WorkloadAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/workloads/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Workload attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<import("./types").WorkloadAttributeFromApi[]>
}

export async function fetchWorkloads(params?: {
  limit?: number
  offset?: number
}): Promise<WorkloadFromApi[]> {
  const search = new URLSearchParams()
  search.set("limit", String(params?.limit ?? 1000))
  search.set("offset", String(params?.offset ?? 0))
  const url = `${getApiBaseUrl()}/api/v0/workloads?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Workloads request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data = (await res.json()) as { items: WorkloadFromApi[] }
  return data.items
}

// ─── OrgUnit client methods ──────────────────────────────────────────────────

export async function fetchOrgUnits(params?: {
  limit?: number
  offset?: number
}): Promise<OrgUnitFromApi[]> {
  const search = new URLSearchParams()
  search.set("limit", String(params?.limit ?? 1000))
  search.set("offset", String(params?.offset ?? 0))
  const url = `${getApiBaseUrl()}/api/v0/org-units?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Org units request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data = (await res.json()) as { items: OrgUnitFromApi[] }
  return data.items
}

// ─── EmployeeRecord client methods ────────────────────────────────────────────

export async function fetchEmployeeRecords(params?: {
  limit?: number
}): Promise<EmployeeRecordFromApi[]> {
  const search = new URLSearchParams()
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/employee-records${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Employee records request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Employee records response is not a JSON array")
  }
  return data as EmployeeRecordFromApi[]
}

export async function fetchEmployeeRecordAttributes(
  id: string,
): Promise<import("./types").EmployeeRecordAttributeFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/employee-records/${id}/attributes`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Employee record attributes request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<import("./types").EmployeeRecordAttributeFromApi[]>
}

export async function fetchEmployeeRecordMatch(
  recordId: string,
): Promise<import("./types").EmployeeRecordMatchFromApi | null> {
  const url = `${getApiBaseUrl()}/api/v0/employee-records/${recordId}/match`
  const res = await safeFetch(url)
  if (res.status === 204) {
    return null
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Employee record match request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<import("./types").EmployeeRecordMatchFromApi>
}

export async function fetchEmployeeRecordMatches(): Promise<
  import("./types").EmployeeRecordMatchFromApi[]
> {
  const url = `${getApiBaseUrl()}/api/v0/employee-record-matches`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Employee record matches request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Employee record matches response is not a JSON array")
  }
  return data as import("./types").EmployeeRecordMatchFromApi[]
}

// ─── Access Analysis client methods ──────────────────────────────────────────

export async function fetchCapabilities(): Promise<CapabilityFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/capabilities`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Capabilities request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Capabilities response is not a JSON array")
  }
  return data as CapabilityFromApi[]
}

export async function fetchCapabilityMappings(): Promise<CapabilityMappingFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/capability-mappings`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Capability mappings request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Capability mappings response is not a JSON array")
  }
  return data as CapabilityMappingFromApi[]
}

export async function fetchCapabilityGrants(params?: {
  subject_id?: string
}): Promise<CapabilityGrantFromApi[]> {
  const search = new URLSearchParams()
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/capability-grants${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Capability grants request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Capability grants response is not a JSON array")
  }
  return data as CapabilityGrantFromApi[]
}

export async function fetchSodRules(): Promise<SodRuleFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/sod-rules`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `SoD rules request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("SoD rules response is not a JSON array")
  }
  return data as SodRuleFromApi[]
}

export async function fetchSodRuleConditions(ruleId: number): Promise<SodRuleConditionFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/sod-rules/${ruleId}/conditions`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `SoD rule conditions request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("SoD rule conditions response is not a JSON array")
  }
  return data as SodRuleConditionFromApi[]
}

export async function fetchFindings(): Promise<FindingFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/findings`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Findings request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Findings response is not a JSON array")
  }
  return data as FindingFromApi[]
}

export async function fetchMitigations(): Promise<MitigationFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/mitigations`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Mitigations request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Mitigations response is not a JSON array")
  }
  return data as MitigationFromApi[]
}

export async function fetchScanRuns(): Promise<ScanRunFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/scan-runs`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Scan runs request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Scan runs response is not a JSON array")
  }
  return data as ScanRunFromApi[]
}

export async function fetchFeedbacks(): Promise<FeedbackFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/feedbacks`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Feedbacks request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Feedbacks response is not a JSON array")
  }
  return data as FeedbackFromApi[]
}

// ─── LLM Platform client methods ─────────────────────────────────────────────

export async function fetchLlmModels(): Promise<LLMModelFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/llm/models`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `LLM models request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("LLM models response is not a JSON array")
  }
  return data as LLMModelFromApi[]
}

export async function fetchLlmExecutionProfiles(): Promise<LLMExecutionProfileFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/llm/execution-profiles`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `LLM execution profiles request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("LLM execution profiles response is not a JSON array")
  }
  return data as LLMExecutionProfileFromApi[]
}

// ─── LLM Inference client methods ────────────────────────────────────────────

export async function runInference(
  req: LLMInferenceRequest,
  signal?: AbortSignal,
): Promise<LLMInferenceResponse> {
  const url = `${getApiBaseUrl()}/api/v0/inference`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Inference request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<LLMInferenceResponse>
}

export async function* streamInference(
  req: LLMInferenceRequest,
  signal: AbortSignal,
  options?: Pick<SseParserOptions, "onParseError">,
): AsyncGenerator<LLMInferenceStreamChunk> {
  const url = `${getApiBaseUrl()}/api/v0/inference/stream`
  const res = await safeFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(req),
    signal,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Inference stream request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  if (res.body === null) {
    throw new Error("stream body missing")
  }
  yield* parseSseStream(res.body, {
    signal,
    onParseError: options?.onParseError,
  }) as AsyncGenerator<LLMInferenceStreamChunk>
}

// ─── Lake client methods ──────────────────────────────────────────────────────

export async function fetchLakeBatches(params?: {
  limit?: number
  cursor?: string
}): Promise<LakeBatchListResponseFromApi> {
  const search = new URLSearchParams()
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit))
  }
  if (params?.cursor !== undefined && params.cursor !== "") {
    search.set("cursor", params.cursor)
  }
  const qs = search.toString() ? `?${search.toString()}` : ""
  const url = `${getApiBaseUrl()}/api/v0/datalake/batches${qs}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Lake batches request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<LakeBatchListResponseFromApi>
}

export async function fetchLakeStatus(): Promise<LakeStatusFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/lake/status`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Lake status request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<LakeStatusFromApi>
}

export async function fetchPlatformLogs(params: {
  limit?: number
  level?: string
}): Promise<PlatformLogEntry[]> {
  const search = new URLSearchParams()
  search.set("limit", String(params.limit ?? 50))
  if (params.level !== undefined && params.level !== "") {
    search.set("level", params.level)
  }
  const url = `${getApiBaseUrl()}/api/v0/platform/logs?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Platform logs request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Platform logs response is not a JSON array")
  }
  return data as PlatformLogEntry[]
}

// ─── Orchestrator: Pipeline runs ─────────────────────────────────────────────

export async function fetchPipelineRuns(params: {
  status?: PipelineRunStatus[]
  limit?: number
  offset?: number
  pipeline?: string
}): Promise<PipelineRunSummaryFromApi[]> {
  const search = new URLSearchParams()
  if (params.status !== undefined) {
    for (const s of params.status) {
      search.append("status", s)
    }
  }
  if (params.pipeline !== undefined && params.pipeline !== "") {
    search.set("pipeline", params.pipeline)
  }
  search.set("limit", String(params.limit ?? 100))
  if (params.offset !== undefined && params.offset > 0) {
    search.set("offset", String(params.offset))
  }
  const url = `${getApiBaseUrl()}/api/v0/pipelines/runs?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Pipeline runs request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data = (await res.json()) as Partial<PipelineRunsEnvelopeFromApi> & {
    items?: unknown
  }
  if (!Array.isArray(data.items)) {
    throw new Error("Pipeline runs response is not an envelope with items array")
  }
  return data.items as PipelineRunSummaryFromApi[]
}

export async function fetchPipelineRunDetail(runId: string): Promise<PipelineRunDetailFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/runs/${encodeURIComponent(runId)}`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Pipeline run detail request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  const env = (await res.json()) as PipelineRunDetailEnvelopeFromApi
  if (env.run === undefined || env.run === null) {
    throw new Error("Pipeline run detail envelope missing 'run'")
  }
  return { ...env.run, steps: env.steps ?? [] }
}

export async function fetchPipelineStepDetail(
  runId: string,
  stepName: string,
): Promise<StepRunDetailFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepName)}`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Pipeline step detail request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  return res.json() as Promise<StepRunDetailFromApi>
}

/**
 * Fetch step-run detail by step UUID. Backplane's
 * `GET /api/v0/pipelines/runs/{run_id}/steps/{step}` accepts either a
 * step_name or a UUID — the handler resolves by UUID first, then by
 * name. Both call sites (DAG lazy click + named step lookup) share
 * this endpoint.
 */
export async function fetchStepDetail(
  runId: string,
  stepId: string,
): Promise<StepRunDetailFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepId)}`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Step detail request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  return res.json() as Promise<StepRunDetailFromApi>
}

async function _extractErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as Record<string, unknown>
    const detail = body.detail
    if (typeof detail === "string") {
      return detail
    }
    if (detail !== undefined) {
      try {
        return JSON.stringify(detail)
      } catch {
        return String(detail)
      }
    }
  } catch {
    // ignore JSON parse failure
  }
  return response.statusText
}

export async function cancelPipelineRun(runId: string): Promise<CancelPipelineRunResponseFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/runs/${encodeURIComponent(runId)}/cancel`
  const res = await safeFetch(url, { method: "POST" })
  if (!res.ok) {
    const detail = await _extractErrorDetail(res)
    throw new BackplaneHttpError(
      res.status,
      `Cancel pipeline run request failed (${res.status}): ${detail}`,
    )
  }
  return res.json() as Promise<CancelPipelineRunResponseFromApi>
}

export async function retryPipelineRun(runId: string): Promise<RetryPipelineRunResponseFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/runs/${encodeURIComponent(runId)}/retry`
  const res = await safeFetch(url, { method: "POST" })
  if (!res.ok) {
    const detail = await _extractErrorDetail(res)
    throw new BackplaneHttpError(
      res.status,
      `Retry pipeline run request failed (${res.status}): ${detail}`,
    )
  }
  return res.json() as Promise<RetryPipelineRunResponseFromApi>
}

// ─── Orchestrator: Pipeline definitions + trigger ────────────────────────────

/** Structured error thrown by triggerPipelineRun on non-2xx responses. */
export class TriggerPipelineRunError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(`Trigger pipeline run failed (${status}): ${detail}`)
    this.name = "TriggerPipelineRunError"
    this.status = status
    this.detail = detail
  }
}

export async function fetchPipelines(): Promise<PipelineSummaryFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Pipelines request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Pipelines response is not a JSON array")
  }
  return data as PipelineSummaryFromApi[]
}

export async function fetchPipelineDetail(name: string): Promise<PipelineDetailFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/${encodeURIComponent(name)}`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Pipeline detail request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  return res.json() as Promise<PipelineDetailFromApi>
}

/**
 * GET /api/v0/pipelines/{name}/source — the raw YAML the loader read.
 * Backplane reads the file fresh on every call (`text/plain`), so an
 * operator who edits the file on disk between reloads sees the current
 * contents.
 */
export async function fetchPipelineSource(name: string): Promise<string> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/${encodeURIComponent(name)}/source`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Pipeline source request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  return res.text()
}

// ─── Pipeline schema (.well-known) ───────────────────────────────────────────

/**
 * Fetch the merged pipeline JSON schema from the kernel.
 * Endpoint is unversioned by design — `/.well-known/` is never under `/api/v0/`.
 * Returns `unknown`; object-shape validation lives in liveSchemaFetcher.
 *
 * @param signal  Optional AbortSignal (e.g. from a 5s AbortController timeout).
 */
export async function fetchPipelineSchema(signal?: AbortSignal): Promise<unknown> {
  const url = `${getApiBaseUrl()}/.well-known/pipeline-schema.json`
  const res = await safeFetch(url, { signal })
  if (!res.ok) {
    const detail = await _extractErrorDetail(res)
    throw new BackplaneHttpError(
      res.status,
      `Pipeline schema request failed (${res.status}): ${detail}`,
    )
  }
  return res.json()
}

// ─── Access State: fetchers ───────────────────────────────────────────────────

/**
 * Fetches accounts for the Account State "List" tab.
 * Thin wrapper over fetchAccounts.
 */
export async function fetchAccountsForState(params?: {
  limit?: number
  application_id?: string
  status?: AccountStatus
  subject_id?: string
}): Promise<AccountFromApi[]> {
  return fetchAccounts({ limit: 50, ...params })
}

/**
 * Fetches pending incoming reconciliation delta items filtered to entity_type=account.
 */
export async function fetchAccountIncomingDeltaItems(params?: {
  status?: string
  limit?: number
  cursor?: string
}): Promise<DeltaItemsResponseFromApi> {
  return fetchIncomingDeltaItems({
    entity_type: "account",
    status: params?.status ?? "pending",
    limit: params?.limit ?? 50,
    cursor: params?.cursor,
  })
}

/**
 * Fetches active outgoing plan items for account-related kinds.
 */
export async function fetchAccountOutgoingPlanItems(params?: {
  execution_status?: string
  plan_status?: string
  limit?: number
  offset?: number
}): Promise<PlanItemsResponseFromApi> {
  return fetchOutgoingPlanItems({
    execution_status: params?.execution_status ?? "proposed,executing",
    plan_status: params?.plan_status ?? "active",
    kind: "account_create,account_invite,account_activate,account_suspend,account_disable",
    limit: params?.limit ?? 50,
    offset: params?.offset,
  })
}

/**
 * Fetches combined diff count for the Account State badge.
 * Calls incoming + outgoing count endpoints in parallel with account-specific filters.
 */
export async function fetchAccountStateDiffCount(): Promise<AccessStateDiffCount> {
  const incomingUrl = `${getApiBaseUrl()}/api/v0/inventory-reconciles/delta-items/count?status=pending&entity_type=account`
  const outgoingUrl = `${getApiBaseUrl()}/api/v0/plans/items/count?execution_status=proposed,executing&plan_status=active&kind=account_create,account_invite,account_activate,account_suspend,account_disable`
  const [incomingRes, outgoingRes] = await Promise.all([
    safeFetch(incomingUrl),
    safeFetch(outgoingUrl),
  ])
  const incomingCount = incomingRes.ok ? ((await incomingRes.json()) as { count: number }).count : 0
  const outgoingCount = outgoingRes.ok ? ((await outgoingRes.json()) as { count: number }).count : 0
  return {
    incoming: incomingCount,
    outgoing: outgoingCount,
    total: incomingCount + outgoingCount,
  }
}

/**
 * Fetches access facts for the Access State "List" tab.
 * Thin wrapper over fetchAccessFacts with a fixed limit.
 */
export async function fetchAccessFactsForState(params?: {
  subject_id?: string
  resource_id?: string
  account_id?: string
  action?: string
  effect?: string
  limit?: number
  offset?: number
}): Promise<AccessFactFromApi[]> {
  return fetchAccessFacts({ limit: 50, ...params })
}

/**
 * Fetches pending incoming reconciliation delta items.
 * Endpoint: GET /api/v0/inventory-reconciles/delta-items
 */
export async function fetchIncomingDeltaItems(params?: {
  status?: string
  application_id?: string
  entity_type?: string
  subject_id?: string
  account_id?: string
  resource_id?: string
  operation?: string
  limit?: number
  cursor?: string
}): Promise<DeltaItemsResponseFromApi> {
  const search = new URLSearchParams()
  search.set("status", params?.status ?? "pending")
  search.set("limit", String(params?.limit ?? 50))
  if (params?.application_id !== undefined) {
    search.set("application_id", params.application_id)
  }
  if (params?.entity_type !== undefined) {
    search.set("entity_type", params.entity_type)
  }
  if (params?.subject_id !== undefined) {
    search.set("subject_id", params.subject_id)
  }
  if (params?.account_id !== undefined) {
    search.set("account_id", params.account_id)
  }
  if (params?.resource_id !== undefined) {
    search.set("resource_id", params.resource_id)
  }
  if (params?.operation !== undefined) {
    search.set("operation", params.operation)
  }
  if (params?.cursor !== undefined && params.cursor !== "") {
    search.set("cursor", params.cursor)
  }
  const url = `${getApiBaseUrl()}/api/v0/inventory-reconciles/delta-items?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Incoming delta items request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<DeltaItemsResponseFromApi>
}

/**
 * Fetches active outgoing plan items (proposed + executing).
 * Endpoint: GET /api/v0/plans/items
 */
export async function fetchOutgoingPlanItems(params?: {
  execution_status?: string
  plan_status?: string
  kind?: string
  application?: string
  plan_id?: string
  subject_ref?: string
  subject_type?: string
  limit?: number
  offset?: number
}): Promise<PlanItemsResponseFromApi> {
  const search = new URLSearchParams()
  search.set("execution_status", params?.execution_status ?? "proposed,executing")
  search.set("plan_status", params?.plan_status ?? "active")
  search.set("limit", String(params?.limit ?? 50))
  if (params?.kind !== undefined) {
    search.set("kind", params.kind)
  }
  if (params?.application !== undefined) {
    search.set("application", params.application)
  }
  if (params?.plan_id !== undefined) {
    search.set("plan_id", params.plan_id)
  }
  if (params?.subject_ref !== undefined) {
    search.set("subject_ref", params.subject_ref)
  }
  if (params?.subject_type !== undefined) {
    search.set("subject_type", params.subject_type)
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset))
  }
  const url = `${getApiBaseUrl()}/api/v0/plans/items?${search.toString()}`
  const res = await safeFetch(url)
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new BackplaneHttpError(
      res.status,
      `Outgoing plan items request failed (${res.status}): ${text || res.statusText}`,
    )
  }
  return res.json() as Promise<PlanItemsResponseFromApi>
}

/**
 * Fetches combined diff count for the Access State badge.
 * Calls incoming + outgoing count endpoints in parallel.
 */
export async function fetchAccessStateDiffCount(): Promise<AccessStateDiffCount> {
  const incomingUrl = `${getApiBaseUrl()}/api/v0/inventory-reconciles/delta-items/count?status=pending`
  const outgoingUrl = `${getApiBaseUrl()}/api/v0/plans/items/count?execution_status=proposed,executing&plan_status=active`
  const [incomingRes, outgoingRes] = await Promise.all([
    safeFetch(incomingUrl),
    safeFetch(outgoingUrl),
  ])
  const incomingCount = incomingRes.ok ? ((await incomingRes.json()) as { count: number }).count : 0
  const outgoingCount = outgoingRes.ok ? ((await outgoingRes.json()) as { count: number }).count : 0
  return {
    incoming: incomingCount,
    outgoing: outgoingCount,
    total: incomingCount + outgoingCount,
  }
}

export async function triggerPipelineRun(
  pipelineName: string,
  req: CreatePipelineRunRequest = {},
): Promise<CreatePipelineRunResponseFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/pipelines/${encodeURIComponent(pipelineName)}/runs`
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  })
  if (res.ok) {
    return res.json() as Promise<CreatePipelineRunResponseFromApi>
  }
  const detail = await _extractErrorDetail(res)
  throw new TriggerPipelineRunError(res.status, detail)
}

// ─── Cartridges ──────────────────────────────────────────────────────────────

export async function fetchCartridges(): Promise<CartridgeListItemFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/cartridges`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Cartridges request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error("Cartridges response is not a JSON array")
  }
  return data as CartridgeListItemFromApi[]
}

export async function fetchCartridgeDetail(id: string): Promise<CartridgeDetailFromApi> {
  const url = `${getApiBaseUrl()}/api/v0/cartridges/${encodeURIComponent(id)}`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Cartridge detail request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  return res.json() as Promise<CartridgeDetailFromApi>
}

export async function fetchCartridgePipelines(id: string): Promise<CartridgeFileItemFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/cartridges/${encodeURIComponent(id)}/pipelines`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Cartridge pipelines request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  const data: unknown = await res.json()
  return Array.isArray(data) ? (data as CartridgeFileItemFromApi[]) : []
}

export async function fetchCartridgePolicies(id: string): Promise<CartridgeFileItemFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/cartridges/${encodeURIComponent(id)}/policies`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Cartridge policies request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  const data: unknown = await res.json()
  return Array.isArray(data) ? (data as CartridgeFileItemFromApi[]) : []
}

// ─── Workers (derived) ───────────────────────────────────────────────────────

export async function fetchWorkers(): Promise<WorkerSummaryFromApi[]> {
  const url = `${getApiBaseUrl()}/api/v0/workers`
  const res = await safeFetch(url)
  if (!res.ok) {
    throw new BackplaneHttpError(
      res.status,
      `Workers request failed (${res.status}): ${await _extractErrorDetail(res)}`,
    )
  }
  const data = (await res.json()) as Partial<WorkerListResponseFromApi>
  return Array.isArray(data.items) ? (data.items as WorkerSummaryFromApi[]) : []
}

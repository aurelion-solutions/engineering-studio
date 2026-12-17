/** GET /api/v0/applications */
export type ApplicationFromApi = {
  id: string
  name: string
  code: string
  config: Record<string, unknown>
  required_connector_tags: string[]
  is_active: boolean
  /** The estate object the system was made of; null for none. */
  object_id: string | null
  created_at: string
  updated_at: string
}

/** POST /api/v0/applications body */
export type ApplicationCreatePayload = {
  name: string
  code: string
  config?: Record<string, unknown>
  required_connector_tags?: string[]
  is_active?: boolean
  /** Make the system of an object found; its addresses become the hosts. */
  object_id?: string
}

/** An agent package the backplane keeps (GET /api/v0/connector-packages). */
export type ConnectorPackageFromApi = {
  sha256: string
  name: string
  size: number
  added_at: string
  /** What the file's name says of the machine it is for; null when it says none. */
  format: string | null
  arch: string | null
  version: string | null
}

/** A connector task as GET /api/v0/connector-tasks/{id} answers it. */
export type ConnectorTaskFromApi = {
  id: string
  connector: string
  operation: string
  target_name: string
  status: string
  error: { code: string; message: string } | null
  sent_at: string
  finished_at: string | null
  results?: Array<{
    status: string
    report: unknown
    error: { code: string; message: string } | null
  }>
}

/** One item of GET /api/v0/estate/discovered: found, no system made of it yet. */
export type DiscoveredFromApi = {
  id: string
  kind: string
  name: string
  site: string | null
  /** Where it answers, the likeliest first. */
  addresses: string[]
  first_seen_at: string
  last_seen_at: string
}

/** PATCH /api/v0/applications/{id} body */
export type ApplicationPatchPayload = {
  name?: string
  code?: string
  config?: Record<string, unknown>
  required_connector_tags?: string[]
  is_active?: boolean
}

/** GET /api/v0/connector-instances and /applications/{id}/matching-connector-instances */
export type ConnectorInstanceFromApi = {
  id: string
  instance_id: string
  kind: string
  software: string
  tags: string[]
  operations: string[]
  every_instance: boolean
  /** What a target of the connector holds, as its last heartbeat said. */
  target: TargetFieldFromApi[]
  is_online: boolean
  /** null until the first heartbeat is accepted */
  last_seen_at: string | null
  created_at: string
  updated_at: string
}

export type TargetFieldType = "string" | "integer" | "boolean" | "list"

/** One field of a connector's target, as its heartbeat announces it. */
export type TargetFieldFromApi = {
  name: string
  type: TargetFieldType
  secret?: boolean
  required?: boolean
}

/**
 * GET/PUT /api/v0/applications/:id/target — a system's connection block.
 * Open fields carry their value; secret ones say only whether they are set.
 */
export type ApplicationTargetFromApi = {
  kind: string
  fields: {
    name: string
    type: TargetFieldType
    secret: boolean
    required: boolean
    set: boolean
    value?: string | number | boolean | string[]
  }[]
}

/** PUT /api/v0/applications/:id/target body. Open fields left out are
 *  cleared; a secret left out is kept, null clears it. */
export type ApplicationTargetBlock = Record<string, string | number | boolean | string[] | null>

/** GET /api/v0/log-buffer */
export type LogBufferEvent = {
  id: string
  event_id: string
  timestamp: string
  level: string
  message: string
  component: string
  correlation_id: string
  causation_id: string | null
  payload: Record<string, unknown>
  initiator_type: string
  initiator_id: string
  actor_type: string
  actor_id: string
  target_type: string
  target_id: string
  created_at: string
}

/** GET /api/v0/platform/events */
export type PlatformEventEntry = {
  event_id: string
  event_type: string
  occurred_at: string
  correlation_id: string
  causation_id: string | null
  payload: Record<string, unknown>
  initiator_kind: string | null
  initiator_id: string | null
  actor_kind: string | null
  actor_id: string | null
  target_kind: string | null
  target_id: string | null
  schema_version: string
}

/** GET /api/v0/platform/logs */
export type PlatformLogEntry = {
  id: string
  event_id: string
  timestamp: string
  level: string
  message: string
  component: string
  correlation_id: string
  causation_id: string | null
  payload: Record<string, unknown>
}

// ─── Inventory: Customer ────────────────────────────────────────────────────

/** Allowed tenant roles for a customer. */
export type CustomerTenantRole = "admin" | "member" | "viewer"

/** Allowed plan tiers for a customer. */
export type CustomerPlanTier = "free" | "basic" | "pro" | "enterprise"

/** GET /api/v0/customers / GET /api/v0/customers/{id} */
export type CustomerFromApi = {
  id: string
  external_id: string
  email_verified: boolean
  tenant_id: string | null
  tenant_role: CustomerTenantRole | null
  plan_tier: CustomerPlanTier | null
  mfa_enabled: boolean
  is_locked: boolean
  description: string | null
  created_at: string
  updated_at: string
}

/** POST /api/v0/customers body */
export type CustomerCreatePayload = {
  external_id: string
  email_verified?: boolean
  tenant_id?: string | null
  tenant_role?: CustomerTenantRole | null
  plan_tier?: CustomerPlanTier | null
  mfa_enabled?: boolean
  is_locked?: boolean
  description?: string | null
}

/** PATCH /api/v0/customers/{id} body — exactly four patchable fields */
export type CustomerPatchPayload = {
  email_verified?: boolean
  mfa_enabled?: boolean
  is_locked?: boolean
  plan_tier?: CustomerPlanTier
}

/** GET /api/v0/customers/{id}/attributes */
export type CustomerAttributeFromApi = {
  id: string
  customer_id: string
  key: string
  value: string
  created_at: string
}

/** POST /api/v0/customers/{id}/attributes body */
export type CustomerAttributeCreatePayload = {
  key: string
  value: string
}

// ─── Inventory: Subject ─────────────────────────────────────────────────────

/** Closed set of principal kinds. Mirrors SubjectKind Python enum verbatim. */
export type SubjectKind = "employee" | "nhi" | "customer"

/** NHI sub-kind. Non-null IFF kind === 'nhi'. */
export type SubjectNHIKind = "service_account" | "api_key" | "bot" | "certificate"

/**
 * Wide union of all three kind-specific status vocabularies.
 * Per-kind correctness is a runtime invariant — not enforced at TypeScript level.
 */
export type SubjectStatus =
  | "hired"
  | "active"
  | "on_leave"
  | "terminated"
  | "expired"
  | "locked"
  | "registered"
  | "verified"
  | "suspended"
  | "banned"
  | "deletion_requested"

/** Paginated list response from GET /api/v0/subjects */
export type SubjectListFromApi = {
  items: SubjectFromApi[]
  total: number
  limit: number
  offset: number
}

/** GET /api/v0/subjects / GET /api/v0/subjects/{id} */
export type SubjectFromApi = {
  id: string
  external_id: string
  kind: SubjectKind
  nhi_kind: SubjectNHIKind | null
  principal_employee_id: string | null
  principal_nhi_id: string | null
  principal_customer_id: string | null
  status: SubjectStatus
  created_at: string
  updated_at: string
}

/** POST /api/v0/subjects body */
export type SubjectCreatePayload = {
  external_id: string
  kind: SubjectKind
  nhi_kind?: SubjectNHIKind
  principal_employee_id?: string
  principal_nhi_id?: string
  principal_customer_id?: string
  status: SubjectStatus
}

/** PATCH /api/v0/subjects/{id} body — exactly one patchable field */
export type SubjectPatchPayload = {
  status?: SubjectStatus
}

/** GET /api/v0/subjects/{id}/attributes */
export type SubjectAttributeFromApi = {
  id: string
  subject_id: string
  key: string
  value: string
  created_at: string
}

/** POST /api/v0/subjects/{id}/attributes body */
export type SubjectAttributeCreatePayload = {
  key: string
  value: string
}

// ─── Inventory: Resource ────────────────────────────────────────────────────

export type ResourcePrivilegeLevel = "admin" | "write" | "read" | "none"
export type ResourceEnvironment = "production" | "staging" | "dev"
export type ResourceDataSensitivity = "pii" | "financial" | "public"

export type ResourceFromApi = {
  id: string
  external_id: string
  application_id: string
  kind: string
  parent_id: string | null
  path: string | null
  description: string | null
  privilege_level: ResourcePrivilegeLevel | null
  environment: ResourceEnvironment | null
  data_sensitivity: ResourceDataSensitivity | null
  created_at: string
  updated_at: string
}

export type ResourceCreatePayload = {
  external_id: string
  application_id: string
  kind: string
  parent_id?: string
  path?: string
  description?: string
  privilege_level?: ResourcePrivilegeLevel
  environment?: ResourceEnvironment
  data_sensitivity?: ResourceDataSensitivity
}

export type ResourcePatchPayload = {
  kind?: string
  parent_id?: string | null
  path?: string | null
  description?: string | null
  privilege_level?: ResourcePrivilegeLevel | null
  environment?: ResourceEnvironment | null
  data_sensitivity?: ResourceDataSensitivity | null
}

export type ResourceAttributeFromApi = {
  id: string
  resource_id: string
  key: string
  value: string
  created_at: string
}

export type ResourceAttributeCreatePayload = {
  key: string
  value: string
}

export type InstalledApplication = {
  id: string
  name: string
  tags: string[]
  config: Record<string, unknown>
}

// ─── Inventory: Account ─────────────────────────────────────────────────────

export type AccountStatus = "active" | "suspended" | "disabled" | "deleted" | "unknown"

/** GET /api/v0/accounts / GET /api/v0/accounts/{id} */
export type AccountFromApi = {
  id: string
  application_id: string
  username: string
  display_name: string | null
  email: string | null
  is_active: boolean
  is_privileged: boolean
  mfa_enabled: boolean
  status: AccountStatus
  subject_id: string | null
  meta: Record<string, unknown>
  created_at: string
  updated_at: string
}

/** PATCH /api/v0/accounts/{id} body — exactly two patchable fields */
export type AccountPatchPayload = {
  status?: AccountStatus
  subject_id?: string
}

// ─── Inventory: Action ────────────────────────────────────────────────────
export type ActionKind = "read" | "write" | "execute" | "approve" | "administer"

// --- Inventory: AccessArtifact ---

/** Suggestive source kind vocabulary (not exhaustive). */
export type AccessArtifactSourceKind =
  | "sap_role"
  | "acl_entry"
  | "db_grant"
  | "git_permission"
  | "ad_group"

/** GET /api/v0/access-artifacts / GET /api/v0/access-artifacts/{id} */
export type AccessArtifactFromApi = {
  id: string
  application_id: string
  source_kind: string // open vocabulary, not restricted to AccessArtifactSourceKind
  external_id: string
  payload: Record<string, unknown>
  ingested_at: string
  ingest_batch_id: string | null
}

// --- Inventory: ArtifactBinding ---

/** GET /api/v0/artifact-bindings / GET /api/v0/artifact-bindings/{id} */
export type ArtifactBindingFromApi = {
  id: string
  artifact_id: string
  access_fact_id: string | null
  resource_id: string | null
  account_id: string | null
  created_at: string
}

// --- Inventory: Initiative ---

export type InitiativeType =
  | "birthright"
  | "requested"
  | "delegated"
  | "inherited"
  | "grace"
  | "self_registered"
  | "invited"
  | "trial"
  | "subscription"

export type InitiativeFromApi = {
  id: string
  access_fact_id: string
  type: InitiativeType
  origin: string
  valid_from: string
  valid_until: string | null
  created_at: string
  updated_at: string
}

export type InitiativeCreatePayload = {
  access_fact_id: string
  type: InitiativeType
  origin: string
  valid_from?: string
  valid_until?: string | null
}

export type InitiativePatchPayload = {
  origin?: string
  valid_from?: string
  valid_until?: string | null
}

// --- Inventory: OwnershipAssignment ---

export type OwnershipKind = "primary" | "secondary" | "technical"

export type OwnershipAssignmentFromApi = {
  id: string
  subject_id: string
  resource_id: string | null
  account_id: string | null
  kind: OwnershipKind
  created_at: string
}

export type OwnershipAssignmentCreatePayload = {
  subject_id: string
  resource_id?: string | null
  account_id?: string | null
  kind: OwnershipKind
}

// --- Inventory: AccessUsageFact ---

/** GET /api/v0/access-usage-facts / GET /api/v0/access-usage-facts/{id} */
export type AccessUsageFactFromApi = {
  id: string
  access_fact_id: string
  last_seen: string
  usage_count: number
  window_from: string
  window_to: string | null
  created_at: string
}

/** POST /api/v0/access-usage-facts body */
export type AccessUsageFactCreatePayload = {
  access_fact_id: string
  last_seen: string
  usage_count: number
  window_from: string
  window_to?: string | null
}

// --- Inventory: ThreatFact ---

/** GET /api/v0/threat-facts / PUT /api/v0/threat-facts/{subject_id} */
export type ThreatFactFromApi = {
  id: string
  subject_id: string
  account_id: string | null
  risk_score: number
  active_indicators: string[]
  last_login_at: string | null
  failed_auth_count: number
  observed_at: string
  created_at: string
  updated_at: string
}

/** PUT /api/v0/threat-facts/{subject_id} body */
export type ThreatFactUpsertPayload = {
  risk_score: number
  active_indicators?: string[]
  account_id?: string | null
  last_login_at?: string | null
  failed_auth_count?: number
  observed_at?: string | null
}

// ─── Inventory: Person ──────────────────────────────────────────────────────

/** GET /api/v0/persons / GET /api/v0/persons/{id} */
export type PersonFromApi = {
  id: string
  external_id: string
  full_name: string
  created_at: string
  updated_at: string
}

/** GET /api/v0/persons — paginated envelope */
export type PersonListResponse = {
  items: PersonFromApi[]
  total: number
  limit: number
  offset: number
}

/** GET /api/v0/persons/{id}/attributes */
export type PersonAttributeFromApi = {
  id: string
  person_id: string
  key: string
  value: string
}

// ─── Inventory: Employment ──────────────────────────────────────────────────

/** GET /api/v0/employments / GET /api/v0/employments/{id} */
export type EmploymentFromApi = {
  id: string
  person_id: string
  code: string
  start_date: string
  end_date: string | null
  org_unit_id: string | null
  description: string | null
  created_at: string
  updated_at: string
}

/** GET /api/v0/employments — paginated envelope */
export type EmploymentListResponse = {
  items: EmploymentFromApi[]
  total: number
  limit: number
  offset: number
}

/** GET /api/v0/employments/{id}/attributes */
export type EmploymentAttributeFromApi = {
  id: string
  employment_id: string
  key: string
  value: string
}

// ─── Inventory: Workload ────────────────────────────────────────────────────

/** GET /api/v0/workloads / GET /api/v0/workloads/{id} */
export type WorkloadFromApi = {
  id: string
  external_id: string
  name: string
  description: string | null
  owner_employment_id: string | null
  application_id: string | null
  created_at: string
  updated_at: string
}

/** GET /api/v0/workloads/{id}/attributes */
export type WorkloadAttributeFromApi = {
  id: string
  workload_id: string
  key: string
  value: string
}

// ─── Inventory: OrgUnit ─────────────────────────────────────────────────────

/** GET /api/v0/org-units / GET /api/v0/org-units/{id} */
export type OrgUnitFromApi = {
  id: string
  external_id: string
  name: string
  parent_id: string | null
  description: string | null
  is_internal: boolean
  created_at: string
  updated_at: string
}

// ─── Inventory: EmployeeRecord ───────────────────────────────────────────────

/** GET /api/v0/principals / GET /api/v0/principals/{id} */
export type PrincipalFromApi = {
  id: string
  external_id: string
  kind: "employment" | "workload" | "customer"
  principal_employment_id: string | null
  principal_workload_id: string | null
  principal_customer_id: string | null
  status: string
  is_locked: boolean
  created_at: string
  updated_at: string
}

/** GET /api/v0/principals/{id}/attributes */
export type PrincipalAttributeFromApi = {
  id: string
  principal_id: string
  key: string
  value: string
}

/** GET /api/v0/employee-records / GET /api/v0/employee-records/{id} */
export type EmployeeRecordFromApi = {
  id: string
  external_id: string
  application_id: string
  description: string | null
}

/** GET /api/v0/employee-records/{id}/attributes */
export type EmployeeRecordAttributeFromApi = {
  id: string
  employee_record_id: string
  key: string
  value: string
}

/** GET /api/v0/employee-record-matches and GET /api/v0/employee-records/{id}/match */
export type EmployeeRecordMatchFromApi = {
  id: string
  employee_record_id: string
  person_id: string
  employment_id: string
  matched_via_determinator: boolean
}

// ─── Access Analysis: Capability ────────────────────────────────────────────

/** GET /api/v0/capabilities / GET /api/v0/capabilities/{id} */
export type CapabilityFromApi = {
  readonly id: number
  readonly slug: string
  readonly name: string
  readonly description: string | null
  readonly is_active: boolean
  readonly created_at: string
  readonly created_by: string | null
}

// ─── Access Analysis: CapabilityMapping ─────────────────────────────────────

/** GET /api/v0/capability-mappings / GET /api/v0/capability-mappings/{id} */
export type CapabilityMappingFromApi = {
  readonly id: number
  readonly capability_id: number
  readonly application_id: string | null
  readonly resource_id: string | null
  readonly resource_kind: string | null
  readonly resource_path_glob: string | null
  readonly action_slug: string | null
  readonly scope_key_id: number
  readonly scope_value_source: Record<string, unknown>
  readonly is_active: boolean
  readonly created_at: string
  readonly created_by: string | null
}

// ─── Access Analysis: CapabilityGrant ───────────────────────────────────────

/** GET /api/v0/capability-grants */
export type CapabilityGrantFromApi = {
  readonly id: number
  readonly subject_id: string
  readonly capability_id: number
  readonly scope_key_id: number
  readonly scope_value: string | null
  readonly application_id: string
  readonly source_effective_grant_id: string
  readonly source_capability_mapping_id: number
  readonly observed_at: string
  readonly tombstoned_at: string | null
}

// ─── Access Analysis: SodRule ────────────────────────────────────────────────

/** GET /api/v0/sod-rules / GET /api/v0/sod-rules/{id} */
export type SodRuleFromApi = {
  readonly id: number
  readonly code: string
  readonly name: string
  readonly description: string | null
  readonly severity: string
  readonly scope_mode: string
  readonly scope_key_id: number | null
  readonly is_enabled: boolean
  readonly mitigation_allowed: boolean
  readonly created_at: string
  readonly created_by: string | null
}

// ─── Access Analysis: SodRuleCondition ──────────────────────────────────────

/** GET /api/v0/sod-rules/{rule_id}/conditions */
export type SodRuleConditionFromApi = {
  readonly id: number
  readonly rule_id: number
  readonly name: string
  readonly min_count: number
  readonly capability_ids: number[]
  readonly created_at: string
}

// ─── Access Analysis: Finding ────────────────────────────────────────────────

/** GET /api/v0/findings / GET /api/v0/findings/{id} */
export type FindingFromApi = {
  readonly id: number
  readonly scan_run_id: number
  readonly kind: string
  readonly subject_id: string | null
  readonly account_id: string | null
  readonly rule_id: number | null
  readonly scope_key_id: number | null
  readonly scope_value: string | null
  readonly severity: string
  readonly status: string
  readonly matched_capability_grant_ids: unknown[]
  readonly matched_effective_grant_ids: unknown[]
  readonly matched_access_fact_ids: unknown[]
  readonly evidence_hash: string
  readonly active_mitigation_id: number | null
  readonly proposed_mitigation_id: number | null
  readonly detected_at: string
  readonly evaluated_at: string
  readonly status_changed_at: string | null
  readonly status_reason: string | null
}

// ─── Access Analysis: Mitigation ─────────────────────────────────────────────

/** GET /api/v0/mitigations / GET /api/v0/mitigations/{id} */
export type MitigationFromApi = {
  readonly id: number
  readonly rule_id: number
  readonly control_id: number
  readonly subject_id: string
  readonly scope_key_id: number | null
  readonly scope_value: string | null
  readonly reason: string | null
  readonly status: string
  readonly valid_from: string
  readonly valid_until: string | null
  readonly owner_id: string
  readonly created_at: string
  readonly created_by: string | null
}

// ─── Access Analysis: ScanRun ────────────────────────────────────────────────

/** GET /api/v0/scan-runs / GET /api/v0/scan-runs/{id} */
export type ScanRunFromApi = {
  readonly id: number
  readonly status: string
  readonly triggered_by: string
  readonly started_at: string | null
  readonly completed_at: string | null
  readonly scope_subject_id: string | null
  readonly scope_application_id: string | null
  readonly findings_total: number
  readonly findings_by_severity: Record<string, unknown>
  readonly findings_created_count: number
  readonly findings_reused_count: number
  readonly error_message: string | null
  readonly created_at: string
  readonly created_by: string | null
}

// ─── Access Analysis: Feedback ───────────────────────────────────────────────

/** GET /api/v0/feedbacks / GET /api/v0/feedbacks/{id} */
export type FeedbackFromApi = {
  readonly id: number
  readonly rule_id: number | null
  readonly capability_mapping_id: number | null
  readonly finding_id: number | null
  readonly subject_id: string | null
  readonly kind: string
  readonly message: string
  readonly payload: Record<string, unknown> | null
  readonly created_at: string
  readonly created_by: string | null
}

// ─── LLM Platform ────────────────────────────────────────────────────────────

/** Supported LLM backend providers. */
export type LLMProvider = "llama_cpp" | "openai" | "ollama"

/** GET /api/v0/llm/models / GET /api/v0/llm/models/{id} */
export type LLMModelFromApi = {
  id: string
  name: string
  description: string | null
  provider: LLMProvider
  local_path: string | null
  endpoint_url: string | null
  model_ref: string | null
  context_window: number | null
  max_total_tokens: number | null
  default_params: Record<string, unknown>
  secret_id: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

/** GET /api/v0/llm/execution-profiles */
export type LLMExecutionProfileFromApi = {
  id: string
  name: string
  model_id: string
  param_overrides: Record<string, unknown>
  created_at: string
  updated_at: string
}

// ─── LLM Inference ───────────────────────────────────────────────────────────

/** Single chat message in an inference request. */
export type LLMInferenceMessage = {
  role: "system" | "user" | "assistant"
  content: string
}

/** POST /api/v0/inference body */
export type LLMInferenceRequest = {
  execution_profile_id: string
  messages: LLMInferenceMessage[]
}

/** POST /api/v0/inference response */
export type LLMInferenceResponse = {
  output: string
  model: string
  tokens_used: number
  latency_ms: number
}

/** Single SSE chunk from POST /api/v0/inference/stream */
export type LLMInferenceStreamChunk =
  | { token: string; done: false }
  | {
      output: string
      model: string
      tokens_used: number
      latency_ms: number
      ttft_ms?: number
      done: true
    }
  | { error: string; done: true }

// ─── Lake status ─────────────────────────────────────────────────────────────

// ─── Lake batches ────────────────────────────────────────────────────────────

/** Single batch entry from GET /api/v0/datalake/batches */
export type LakeBatchFromApi = {
  readonly id: string
  readonly dataset_type: string
  readonly storage_provider: string | null
  readonly storage_key: string | null
  readonly row_count: number
  readonly created_at: string
  readonly application_id: string | null
  readonly task_id: string | null
  readonly content_type: string | null
  readonly metadata_json: Record<string, unknown> | null
  readonly iceberg_namespace: string | null
  readonly iceberg_table: string | null
  /**
   * Iceberg snapshot id — serialized as string by the kernel to avoid JS
   * int64 precision loss. Null for legacy file-based batches.
   */
  readonly snapshot_id: string | null
}

/** Response shape from GET /api/v0/datalake/batches */
export type LakeBatchListResponseFromApi = {
  readonly items: readonly LakeBatchFromApi[]
  readonly next_cursor: string | null
}

/** Per-table entry from GET /api/v0/lake/status */
export type LakeTableStatusFromApi = {
  readonly namespace: string
  readonly name: string
  /**
   * Current Iceberg snapshot id.
   * int64 on the server side — rendered via String() to avoid JS precision loss.
   * TODO(18b): int64 precision loss
   */
  readonly current_snapshot_id: number | null
  readonly snapshot_count: number
  /** Unix epoch milliseconds of the last snapshot commit, or null. */
  readonly last_updated_ms: number | null
}

/** Response shape from GET /api/v0/lake/status */
export type LakeStatusFromApi = {
  readonly catalog_url: string
  readonly warehouse_uri: string
  readonly storage_provider: string
  readonly tables: readonly LakeTableStatusFromApi[]
}

// --- Inventory: AccessFact ---

export type AccessFactEffect = "allow" | "deny"

/** GET /api/v0/access-facts / GET /api/v0/access-facts/{id} */
export type AccessFactFromApi = {
  id: string
  subject_id: string
  account_id: string | null
  resource_id: string
  action_slug: string
  action: ActionKind
  effect: AccessFactEffect
  is_active: boolean
  valid_from: string
  valid_until: string | null
  created_at: string
  subject_display: string | null
  account_display: string | null
  resource_display: string | null
  application_code: string | null
  application_name: string | null
}

// ─── Inventory Reconcile: DeltaItem ─────────────────────────────────────────

/** Single item from GET /api/v0/inventory-reconciles/delta-items */
export type DeltaItemFromApi = {
  id: string
  run_id: string
  entity_type: string
  operation: string
  status: string
  subject_id: string | null
  account_id: string | null
  resource_id: string | null
  application_id: string | null
  created_at: string
  subject_display: string | null
  account_display: string | null
  resource_display: string | null
  application_code: string | null
  application_name: string | null
  change_summary: string | null
  reconciliation_run_id: string | null
}

/** Response shape from GET /api/v0/inventory-reconciles/delta-items */
export type DeltaItemsResponseFromApi = {
  items: DeltaItemFromApi[]
  next_cursor: string | null
}

/** Response shape from GET /api/v0/inventory-reconciles/delta-items/count */
export type DeltaItemCountFromApi = {
  count: number
}

// ─── Access Plan: PlanItem ───────────────────────────────────────────────────

/** Single item from GET /api/v0/plans/items */
export type PlanItemFromApi = {
  id: string
  plan_id: string
  kind: string
  subject_ref: string | null
  subject_type: string | null
  application: string | null
  target_descriptor: Record<string, unknown> | null
  execution_status: string
  created_at: string
  subject_display: string | null
  target_display: string | null
  application_code: string | null
  application_name: string | null
  change_summary: string | null
}

/** Response shape from GET /api/v0/plans/items */
export type PlanItemsResponseFromApi = {
  items: PlanItemFromApi[]
  total: number
}

/** Response shape from GET /api/v0/plans/items/count */
export type PlanItemCountFromApi = {
  count: number
}

/** Combined diff count for Access State badge */
export type AccessStateDiffCount = {
  incoming: number
  outgoing: number
  total: number
}

// ─── Workflows ────────────────────────────────────────────────────────────────

export type WorkflowRunStatus = "running" | "waiting" | "completed" | "failed" | "cancelled"

/** A step is skipped when no way into it was taken. */
export type WorkflowStepStatus = WorkflowRunStatus | "skipped"

/** A run in a list: GET /api/v0/workflow-runs. */
export type WorkflowRunFromApi = {
  id: string
  workflow: string
  version: number
  args: Record<string, unknown> | null
  status: WorkflowRunStatus
  /** What started it: manual, schedule or event. */
  trigger: string
  started_by: string
  error: string
  created_at: string
  finished_at: string | null
}

/** A page of runs, newest first; `next` is the `before` of the next page, empty on the last. */
export type WorkflowRunsPageFromApi = {
  items: WorkflowRunFromApi[]
  total: number
  next: string
}

/** Leads from a step to one below it. */
export type WorkflowWayFromApi = {
  to: string
  on: "always" | "if" | "else"
  if?: unknown
}

/** A step as the workflow's file says it: calls `engine.action`, or waits for `event`. */
export type WorkflowDefinitionStepFromApi = {
  name: string
  type: "call" | "wait_for_event"
  engine?: string
  action?: string
  args?: Record<string, unknown>
  worker?: string
  event?: string
  match?: Record<string, unknown>
  on_error: string
  next: WorkflowWayFromApi[]
  timeout_seconds: number
}

export type WorkflowTriggerFromApi = {
  type: string
  cron?: string
  every?: string
  routing_key?: string
  match?: Record<string, unknown>
  args?: Record<string, unknown>
  args_from_payload?: Record<string, string>
}

export type WorkflowDefinitionFromApi = {
  name: string
  version: number
  args: Record<string, unknown> | null
  arg_names: string[] | null
  triggers: WorkflowTriggerFromApi[]
  steps: WorkflowDefinitionStepFromApi[]
}

/** A step of a run, as it went. */
export type WorkflowStepFromApi = {
  id: string
  run: string
  name: string
  place: number
  status: WorkflowStepStatus
  /** `engine.action`; empty for a wait. */
  action: string
  owner: string
  /** Filled in, but for the secrets; of a wait, what the event's payload must hold. */
  args: Record<string, unknown> | null
  event: string
  result: Record<string, unknown> | null
  error: string
  label: string
  attempt: number
  taken_by: string
  taken_at: string | null
  deadline: string | null
  started_at: string
  finished_at: string | null
}

/** GET /api/v0/workflow-runs/{id}: with the workflow as it was when the run started. */
export type WorkflowRunDetailFromApi = WorkflowRunFromApi & {
  cartridge: string
  definition: WorkflowDefinitionFromApi
  steps: WorkflowStepFromApi[]
}

/** A workflow in a list: GET /api/v0/workflows. */
export type WorkflowFromApi = {
  name: string
  version: number
  cartridge: string
  /** `<cartridge>/workflows/<file>.yaml`. */
  file: string
  products: string[] | null
  triggers: WorkflowTriggerFromApi[]
  /** How many. */
  steps: number
  /** What keeps it from running; empty when nothing does. */
  problem: string
  last_run: WorkflowRunFromApi | null
}

/** GET /api/v0/workflows/{name}. */
export type WorkflowDetailFromApi = WorkflowFromApi & {
  /** null when the file does not read: `problem` says why. */
  definition: WorkflowDefinitionFromApi | null
  /** The file itself. */
  body: string
}

/** GET /api/v0/workflow-workers: who carries steps out — the backplane's own, or a product's. */
export type WorkflowWorkerFromApi = {
  owner: string
  name: string
  labels: string[] | null
  started_at: string
  seen_at: string
  online: boolean
}

// ─── Cartridges (read-only) ──────────────────────────────────────────────────

/** Mirror of CartridgeListItem — GET /api/v0/cartridges. */
export type CartridgeListItemFromApi = {
  id: string
  workflow_count: number
  policy_count: number
}

/** Mirror of CartridgeDetail — GET /api/v0/cartridges/{id}. */
export type CartridgeDetailFromApi = {
  id: string
  root: string
  workflow_count: number
  policy_count: number
}

/** One entry of GET /api/v0/cartridges/{id}/policies. */
export type CartridgeFileItemFromApi = {
  file: string
  path: string
}

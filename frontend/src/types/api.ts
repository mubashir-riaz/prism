export type UserRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface HealthResponse {
  status: string;
}

export interface ReadinessResponse {
  status: string;
  db: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  full_name?: string | null;
  organization_slug: string;
  role?: UserRole;
}

export interface LoginRequest {
  email: string;
  password: string;
  organization_slug?: string | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface UserRead {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  organization_id: string;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface APIKeyCreate {
  name: string;
  project_id: string;
  environment_id: string;
}

export interface APIKeyRead {
  id: string;
  project_id: string;
  environment_id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface APIKeyCreateResponse extends APIKeyRead {
  plaintext_key: string;
}

export interface EnvironmentRead {
  id: string;
  project_id: string;
  name: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectCreateIn {
  name: string;
  slug?: string | null;
  description?: string | null;
}

export interface ProjectRead {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  environments: EnvironmentRead[];
}

export interface ModelPricingOut {
  provider: string;
  model: string;
  input_price_per_1k: string;
  output_price_per_1k: string;
}

export interface TraceIn {
  request_id?: string | null;
  feature: string;
  model: string;
  prompt: string;
  completion: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number | null;
  latency_ms?: number | null;
  cost_usd?: string | number | null;
  prompt_version?: string | null;
  metadata_json?: Record<string, unknown>;
}

export interface TraceCreated {
  id: string;
  created_at: string;
}

export interface TraceOut {
  id: string;
  organization_id: string;
  project_id: string;
  environment_id: string;
  api_key_id: string | null;
  request_id: string | null;
  feature: string;
  model: string;
  prompt: string;
  completion: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  latency_ms: number | null;
  cost_usd: string | null;
  prompt_version: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface TraceListOut {
  items: TraceOut[];
  next_cursor: string | null;
}

export interface DatasetRow {
  input: string;
  expected: string;
  metadata?: Record<string, unknown> | null;
}

export interface DatasetIn {
  name: string;
  project_id: string;
}

export interface DatasetOut {
  id: string;
  org_id: string;
  project_id: string;
  name: string;
  created_at: string;
}

export interface DatasetVersionOut {
  id: string;
  dataset_id: string;
  version_number: number;
  content_hash: string;
  row_count: number;
  created_at: string;
  duplicate: boolean;
}

export interface DatasetVersionDetail extends DatasetVersionOut {
  rows_preview: DatasetRow[];
}

export interface EvaluatorSpec {
  name: string;
  weight: number;
  params?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface EvalConfigIn {
  name: string;
  project_id: string;
  evaluators: EvaluatorSpec[];
}

export interface EvalConfigOut {
  id: string;
  org_id: string;
  project_id: string;
  name: string;
  evaluators: EvaluatorSpec[];
  created_at: string;
}

export interface EvalRunIn {
  dataset_version_id: string;
  eval_config_id: string;
  feature: string;
  model: string;
  prompt_version?: string | null;
  max_rows?: number | null;
}

export interface EvalScoreEntry {
  name: string;
  value: number;
  rationale: string | null;
}

export interface EvalResultOut {
  row_index: number;
  input: string;
  expected: string;
  actual: string | null;
  scores: EvalScoreEntry[];
  row_score: number | null;
  cost_usd: string | null;
  latency_ms: number | null;
  error: string | null;
}

export interface EvalRunOut {
  id: string;
  status: string;
  feature: string;
  model: string;
  prompt_version: string | null;
  dataset_version_id: string;
  eval_config_id: string;
  row_count: number;
  error_count: number;
  aggregate_score: number | null;
  total_cost_usd: string | null;
  total_latency_ms: number | null;
  created_at: string;
  completed_at: string | null;
}

export interface EvalRunDetail extends EvalRunOut {
  results_preview: EvalResultOut[];
  results_truncated: boolean;
}

export interface RunSummary {
  run_id: string;
  feature: string;
  model: string;
  prompt_version: string | null;
  dataset_version_id: string;
  eval_config_id: string;
  status: string;
  row_count: number;
  error_count: number;
  aggregate_score: number | null;
  total_cost_usd: string | null;
  total_latency_ms: number | null;
}

export interface ScoreDelta {
  run_a: number | null;
  run_b: number | null;
  delta: number | null;
  delta_pct: number | null;
}

export interface EvaluatorDelta extends ScoreDelta {
  name: string;
}

export interface CostDelta {
  run_a: string | null;
  run_b: string | null;
  delta: string | null;
  delta_pct: number | null;
}

export interface LatencyDelta {
  run_a: number | null;
  run_b: number | null;
  delta: number | null;
  delta_pct: number | null;
}

export interface CompareOut {
  run_a: RunSummary;
  run_b: RunSummary;
  aggregate: ScoreDelta;
  per_evaluator: EvaluatorDelta[];
  cost: CostDelta;
  latency: LatencyDelta;
  error_count_delta: number;
  regression: boolean;
  regression_reasons: string[];
  warnings: string[];
}

export interface AdminPingResponse {
  pong: boolean;
  role: string;
}

import type {
  APIKeyCreate,
  APIKeyCreateResponse,
  APIKeyRead,
  AdminPingResponse,
  CompareOut,
  DatasetIn,
  DatasetOut,
  DatasetVersionDetail,
  DatasetVersionOut,
  EvalConfigIn,
  EvalConfigOut,
  EvalRunDetail,
  EvalRunIn,
  EvalRunOut,
  HealthResponse,
  LoginRequest,
  ModelPricingOut,
  ProjectCreateIn,
  ProjectRead,
  ReadinessResponse,
  RegisterRequest,
  TokenResponse,
  TraceCreated,
  TraceIn,
  TraceListOut,
  TraceOut,
  UserRead,
} from '../types/api';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';

export const STORAGE_KEYS = {
  JWT: 'prism_jwt_token',
  API_KEY: 'prism_api_key',
  PROJECT_ID: 'prism_project_id',
  ENV_ID: 'prism_environment_id',
} as const;

export class ApiError extends Error {
  status: number;
  type?: string;
  details?: unknown;

  constructor(message: string, status: number, type?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.type = type;
    this.details = details;
  }
}

type AuthMode = 'none' | 'jwt' | 'apiKey';

interface RequestOptions extends Omit<RequestInit, 'body'> {
  auth?: AuthMode;
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const url = `${BASE_URL}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

function extractErrorMessage(data: unknown, fallbackStatus: number): {
  message: string;
  type?: string;
  details?: unknown;
} {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (obj.error && typeof obj.error === 'object') {
      const err = obj.error as Record<string, unknown>;
      return {
        message: typeof err.message === 'string' ? err.message : `Request failed (${fallbackStatus})`,
        type: typeof err.type === 'string' ? err.type : undefined,
        details: err.details,
      };
    }
    if (typeof obj.detail === 'string') {
      return { message: obj.detail };
    }
    if (Array.isArray(obj.detail)) {
      const messages = obj.detail
        .map((item) => {
          if (item && typeof item === 'object') {
            const rec = item as Record<string, unknown>;
            const loc = Array.isArray(rec.loc) ? rec.loc.slice(1).join('.') : '';
            const msg = typeof rec.msg === 'string' ? rec.msg : JSON.stringify(rec);
            return loc ? `${loc}: ${msg}` : msg;
          }
          return String(item);
        })
        .join('; ');
      return { message: messages || `Validation error (${fallbackStatus})`, details: obj.detail };
    }
  }
  return { message: `Request failed with status ${fallbackStatus}` };
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = 'none', body, query, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (auth === 'jwt') {
    const token = localStorage.getItem(STORAGE_KEYS.JWT);
    if (!token) {
      throw new ApiError('Please sign in first to access this resource.', 401, 'AuthRequired');
    }
    headers.set('Authorization', `Bearer ${token}`);
  } else if (auth === 'apiKey') {
    const apiKey = localStorage.getItem(STORAGE_KEYS.API_KEY);
    if (!apiKey) {
      throw new ApiError('Please configure an active X-API-Key first.', 401, 'ApiKeyRequired');
    }
    headers.set('X-API-Key', apiKey);
  }

  let finalBody: BodyInit | undefined;
  if (body instanceof FormData) {
    finalBody = body;
  } else if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    finalBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      ...rest,
      headers,
      body: finalBody,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the Prism backend. Make sure the FastAPI server is running on port 8000.',
      0,
      'NetworkError',
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();

  if (!response.ok) {
    const parsed = extractErrorMessage(data, response.status);
    throw new ApiError(parsed.message, response.status, parsed.type, parsed.details);
  }

  return data as T;
}

export const api = {
  // Health
  getHealth: () => request<HealthResponse>('/health'),
  getReadiness: () => request<ReadinessResponse>('/health/ready'),

  // Auth
  register: (payload: RegisterRequest) =>
    request<UserRead>('/v1/auth/register', { method: 'POST', body: payload }),
  login: (payload: LoginRequest) =>
    request<TokenResponse>('/v1/auth/login', { method: 'POST', body: payload }),
  getMe: () => request<UserRead>('/v1/auth/me', { auth: 'jwt' }),

  // Admin smoke test
  adminPing: () => request<AdminPingResponse>('/v1/admin/ping', { auth: 'jwt' }),

  // Pricing (public)
  listPricing: () => request<ModelPricingOut[]>('/v1/pricing'),

  // Projects (JWT)
  listProjects: () => request<ProjectRead[]>('/v1/projects', { auth: 'jwt' }),
  createProject: (payload: ProjectCreateIn) =>
    request<ProjectRead>('/v1/projects', { method: 'POST', auth: 'jwt', body: payload }),

  // API Keys (JWT, OWNER/ADMIN)
  listKeys: (params: { project_id: string; is_active?: boolean | null; offset?: number; limit?: number }) =>
    request<APIKeyRead[]>('/v1/keys', { auth: 'jwt', query: params }),
  createKey: (payload: APIKeyCreate) =>
    request<APIKeyCreateResponse>('/v1/keys', { method: 'POST', auth: 'jwt', body: payload }),
  revokeKey: (id: string) =>
    request<APIKeyRead>(`/v1/keys/${id}`, { method: 'DELETE', auth: 'jwt' }),

  // Traces
  listTraces: (params?: {
    model?: string;
    feature?: string;
    since?: string;
    until?: string;
    cursor?: string;
    limit?: number;
  }) => request<TraceListOut>('/v1/traces', { auth: 'apiKey', query: params }),
  ingestTrace: (payload: TraceIn) =>
    request<TraceCreated>('/v1/traces', { method: 'POST', auth: 'apiKey', body: payload }),
  getTrace: (traceId: string) =>
    request<TraceOut>(`/v1/traces/${traceId}`, { auth: 'jwt' }),

  // Datasets (X-API-Key)
  listDatasets: (projectId?: string) =>
    request<DatasetOut[]>('/v1/datasets', { auth: 'apiKey', query: { project_id: projectId } }),
  createDataset: (payload: DatasetIn) =>
    request<DatasetOut>('/v1/datasets', { method: 'POST', auth: 'apiKey', body: payload }),
  listDatasetVersions: (datasetId: string) =>
    request<DatasetVersionOut[]>(`/v1/datasets/${datasetId}/versions`, { auth: 'apiKey' }),
  uploadDatasetVersion: (datasetId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<DatasetVersionOut>(`/v1/datasets/${datasetId}/versions`, {
      method: 'POST',
      auth: 'apiKey',
      body: formData,
    });
  },
  getDatasetVersionDetail: (datasetId: string, versionNumber: number) =>
    request<DatasetVersionDetail>(`/v1/datasets/${datasetId}/versions/${versionNumber}`, {
      auth: 'apiKey',
    }),

  // Eval Configs (X-API-Key)
  listEvalConfigs: (projectId?: string) =>
    request<EvalConfigOut[]>('/v1/eval-configs', { auth: 'apiKey', query: { project_id: projectId } }),
  getEvalConfig: (configId: string) =>
    request<EvalConfigOut>(`/v1/eval-configs/${configId}`, { auth: 'apiKey' }),
  createEvalConfig: (payload: EvalConfigIn) =>
    request<EvalConfigOut>('/v1/eval-configs', { method: 'POST', auth: 'apiKey', body: payload }),

  // Eval Runs (X-API-Key)
  listEvalRuns: (params?: { project_id?: string; limit?: number }) =>
    request<EvalRunOut[]>('/v1/evals/runs', { auth: 'apiKey', query: params }),
  getEvalRun: (runId: string) =>
    request<EvalRunDetail>(`/v1/evals/runs/${runId}`, { auth: 'apiKey' }),
  createEvalRun: (payload: EvalRunIn) =>
    request<EvalRunOut>('/v1/evals/runs', { method: 'POST', auth: 'apiKey', body: payload }),

  // Eval Compare (X-API-Key)
  compareEvalRuns: (runA: string, runB: string) =>
    request<CompareOut>('/v1/evals/compare', {
      auth: 'apiKey',
      query: { run_a: runA, run_b: runB },
    }),
};

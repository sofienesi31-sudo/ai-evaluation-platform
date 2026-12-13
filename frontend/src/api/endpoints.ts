import { api, download, type Query } from "./client";
import type {
  Adjudication,
  AgreementReport,
  AnalyticsFilters,
  AnalyticsReport,
  Assignment,
  Criterion,
  CriterionInput,
  Dataset,
  DirectoryUser,
  DisagreementDetail,
  DisagreementPage,
  EvaluationDetail,
  EvaluationRead,
  EvaluationSubmit,
  ExportFormat,
  ImportSummary,
  Page,
  Preference,
  Project,
  ProjectSettings,
  QueueItem,
  TaskCreate,
  TaskRead,
  TaskSummary,
  TokenResponse,
  User,
  UserRole,
  WorkspaceView,
} from "./types";

export const authApi = {
  login: (email: string, password: string) =>
    api<TokenResponse>("/auth/login", { method: "POST", body: { email, password } }),
  register: (body: { email: string; full_name: string; password: string }) =>
    api<User>("/auth/register", { method: "POST", body }),
  me: () => api<User>("/auth/me"),
};

export const usersApi = {
  list: (query: Query) => api<Page<User>>("/users", { query }),
  directory: () => api<DirectoryUser[]>("/users/directory"),
  update: (id: string, body: Partial<{ role: UserRole; is_active: boolean; full_name: string }>) =>
    api<User>(`/users/${id}`, { method: "PATCH", body }),
};

export const projectsApi = {
  list: () => api<Project[]>("/projects"),
  get: (id: string) => api<Project>(`/projects/${id}`),
  create: (body: Partial<ProjectSettings> & { name: string }) =>
    api<Project>("/projects", { method: "POST", body }),
  update: (id: string, body: Partial<ProjectSettings> & { name?: string }) =>
    api<Project>(`/projects/${id}`, { method: "PATCH", body }),
  criteria: (id: string) => api<Criterion[]>(`/projects/${id}/criteria`),
  replaceCriteria: (id: string, criteria: CriterionInput[]) =>
    api<Criterion[]>(`/projects/${id}/criteria`, { method: "PUT", body: { criteria } }),
};

export const tasksApi = {
  list: (query: Query) => api<Page<TaskSummary>>("/tasks", { query }),
  get: (id: string) => api<TaskRead>(`/tasks/${id}`),
  create: (body: TaskCreate) => api<TaskRead>("/tasks", { method: "POST", body }),
  remove: (id: string) => api<void>(`/tasks/${id}`, { method: "DELETE" }),
  assignments: (id: string) => api<Assignment[]>(`/tasks/${id}/assignments`),
  assign: (id: string, evaluatorIds: string[]) =>
    api<{ created: Assignment[]; skipped_evaluator_ids: string[] }>(`/tasks/${id}/assignments`, {
      method: "POST",
      body: { evaluator_ids: evaluatorIds },
    }),
};

export const queueApi = {
  mine: (status?: string) => api<QueueItem[]>("/assignments/me", { query: { status } }),
  claimNext: (projectId: string) =>
    api<Assignment>("/assignments/next", { method: "POST", query: { project_id: projectId } }),
};

export const workspaceApi = {
  get: (assignmentId: string) => api<WorkspaceView>(`/workspace/${assignmentId}`),
};

export const evaluationsApi = {
  submit: (body: EvaluationSubmit) =>
    api<EvaluationDetail>("/evaluations", { method: "POST", body }),
  list: (query: Query) => api<Page<EvaluationRead>>("/evaluations", { query }),
  get: (id: string) => api<EvaluationDetail>(`/evaluations/${id}`),
  review: (id: string, note: string) =>
    api<EvaluationDetail>(`/evaluations/${id}/review`, { method: "POST", body: { note } }),
};

export const disagreementsApi = {
  list: (query: Query) => api<DisagreementPage>("/disagreements", { query }),
  get: (taskId: string) => api<DisagreementDetail>(`/disagreements/${taskId}`),
  adjudicate: (taskId: string, body: { final_preference: Preference; rationale: string }) =>
    api<Adjudication>(`/tasks/${taskId}/adjudication`, { method: "PUT", body }),
};

export const datasetsApi = {
  list: (projectId?: string) => api<Dataset[]>("/datasets", { query: { project_id: projectId } }),
  import: (form: FormData) =>
    api<ImportSummary>("/datasets/import", { method: "POST", body: form }),
  remove: (id: string) => api<void>(`/datasets/${id}`, { method: "DELETE" }),
  download: (dataset: Dataset, format: "json" | "jsonl") =>
    download(`/exports/datasets/${dataset.id}`, { format }, `dataset.${format}`),
};

export const analyticsApi = {
  report: (filters: AnalyticsFilters) =>
    api<AnalyticsReport>("/analytics", { query: { ...filters } }),
  agreement: (filters: AnalyticsFilters) =>
    api<AgreementReport>("/analytics/agreement", { query: { ...filters } }),
  exportEvaluations: (filters: AnalyticsFilters, format: ExportFormat) =>
    download("/exports/evaluations", { ...filters, format }, `evaluations.${format}`),
};

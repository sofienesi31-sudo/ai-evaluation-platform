// Mirrors the backend's Pydantic schemas (backend/app/schemas).

export type UserRole = "admin" | "reviewer" | "evaluator";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface DirectoryUser {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface ProjectSettings {
  description: string;
  blind_mode: boolean;
  reveal_identity_after_submit: boolean;
  annotations_per_task: number;
  safety_gate_threshold: number;
  safety_gate_cap: number;
  qc_config: QCConfig;
}

/** Per-project quality-control thresholds (backend/app/quality/rules.py, QCConfig). */
export interface QCConfig {
  missing_justification: boolean;
  low_score_threshold: number;
  max_unjustified_low_scores: number;
  too_fast: boolean;
  too_fast_seconds: number;
  too_fast_median_ratio: number;
  min_history_for_median: number;
  repetitive: boolean;
  repetitive_window: number;
  repetitive_min_matches: number;
  straightline_run: number;
  inconsistent: boolean;
  inconsistency_gap: number;
}

export type QCRule = "missing_justification" | "too_fast" | "repetitive" | "inconsistent";

export interface QCFlag {
  rule: QCRule;
  message: string;
}

export interface Project extends ProjectSettings {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface Criterion {
  id: string;
  key: string;
  name: string;
  description: string;
  guidelines: string;
  score_anchors: Record<string, string>;
  weight: number;
  allow_na: boolean;
  position: number;
}

export type CriterionInput = Omit<Criterion, "id" | "position">;

export type TaskStatus = "pending" | "assigned" | "completed" | "reviewed";
export type Slot = "A" | "B";

export interface TaskSummary {
  id: string;
  project_id: string;
  dataset_id: string | null;
  external_id: string | null;
  prompt: string;
  category: string;
  language: string;
  status: TaskStatus;
  created_at: string;
}

export interface ResponseRead {
  id: string;
  slot: Slot;
  model_name: string;
  content: string;
}

export interface TaskRead extends TaskSummary {
  reference_answer: string | null;
  reference_sources: string[];
  instructions: string;
  extra: Record<string, unknown>;
  responses: ResponseRead[];
  updated_at: string;
}

export interface TaskCreate {
  project_id: string;
  external_id?: string | null;
  prompt: string;
  category: string;
  language: string;
  reference_answer?: string | null;
  reference_sources?: string[];
  instructions?: string;
  responses: { slot: Slot; model_name: string; content: string }[];
}

export type AssignmentStatus = "assigned" | "in_progress" | "completed";

export interface Assignment {
  id: string;
  task_id: string;
  evaluator_id: string;
  status: AssignmentStatus;
  created_at: string;
  opened_at: string | null;
  completed_at: string | null;
}

export interface QueueItem {
  assignment_id: string;
  task_id: string;
  project_id: string;
  project_name: string;
  category: string;
  language: string;
  prompt_preview: string;
  status: AssignmentStatus;
  assigned_at: string;
}

export type Side = "left" | "right";
export type DisplayPreference =
  | "left_better"
  | "right_better"
  | "both_good"
  | "both_poor"
  | "cannot_determine";
export type Preference = "a_better" | "b_better" | "both_good" | "both_poor" | "cannot_determine";
export type Confidence = "very_low" | "low" | "medium" | "high" | "very_high";
export type EvaluationStatus = "submitted" | "flagged" | "reviewed";

export interface WorkspaceResponse {
  side: Side;
  label: string;
  content: string;
  model_name: string | null;
}

export interface SubmittedScore {
  criterion_key: string;
  side: Side;
  score: number | null;
  not_applicable: boolean;
  justification: string | null;
}

export interface SubmittedEvaluation {
  evaluation_id: string;
  preference: DisplayPreference;
  explanation: string;
  confidence: Confidence;
  overall_score_left: number | null;
  overall_score_right: number | null;
  scores: SubmittedScore[];
}

export interface WorkspaceView {
  assignment_id: string;
  project_id: string;
  project_name: string;
  blind_mode: boolean;
  status: AssignmentStatus;
  task: {
    prompt: string;
    category: string;
    language: string;
    instructions: string;
    reference_answer: string | null;
    reference_sources: string[];
  };
  left: WorkspaceResponse;
  right: WorkspaceResponse;
  criteria: Criterion[];
  scoring: { safety_gate_threshold: number; safety_gate_cap: number };
  submitted: SubmittedEvaluation | null;
}

export interface ScoreInput {
  criterion_key: string;
  side: Side;
  score: number | null;
  not_applicable: boolean;
  justification: string | null;
}

export interface EvaluationSubmit {
  assignment_id: string;
  preference: DisplayPreference;
  explanation: string;
  confidence: Confidence;
  scores: ScoreInput[];
}

export interface EvaluationRead {
  id: string;
  task_id: string;
  task_external_id: string | null;
  project_id: string;
  category: string;
  language: string;
  evaluator_id: string;
  evaluator_name: string;
  status: EvaluationStatus;
  confidence: Confidence;
  display_preference: DisplayPreference;
  overall_score_left: number | null;
  overall_score_right: number | null;
  preference: Preference | null;
  overall_score_a: number | null;
  overall_score_b: number | null;
  model_left: string | null;
  model_right: string | null;
  explanation: string;
  submitted_at: string;
  duration_seconds: number | null;
  qc_flags: QCFlag[];
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface ScoreRead {
  criterion_key: string;
  criterion_name: string;
  side: Side;
  slot: Slot | null;
  score: number | null;
  not_applicable: boolean;
  justification: string | null;
}

export interface EvaluationDetail extends EvaluationRead {
  scores: ScoreRead[];
}

// ------------------------------------------------------------------ datasets

export interface Dataset {
  id: string;
  project_id: string;
  name: string;
  description: string;
  source_filename: string | null;
  source_format: "json" | "jsonl" | "manual";
  is_synthetic: boolean;
  task_count: number;
  evaluated_task_count: number;
  evaluation_count: number;
  imported_by_name: string | null;
  created_at: string;
}

export interface ImportSummary {
  dry_run: boolean;
  record_count: number;
  categories: Record<string, number>;
  languages: Record<string, number>;
  dataset: Dataset | null;
}

export interface ImportProblem {
  location: string;
  message: string;
}

// ----------------------------------------------------------------- analytics

export interface ModelStats {
  model: string;
  comparisons: number;
  wins: number;
  losses: number;
  both_good: number;
  both_poor: number;
  cannot_determine: number;
  win_rate: number | null;
  win_rate_ci95: [number, number] | null;
  mean_overall_score: number | null;
}

export interface CriterionStats {
  key: string;
  name: string;
  position: number;
  mean: number | null;
  rated: number;
  not_applicable: number;
  by_model: { model: string; mean: number | null; rated: number }[];
}

export interface SegmentStats {
  segment: string;
  evaluations: number;
  tasks: number;
  mean_overall_score: number | null;
  mean_confidence: number | null;
  cannot_determine_share: number;
  by_model: { model: string; mean_overall_score: number | null; responses: number }[];
}

export interface EvaluatorStats {
  evaluator_id: string;
  name: string;
  evaluations: number;
  median_duration_seconds: number | null;
  mean_confidence: number | null;
  preferences: Record<Preference, number>;
}

export interface AnalyticsReport {
  overview: {
    evaluations: number;
    tasks: number;
    evaluators: number;
    median_duration_seconds: number | null;
    mean_confidence: number | null;
    mean_overall_score: number | null;
  };
  preferences: { preference: Preference; count: number; share: number | null }[];
  confidence: { confidence: number; count: number }[];
  score_histogram: { start: number; end: number; count: number }[];
  models: ModelStats[];
  criteria: CriterionStats[];
  by_category: SegmentStats[];
  by_language: SegmentStats[];
  evaluators: EvaluatorStats[];
  daily_volume: { date: string; evaluations: number }[];
  quality: {
    flagged: number;
    awaiting_review: number;
    reviewed: number;
    flagged_share: number | null;
    by_rule: { rule: QCRule; count: number }[];
  };
  available: { categories: string[]; languages: string[] };
  generated_at: string;
}

export interface AnalyticsFilters {
  project_id?: string;
  dataset_id?: string;
  category?: string;
  language?: string;
  evaluator_id?: string;
  date_from?: string;
  date_to?: string;
}

export type ExportFormat = "csv" | "json" | "jsonl";

// ---------------------------------------------------------------- agreement & review

export type KappaStatus = "ok" | "insufficient_data" | "undefined";

export interface PairAgreement {
  evaluator_a: { id: string; name: string };
  evaluator_b: { id: string; name: string };
  shared_tasks: number;
  raw_agreement: number | null;
  kappa: number | null;
  interpretation: string | null;
  status: KappaStatus;
}

export interface AgreementReport {
  tasks_with_multiple_ratings: number;
  raw_agreement: { value: number | null; tasks: number };
  fleiss: {
    value: number | null;
    interpretation: string | null;
    raters_per_task: number | null;
    tasks_included: number;
    tasks_excluded: number;
  };
  pairs: PairAgreement[];
  criteria: {
    key: string;
    name: string;
    position: number;
    pairs: number;
    mean_abs_difference: number | null;
    within_one_point: number | null;
  }[];
  adjudication: { evaluator_id: string; name: string; tasks: number; matches: number; match_rate: number | null }[];
  min_shared_tasks: number;
  generated_at: string;
}

export type DisagreementReason = "conflict" | "split" | "score_spread";
export type DisagreementStatus = "open" | "resolved" | "all";

export interface ScoreSpread {
  criterion_key: string;
  criterion_name: string;
  slot: Slot;
  low: number;
  high: number;
}

export interface Adjudication {
  final_preference: Preference;
  rationale: string;
  adjudicator_name: string;
  created_at: string;
  updated_at: string;
}

export interface DisagreementSummary {
  task_id: string;
  task_external_id: string | null;
  project_id: string;
  category: string;
  language: string;
  prompt_preview: string;
  evaluations: number;
  preferences: Partial<Record<Preference, number>>;
  reasons: DisagreementReason[];
  severity: number;
  widest_spread: ScoreSpread | null;
  adjudication: Adjudication | null;
}

export interface DisagreementPage extends Page<DisagreementSummary> {
  counts: { open: number; resolved: number; tasks_with_multiple_evaluations: number };
}

export interface DisagreementDetail {
  task_id: string;
  task_external_id: string | null;
  project_id: string;
  project_name: string;
  status: TaskStatus;
  prompt: string;
  instructions: string;
  reference_answer: string | null;
  category: string;
  language: string;
  responses: { slot: Slot; model_name: string; content: string }[];
  reasons: DisagreementReason[];
  spreads: ScoreSpread[];
  evaluations: EvaluationDetail[];
  adjudication: Adjudication | null;
  spread_threshold: number;
}

/**
 * The API response shapes.
 *
 * These mirror the backend's serialised payloads exactly, so a change on
 * either side shows up as a type error rather than a runtime surprise.
 */

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  moreSettingsEnabled: boolean;
  debugMode?: boolean;
  defaultAnswerOptions: string[];
  markingScheme: { correct: number; incorrect: number; unanswered: number };
  scannerPreferences: Record<string, unknown>;
}

export interface AnswerKeyEntry {
  questionNumber: number;
  correctAnswer: string;
  section: string | null;
  confidence: number | null;
  sourceRef: string | null;
}

export interface AnswerSheet {
  id: string;
  title: string;
  examinationName: string | null;
  subject: string | null;
  description: string | null;
  totalQuestions: number;
  answerOptions: string[];
  questionNumbers: number[];
  sourceType: 'manual' | 'ai_import' | 'duplicate';
  sourceDocumentId: string | null;
  createdAt: string;
  updatedAt: string;
  entries: AnswerKeyEntry[];
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export type OMRResponseStatus =
  | 'answered'
  | 'unanswered'
  | 'multiple'
  | 'ambiguous'
  | 'invalid';

export interface OMRResponse {
  questionNumber: number;
  status: OMRResponseStatus;
  selectedOption: string | null;
  markedOptions: string[];
  confidence: number;
  fillRatio: number;
}

export interface ImageQuality {
  brightness: number;
  contrast: number;
  sharpness: number;
  overexposedRatio: number;
  underexposedRatio: number;
  score: number;
  acceptable: boolean;
  issues: string[];
}

export interface DocumentDetection {
  detected: boolean;
  corners: Array<{ x: number; y: number }> | null;
  coverage: number;
  perspectiveDistortion: number;
  clipped: boolean;
  reason: string | null;
}

export interface Scan {
  id: string;
  status: string;
  imageUrl: string;
  mimeType: string;
  sizeBytes: number;
  answerSheetId: string | null;
  createdAt: string;
  detection: {
    quality?: ImageQuality;
    detection?: DocumentDetection;
    rotation?: number;
    orientationAmbiguous?: boolean;
    warnings?: string[];
  };
  examMetadata: Record<string, unknown>;
  responses: OMRResponse[];
}

export type QuestionStatus =
  | 'correct'
  | 'incorrect'
  | 'unanswered'
  | 'ambiguous'
  | 'multiple'
  | 'not_evaluated';

export interface EvaluationQuestion {
  questionNumber: number;
  userAnswer: string | null;
  correctAnswer: string | null;
  status: QuestionStatus;
  score: number;
  note: string | null;
}

export interface Evaluation {
  id: string;
  scanSessionId: string;
  answerSheetId: string | null;
  answerSheetTitle: string | null;
  totalDetected: number;
  evaluatedCount: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  ambiguousCount: number;
  notEvaluatedCount: number;
  score: number;
  maxScore: number;
  accuracy: number;
  markingScheme: { correct: number; incorrect: number; unanswered: number };
  mismatchReport: {
    omrQuestionCount: number;
    keyQuestionCount: number;
    countsMatch: boolean;
    missingFromKey: number[];
    missingFromOmr: number[];
    duplicateKeyQuestions: number[];
    duplicateOmrQuestions: number[];
    omrNumberingIsSequential: boolean;
    keyNumberingIsSequential: boolean;
    warnings: string[];
  };
  createdAt: string;
  questions: EvaluationQuestion[];
  answerSheet?: { id: string; title: string } | null;
  scanImageUrl?: string | null;
}

export interface HistoryItem {
  id: string;
  status: string;
  createdAt: string;
  imageUrl: string;
  detectedQuestionCount: number;
  answerSheet: { id: string; title: string } | null;
  evaluation: {
    id: string;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    totalDetected: number;
    accuracy: number;
    score: number;
  } | null;
}

export interface JobStatus {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  progressNote: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  completedAt: string | null;
  result: {
    documentId?: string;
    answerKey?: ExtractedAnswerKey;
  } | null;
}

export interface ExtractedAnswer {
  questionNumber: number;
  correctAnswer: string | null;
  status: 'resolved' | 'unresolved' | 'ambiguous';
  section: string | null;
  sourceRef: string | null;
  reason: string | null;
}

export interface ExtractedAnswerKey {
  totalQuestions: number;
  answerOptions: string[];
  sections: Array<{ title: string; questionNumbers: number[] }>;
  answers: ExtractedAnswer[];
  warnings: string[];
  confidence: number;
}

export interface ModelRole {
  role: 'vision' | 'document' | 'interpretation';
  defaultAdapterKind: string;
  defaultModel: string;
  availableModels: Array<{ model: string; label: string }>;
  allowedAdapters: string[];
  configuration: {
    id?: string;
    adapterKind?: string;
    baseUrl?: string;
    model?: string;
    enabled?: boolean;
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    maxRetries?: number;
    secret?: { id: string; name: string; hint: string | null } | null;
  } | null;
}

export interface PreflightResult {
  detectedQuestionCount: number;
  answerSheet: {
    id: string;
    title: string;
    totalQuestions: number;
    entryCount: number;
  } | null;
  mismatch: {
    detectedQuestionCount: number;
    keyQuestionCount: number;
    warning: string;
    detail: string;
  } | null;
}

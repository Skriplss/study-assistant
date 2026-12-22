// Study Material Types
export interface StudyMaterial {
  id: string
  userId: string
  title: string
  fileName: string
  fileType:
    | 'pdf'
    | 'txt'
    | 'md'
    | 'pptx'
    | 'png'
    | 'jpg'
    | 'jpeg'
    | 'youtube'
    | 'url'
  fileSize: number
  filePath: string | null
  sourceUrl: string | null
  /**
   * Only ever populated where a caller explicitly asks for the document text.
   * The material reads the app actually makes — list, detail, create, update —
   * leave this null and carry a `ContentPreview` instead: the largest live row
   * is 463KB, and no screen renders more than a handful of paragraphs.
   */
  parsedContent: string | null
  parsingStatus: 'pending' | 'processing' | 'completed' | 'failed'
  parsingError: string | null
  category: string | null
  tags: string[]
  language: string | null
  createdAt: string
  updatedAt: string
}

export interface MaterialMetadata {
  title: string
  category?: string
  tags?: string[]
}

export interface ParsedContent {
  text: string
  language?: string
  metadata: {
    pageCount?: number
    wordCount: number
    structure?: any
  }
}

// Quiz Types
export interface Quiz {
  id: string
  userId: string
  materialId: string
  title: string
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed'
  totalQuestions: number
  status: 'draft' | 'in_progress' | 'completed'
  score: number | null
  questions: QuizQuestion[]
  answers?: Answer[]
  completedAt: string | null
  createdAt: string
}

/** Row shape for the quiz history list — no questions or answers loaded. */
export interface QuizSummary {
  id: string
  materialId: string
  materialTitle: string | null
  title: string
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed'
  totalQuestions: number
  status: 'draft' | 'in_progress' | 'completed'
  score: number | null
  completedAt: string | null
  createdAt: string
}

export interface Question {
  id: string
  quizId: string
  questionText: string
  questionType: 'multiple_choice' | 'open_ended'
  difficulty: 'easy' | 'medium' | 'hard'
  options: string[] | null
  correctAnswer: string
  explanation: string | null
  orderIndex: number
}

/**
 * A question as it goes out to the person taking the quiz. The answer key is
 * withheld until the quiz is finished — it used to ride along with every
 * question from the first render, one DevTools panel away.
 *
 * Separate from `Question` on purpose: the server-side paths that grade an answer
 * read the row straight from the database, and giving them a type where the
 * answer may be null would invite exactly the null they must never see.
 */
export type QuizQuestion = Omit<Question, 'correctAnswer' | 'explanation'> & {
  correctAnswer: string | null
  explanation: string | null
}

export interface Answer {
  id: string
  quizId: string
  questionId: string
  userAnswer: string
  isCorrect: boolean
  feedback: string | null
  answeredAt: string
}

// Chat Types
export interface ConversationSummary {
  id: string
  title: string
  materialId: string | null
  createdAt: string
  updatedAt: string
}

export interface ChatMessageRecord {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources: { id: string; title: string }[] | null
  createdAt: string
}

// Spaced Repetition Types
/** A question that's come due, as handed to the review UI. */
export interface ReviewCard {
  questionId: string
  questionText: string
  questionType: 'multiple_choice' | 'open_ended'
  options: string[] | null
  difficulty: 'easy' | 'medium' | 'hard'
  materialId: string | null
  materialTitle: string | null
  dueAt: string
}

export interface ReviewGradeResult {
  isCorrect: boolean
  feedback: string | null
  correctAnswer: string
  explanation: string | null
  nextReviewAt: string
  intervalDays: number
}

export interface QuizConfig {
  questionCount: number // 5-50
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed'
  questionTypes: ('multiple_choice' | 'open_ended')[]
  language?: string // quiz language (BCP-47-ish code; falls back to material language)
}

export interface QuizResults {
  quizId: string
  score: number
  correctCount: number
  totalQuestions: number
  answers: Answer[]
  completedAt: string
}

export interface AnswerVerification {
  isCorrect: boolean
  feedback: string
  correctAnswer?: string
}

export interface GeneratedQuestion {
  questionText: string
  questionType: 'multiple_choice' | 'open_ended'
  difficulty: 'easy' | 'medium' | 'hard'
  options: string[] | null
  correctAnswer: string
  explanation: string
}

export interface GeneratedQuiz {
  title: string
  questions: GeneratedQuestion[]
}

// Knowledge Graph Types
export interface KnowledgeGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface GraphNode {
  id: string // materialId
  label: string // material title
  type: 'material'
  data: {
    materialId: string
    title: string
    category: string | null
    tags: string[]
  }
}

export interface GraphEdge {
  id: string
  source: string // materialId
  target: string // materialId
  strength: number // 0-1
  sharedConcepts: string[]
}

// Analytics Types
export interface ProgressData {
  totalMaterials: number
  totalQuizzes: number
  totalQuestions: number
  averageScore: number
  scoreHistory: ScoreDataPoint[]
  performanceByTag: TagPerformance[]
  performanceByCategory: CategoryPerformance[]
}

export interface ScoreDataPoint {
  date: string
  score: number
  quizId: string
}

export interface TagPerformance {
  tag: string
  averageScore: number
  quizCount: number
  questionCount: number
}

export interface CategoryPerformance {
  category: string
  averageScore: number
  quizCount: number
  questionCount: number
}

// Search Types
export interface SearchFilters {
  fileTypes?: ('pdf' | 'txt' | 'md' | 'pptx' | 'png' | 'jpg' | 'jpeg')[]
  tags?: string[]
  categories?: string[]
}

export interface SearchResult {
  material: StudyMaterial
  relevanceScore: number
  matchedTerms: string[]
  snippet: string
}

/** The opening of a material's extracted text, for the detail screen. */
export interface ContentPreview {
  paragraphs: string[]
  totalParagraphs: number
}

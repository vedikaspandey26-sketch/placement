from datetime import datetime, date
from typing import Optional, Any, Literal
from pydantic import BaseModel, EmailStr, Field, field_validator


# --- Auth ---
class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, password: str) -> str:
        if len(password.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes.")
        return password


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    id: int
    name: str
    email: EmailStr
    github_handle: Optional[str] = None
    leetcode_handle: Optional[str] = None
    codeforces_handle: Optional[str] = None

    class Config:
        from_attributes = True


# --- Profile ---
class ResumeExtract(BaseModel):
    skills: list[str] = []
    education: list[dict[str, Any]] = []
    projects: list[dict[str, Any]] = []
    experience: list[dict[str, Any]] = []
    raw_summary: str = ""
    extraction_method: str = "gemini"
    warning: str = ""


class GitHubProfile(BaseModel):
    username: str
    name: Optional[str] = None
    bio: Optional[str] = None
    public_repos: int = 0
    followers: int = 0
    top_languages: list[str] = []
    total_stars: int = 0
    commits_last_90_days: int = 0
    repos: list[dict[str, Any]] = []
    available: bool = True
    message: str = ""


class LeetCodeProfile(BaseModel):
    handle: str
    total_solved: int = 0
    easy_solved: int = 0
    medium_solved: int = 0
    hard_solved: int = 0
    ranking: Optional[int] = None
    topic_tags: list[str] = []
    available: bool = True
    message: str = ""


class CodeforcesProfile(BaseModel):
    handle: str
    rating: Optional[int] = None
    rank: Optional[str] = None
    max_rating: Optional[int] = None
    problems_solved: int = 0
    top_tags: list[str] = []
    available: bool = True
    message: str = ""


class ProfileMerge(BaseModel):
    user_id: int
    name: Optional[str] = None
    github_handle: Optional[str] = None
    leetcode_handle: Optional[str] = None
    codeforces_handle: Optional[str] = None
    resume: Optional[ResumeExtract] = None
    github: Optional[GitHubProfile] = None
    leetcode: Optional[LeetCodeProfile] = None
    codeforces: Optional[CodeforcesProfile] = None
    self_assessment: dict[str, int] = Field(default_factory=dict)
    target_roles: list[str] = Field(default_factory=list)
    target_companies: list[str] = Field(default_factory=list)


# --- Company / Gap ---
class CompanyCreate(BaseModel):
    name: str
    role: str = "Software Engineer"
    description: str
    requirements: Optional[dict[str, Any]] = None
    interview_pattern: Optional[dict[str, Any]] = None


class CompanyOut(BaseModel):
    id: int
    name: str
    role: str
    description: str
    is_custom: bool = False
    chunks_stored: int = 0

    class Config:
        from_attributes = True


class GapItem(BaseModel):
    skill: str
    proficiency: int = Field(ge=0, le=100)
    severity: Literal["critical", "moderate", "strong"]
    reason: str


class GapComputeRequest(BaseModel):
    user_id: int
    company_ids: list[int] = Field(default_factory=list)


class GapResponse(BaseModel):
    user_id: int
    gaps: list[GapItem]
    overall_readiness: int = 0
    summary: str = ""
    companies: list[str] = Field(default_factory=list)
    method: str = "gemini"


# --- Plan / Task / Quiz ---
class QuizQuestionPublic(BaseModel):
    id: str
    skill: str
    question: str
    options: list[str]


class TaskOut(BaseModel):
    id: int
    day: int
    title: str
    description: str
    task_type: str
    est_minutes: int
    resource_query: str
    resources: Optional[dict[str, Any]] = None
    is_done: bool

    class Config:
        from_attributes = True


class PlanOut(BaseModel):
    id: int
    user_id: int
    week_start: date
    status: str
    summary: str
    tasks: list[TaskOut] = []
    completion_pct: float = 0.0
    tasks_completed: int = 0
    tasks_total: int = 0
    quiz_avg: Optional[float] = None
    quiz_attempts: int = 0
    replan_reason: str = ""
    method: str = "gemini"
    quiz: list[QuizQuestionPublic] = []

    class Config:
        from_attributes = True


class PlanGenerateRequest(BaseModel):
    user_id: int


class PlanVerifyRequest(BaseModel):
    user_id: int
    plan_id: Optional[int] = None


class PlanVerifyResponse(BaseModel):
    plan: PlanOut
    completion_pct: float
    quiz_avg: Optional[float] = None
    needs_replan: bool
    replanned: bool
    replan_reason: str = ""
    verification_id: int


class QuizAnswerItem(BaseModel):
    question_id: str
    selected_index: int = Field(ge=0, le=10)


class QuizSubmitRequest(BaseModel):
    user_id: int
    plan_id: Optional[int] = None
    answers: list[QuizAnswerItem] = Field(default_factory=list)
    score: Optional[float] = Field(default=None, ge=0, le=100)
    topic: str = "Placement readiness"
    auto_replan: bool = False


class QuizQuestionFeedback(BaseModel):
    question_id: str
    skill: str
    selected_index: int
    correct_index: int
    is_correct: bool
    explanation: str


class QuizSubmitResponse(BaseModel):
    verification_id: int
    plan_id: Optional[int] = None
    score: float
    correct_count: int
    total_questions: int
    quiz_avg: float
    completion_pct: float
    replan_recommended: bool
    replan_reason: str = ""
    feedback: list[QuizQuestionFeedback] = []
    replanned_plan: Optional[PlanOut] = None


class TaskToggle(BaseModel):
    is_done: bool


# --- Interview ---
class InterviewStart(BaseModel):
    user_id: int
    type: Literal["dsa", "system_design", "behavioral"] = "dsa"


class InterviewAnswer(BaseModel):
    interview_id: int
    answer: str


class InterviewEnd(BaseModel):
    interview_id: int


class InterviewScore(BaseModel):
    correctness: int = Field(ge=0, le=10)
    communication: int = Field(ge=0, le=10)
    complexity: int = Field(ge=0, le=10)
    edge_cases: int = Field(ge=0, le=10)


class InterviewOut(BaseModel):
    id: int
    user_id: int
    interview_type: str
    status: str
    transcript: Optional[list[dict[str, Any]]] = None
    scores: Optional[InterviewScore] = None
    feedback: str = ""

    class Config:
        from_attributes = True


# --- Report ---
class ReportOut(BaseModel):
    id: int
    user_id: int
    week_start: date
    completion_pct: float
    tasks_completed: int
    tasks_total: int
    skills_improved: list[str] = []
    remaining_gaps: list[str] = []
    interview_trend: list[dict[str, Any]] = []
    narrative: str

    class Config:
        from_attributes = True


# --- Chat ---
class ChatMessage(BaseModel):
    user_id: int
    message: str
    history: list[dict[str, str]] = Field(default_factory=list)


class ChatResponse(BaseModel):
    reply: str
    suggested_actions: list[str] = Field(default_factory=list)
    resources: list[dict[str, Any]] = Field(default_factory=list)
    replanned: bool = False
    method: str = "gemini"


class ReportGenerateRequest(BaseModel):
    user_id: int


class EmailPreviewOut(BaseModel):
    to: str
    subject: str
    body: str
    gmail_configured: bool
    mode: str

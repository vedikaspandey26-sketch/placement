"""LangGraph 7-day placement planner agent with verification and adaptive replanning."""

import json
import logging
from typing import Any, Literal, TypedDict
from urllib.parse import quote_plus

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

from app.services.llm_service import GeminiUnavailableError, generate_structured

logger = logging.getLogger(__name__)

COMPLETION_REPLAN_THRESHOLD = 50.0
QUIZ_REPLAN_THRESHOLD = 70.0

TaskType = Literal["DSA", "SystemDesign", "Behavioral", "Core"]

LEARNING_PATHS: dict[TaskType, tuple[str, ...]] = {
    "DSA": (
        "Arrays",
        "Strings & Hashing",
        "Two Pointers",
        "Sliding Window",
        "Recursion",
        "Trees",
        "Graphs",
        "Dynamic Programming",
    ),
    "SystemDesign": (
        "Client-Server Fundamentals",
        "Scaling Basics",
        "Caching",
        "Load Balancing",
        "Rate Limiter",
        "Database Sharding",
    ),
    "Core": (
        "Programming Fundamentals",
        "Data Types & Control Flow",
        "Functions & Complexity",
        "Object-Oriented Basics",
        "SQL Fundamentals",
        "Operating Systems Basics",
        "Networking Basics",
    ),
    "Behavioral": (
        "STAR Framework",
        "Situation & Task",
        "Action & Ownership",
        "Results & Metrics",
        "Project Storytelling",
        "Conflict & Teamwork",
        "Mock Interview Reflection",
    ),
}

LOW_READINESS_DAILY_MINUTES = (45, 45, 45, 50, 60, 70, 80)
STANDARD_DAILY_MINUTES = (60, 65, 70, 75, 80, 85, 90)


class PlannerState(TypedDict, total=False):
    user_id: int
    user_name: str
    target_companies: list[str]
    gaps: list[dict[str, Any]]
    overall_readiness: float | None
    profile_summary: str
    action: Literal["generate", "verify"]
    current_plan_id: int | None
    current_tasks: list[dict[str, Any]]
    completion_pct: float
    quiz_scores: list[float]
    quiz_avg: float | None
    verification_notes: list[str]
    needs_replan: bool
    replan_reason: str
    plan_summary: str
    tasks: list[dict[str, Any]]
    quiz_questions: list[dict[str, Any]]
    method: str
    status: str


class GeneratedTask(BaseModel):
    day: int = Field(ge=1, le=7)
    title: str = Field(min_length=3, max_length=255)
    description: str = Field(min_length=5)
    task_type: TaskType
    est_minutes: int = Field(ge=15, le=120)
    resource_query: str = Field(min_length=3, max_length=255)


class GeneratedQuizQuestion(BaseModel):
    id: str = Field(min_length=1, max_length=32)
    skill: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=8)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_index: int = Field(ge=0, le=3)
    explanation: str = Field(min_length=5)


class GeneratedPlanPayload(BaseModel):
    summary: str = Field(min_length=10)
    tasks: list[GeneratedTask] = Field(min_length=7, max_length=21)
    quiz: list[GeneratedQuizQuestion] = Field(default_factory=list, max_length=6)


PLAN_JSON_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING"},
        "tasks": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "day": {"type": "INTEGER"},
                    "title": {"type": "STRING"},
                    "description": {"type": "STRING"},
                    "task_type": {"type": "STRING", "enum": ["DSA", "SystemDesign", "Behavioral", "Core"]},
                    "est_minutes": {"type": "INTEGER"},
                    "resource_query": {"type": "STRING"},
                },
                "required": ["day", "title", "description", "task_type", "est_minutes", "resource_query"],
            },
        },
        "quiz": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "id": {"type": "STRING"},
                    "skill": {"type": "STRING"},
                    "question": {"type": "STRING"},
                    "options": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "correct_index": {"type": "INTEGER"},
                    "explanation": {"type": "STRING"},
                },
                "required": ["id", "skill", "question", "options", "correct_index", "explanation"],
            },
        },
    },
    "required": ["summary", "tasks", "quiz"],
}

GENERATE_PLAN_PROMPT = """You are PlaceMentor's senior campus placement planner.
Generate a focused, realistic 7-day preparation plan grounded in the candidate's target companies and skill gaps.

Rules:
- Cover every day from day 1 through day 7 with 2 tasks per day (14 tasks total), prioritizing critical gaps early in the week.
- Use only these task_type values: DSA, SystemDesign, Behavioral, Core.
- Keep est_minutes realistic between 15 and 60 minutes per task.
- Follow prerequisite order without skipping ahead. DSA order: Arrays -> Strings/Hashing -> Two Pointers -> Sliding Window -> Recursion -> Trees -> Graphs -> Dynamic Programming. System Design order: Client-Server fundamentals -> Scaling basics -> Caching -> Load Balancing -> Rate Limiter -> Database Sharding. For DSA, only introduce Dynamic Programming as the second task on day 7 after Graphs; reserve day 7 for a sharding review after the System Design sequence.
- Keep each day's tasks on one connected topic; the second task should practice or briefly review that day's topic. Do not mix unrelated advanced topics on the same day.
- If any skill gap is critical or overall readiness is below 60%, make days 1-3 foundational only, use at most 2 tasks per day, and keep total study time at or below 45 minutes per day. Gradually increase daily study time after day 3.
- A good sequence is DSA Day 1 Arrays, Day 2 Strings/Hashing, Day 3 Two Pointers, or System Design Day 1 Client-Server, Day 2 Scaling basics, Day 3 Caching. A bad sequence is Day 1 Two-Pointer Array Patterns followed by Day 2 Horizontal vs Vertical Scaling plus a Distributed Rate Limiter.
- Make titles crisp and actionable (no vague filler).
- resource_query should be a targeted search phrase (e.g. "system design rate limiter interview").
- Include 5 concise multiple-choice quiz questions (id: "q1".."q5") testing the candidate's top gap skills. Each question must have exactly 4 distinct options, a valid correct_index (0-3), and a 1-2 sentence explanation.
- summary should be a 2-sentence overview explaining the week's priorities and expected outcome.
"""

REPLAN_PROMPT = """You are PlaceMentor's adaptive placement coach.
The candidate triggered a plan adaptation because their completion rate fell below 50% or their checkpoint quiz average fell below 70%.
Build a calmer, higher-focus recovery 7-day plan that gets them back on track without burnout.

Rules:
- Cover every day from day 1 through day 7 with 2 focused tasks per day (14 tasks total).
- Reduce cognitive load and follow the candidate's prerequisite topic sequence; use at most 2 tasks per day and keep low-readiness daily totals at or below 45 minutes for the first 3 days.
- Keep the two tasks for each day on one connected topic; do not jump to advanced distributed design before fundamentals.
- Acknowledge completed tasks conceptually and avoid repeating mastered items.
- Reinforce any incomplete high-priority tasks and weak topics surfaced by the quiz/gap data.
- Use only these task_type values: DSA, SystemDesign, Behavioral, Core.
- Include 5 fresh multiple-choice quiz questions (id: "q1".."q5") focused on the weakest areas, each with 4 options, correct_index (0-3), and a short explanation.
- summary should briefly explain why the plan was adapted and how this lighter week restores momentum.
"""


def _build_resources(query: str, task_type: str) -> dict[str, Any]:
    encoded = quote_plus(query)
    links = [
        {"label": "YouTube tutorials", "url": f"https://www.youtube.com/results?search_query={encoded}"},
    ]
    if task_type == "DSA":
        links.append({"label": "LeetCode practice", "url": f"https://leetcode.com/problemset/?search={encoded}"})
    elif task_type == "SystemDesign":
        links.append({"label": "System Design primer", "url": f"https://www.google.com/search?q={encoded}+architecture"})
    else:
        links.append({"label": "Study guide", "url": f"https://www.google.com/search?q={encoded}"})
    return {"query": query, "links": links}


def _default_quiz(gaps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    top_skill = gaps[0]["skill"] if gaps else "Data Structures & Algorithms"
    return [
        {
            "id": "q1",
            "skill": top_skill,
            "question": "Which data structure provides O(1) average-time lookup and insertion for key-value pairs?",
            "options": ["Binary Search Tree", "Hash Map", "Linked List", "Sorted Array"],
            "correct_index": 1,
            "explanation": "A hash map computes a bucket index from the key hash, giving O(1) average lookup and insertion.",
        },
        {
            "id": "q2",
            "skill": "System Design",
            "question": "What is the primary goal of adding a distributed cache like Redis in front of a primary database?",
            "options": [
                "Replace database backups",
                "Guarantee strict ACID transactions",
                "Reduce read latency and database load for hot keys",
                "Eliminate the need for indexes",
            ],
            "correct_index": 2,
            "explanation": "Caches serve frequently accessed data from memory, cutting latency and lowering read pressure on the DB.",
        },
        {
            "id": "q3",
            "skill": "Data Structures & Algorithms",
            "question": "What is the time complexity of finding the shortest path in an unweighted graph using BFS?",
            "options": ["O(V + E)", "O(V * E)", "O(E log V)", "O(V^2)"],
            "correct_index": 0,
            "explanation": "BFS visits each vertex and explores each edge at most once, taking O(V + E) time.",
        },
        {
            "id": "q4",
            "skill": "CS Fundamentals",
            "question": "Which four Coffman conditions must all hold simultaneously for a deadlock to occur?",
            "options": [
                "Pagination, Segmentation, Thrashing, Starvation",
                "Mutual exclusion, Hold and wait, No preemption, Circular wait",
                "Atomicity, Consistency, Isolation, Durability",
                "Caching, Locking, Replication, Sharding",
            ],
            "correct_index": 1,
            "explanation": "Breaking any one of those four conditions prevents deadlocks from occurring.",
        },
        {
            "id": "q5",
            "skill": "Behavioral",
            "question": "In a STAR-format behavioral answer, what should the 'Action' section emphasize?",
            "options": [
                "What the whole team might have done differently",
                "Generic company slogans without examples",
                "Specific steps you personally took and why",
                "Only the final numeric metric",
            ],
            "correct_index": 2,
            "explanation": "Interviewers evaluate your individual ownership, decisions, and reasoning in the Action section.",
        },
    ]


def _task_type_for_skill(skill: str) -> TaskType:
    low = skill.lower()
    if any(k in low for k in ("design", "distributed", "cloud", "architect", "scalab")):
        return "SystemDesign"
    if any(k in low for k in ("behavior", "lead", "communicat", "star", "hr")):
        return "Behavioral"
    if any(k in low for k in ("os", "dbms", "sql", "network", "fundamental", "oop", "object", "test")):
        return "Core"
    return "DSA"


def _effective_readiness(gaps: list[dict[str, Any]], overall_readiness: float | None) -> float | None:
    if overall_readiness is not None:
        return float(overall_readiness)
    proficiencies = [
        float(gap["proficiency"])
        for gap in gaps
        if isinstance(gap.get("proficiency"), (int, float))
    ]
    return sum(proficiencies) / len(proficiencies) if proficiencies else None


def _has_low_readiness(gaps: list[dict[str, Any]], overall_readiness: float | None) -> bool:
    return any(str(gap.get("severity", "")).lower() == "critical" for gap in gaps) or (
        (readiness := _effective_readiness(gaps, overall_readiness)) is not None and readiness < 60
    )


def _focus_gap(gaps: list[dict[str, Any]]) -> dict[str, Any] | None:
    if not gaps:
        return None
    severity_rank = {"critical": 0, "moderate": 1, "strong": 2}
    return min(
        gaps,
        key=lambda gap: (
            severity_rank.get(str(gap.get("severity", "")).lower(), 3),
            float(gap.get("proficiency", 100)),
        ),
    )


def _focus_task_type(gaps: list[dict[str, Any]]) -> TaskType:
    focus_gap = _focus_gap(gaps)
    return _task_type_for_skill(str(focus_gap.get("skill", "Data Structures & Algorithms"))) if focus_gap else "DSA"


def _constrain_learning_plan(
    payload: GeneratedPlanPayload,
    gaps: list[dict[str, Any]],
    companies: list[str],
    overall_readiness: float | None,
) -> GeneratedPlanPayload:
    """Replace topic jumps with a prerequisite-ordered, paced seven-day scaffold."""
    task_type = _focus_task_type(gaps)
    learning_path = LEARNING_PATHS[task_type]
    low_readiness = _has_low_readiness(gaps, overall_readiness)
    daily_minutes = LOW_READINESS_DAILY_MINUTES if low_readiness else STANDARD_DAILY_MINUTES
    focus_gap = _focus_gap(gaps)
    focus_skill = str(focus_gap.get("skill", learning_path[0])) if focus_gap else learning_path[0]
    company_label = ", ".join(companies) if companies else "your target roles"
    constrained_tasks: list[GeneratedTask] = []

    for day in range(1, 8):
        day_topic_index = min(day - 1, len(learning_path) - 1)
        day_topic = learning_path[day_topic_index]
        topics = [day_topic, day_topic]
        if task_type == "DSA" and day == 7:
            topics[1] = learning_path[-1]

        total_minutes = daily_minutes[day - 1]
        first_minutes = min(60, max(30, (total_minutes * 2 + 2) // 3))
        task_minutes = (first_minutes, total_minutes - first_minutes)
        previous_topic = learning_path[max(0, day_topic_index - 1)] if day > 1 else None

        for slot, topic in enumerate(topics):
            if topic == "Dynamic Programming":
                title = "Dynamic Programming: introduce states and transitions"
                description = (
                    "After graph traversal, preview dynamic programming by identifying a state, base case, "
                    "and transition in one small sequence problem."
                )
            elif slot == 0:
                title = f"{topic}: learn the core concepts"
                prerequisite = f" Build on {previous_topic}." if previous_topic else " Start with the basic vocabulary and mental model."
                description = (
                    f"Study the foundations of {topic} for your {focus_skill} gap.{prerequisite} "
                    f"Use a simple example relevant to {company_label}."
                )
            else:
                title = f"{topic}: guided practice and recap"
                description = (
                    f"Apply today's {topic} concepts in one focused exercise, explain each decision aloud, "
                    "and write a short recap before moving to the next prerequisite."
                )
                if day == 7 and task_type == "SystemDesign":
                    description = (
                        "Review how database sharding builds on earlier scaling, caching, load-balancing, "
                        "and rate-limiting fundamentals using one small design scenario."
                    )

            constrained_tasks.append(
                GeneratedTask(
                    day=day,
                    title=title,
                    description=description,
                    task_type=task_type,
                    est_minutes=task_minutes[slot],
                    resource_query=f"{topic} fundamentals and interview practice",
                )
            )

    return GeneratedPlanPayload(
        summary=payload.summary,
        tasks=constrained_tasks,
        quiz=payload.quiz,
    )


def _heuristic_plan(
    gaps: list[dict[str, Any]],
    companies: list[str],
    is_replan: bool = False,
    replan_reason: str = "",
) -> GeneratedPlanPayload:
    company_label = ", ".join(companies) if companies else "your target companies"
    ordered = gaps or [
        {"skill": "Data Structures & Algorithms", "severity": "critical"},
        {"skill": "System Design", "severity": "critical"},
        {"skill": "CS Fundamentals", "severity": "moderate"},
        {"skill": "Behavioral & Leadership", "severity": "moderate"},
    ]
    base_minutes = 30 if is_replan else 45
    tasks: list[GeneratedTask] = []
    for day in range(1, 8):
        for slot in range(2):
            gap = ordered[(day * 2 + slot - 2) % len(ordered)]
            skill = str(gap.get("skill", "Problem Solving"))
            t_type = _task_type_for_skill(skill)
            if day == 7 and slot == 1:
                title = "Weekly checkpoint review & mock reflection"
                desc = f"Review weak notes from this week, revisit missed quiz concepts, and summarize 3 wins for {company_label}."
                t_type = "Behavioral"
                query = f"{company_label} interview preparation checklist"
            elif slot == 0:
                action = "Focused review" if is_replan else "Deep dive practice"
                title = f"{action}: {skill}"
                desc = f"Work through 2 targeted exercises covering core {skill} concepts expected at {company_label}."
                query = f"{skill} campus placement interview"
            else:
                action = "Light drill" if is_replan else "Timed drill"
                title = f"{action}: {skill} patterns"
                desc = f"Practice explaining trade-offs and edge cases aloud for {skill} questions."
                query = f"{skill} interview questions examples"
            tasks.append(
                GeneratedTask(
                    day=day,
                    title=title[:255],
                    description=desc,
                    task_type=t_type,
                    est_minutes=max(20, min(60, base_minutes - (5 if slot == 1 else 0))),
                    resource_query=query[:255],
                )
            )
    summary = (
        f"Adapted 7-day recovery plan ({replan_reason}). Tasks are trimmed to shorter daily blocks focused on your highest-impact gaps for {company_label}."
        if is_replan
        else f"Focused 7-day placement plan targeting {company_label}. Prioritizes your critical gaps early in the week with balanced daily practice and a checkpoint quiz."
    )
    return GeneratedPlanPayload(
        summary=summary,
        tasks=tasks,
        quiz=[GeneratedQuizQuestion(**q) for q in _default_quiz(ordered)],
    )


def _format_tasks(tasks: list[GeneratedTask]) -> list[dict[str, Any]]:
    formatted: list[dict[str, Any]] = []
    for task in sorted(tasks, key=lambda t: t.day):
        formatted.append(
            {
                "day": int(task.day),
                "title": task.title.strip(),
                "description": task.description.strip(),
                "task_type": task.task_type,
                "est_minutes": int(task.est_minutes),
                "resource_query": task.resource_query.strip(),
                "resources": _build_resources(task.resource_query.strip(), task.task_type),
            }
        )
    return formatted


def _format_quiz(quiz: list[GeneratedQuizQuestion], gaps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not quiz:
        return _default_quiz(gaps)
    return [q.model_dump() for q in quiz]


def _context_block(state: PlannerState) -> str:
    companies = state.get("target_companies") or []
    gaps = state.get("gaps") or []
    readiness = _effective_readiness(gaps, state.get("overall_readiness"))
    return (
        f"Candidate: {state.get('user_name') or 'Candidate'}\n"
        f"Target companies: {', '.join(companies) if companies else 'General Software Engineering'}\n"
        f"Overall readiness: {readiness if readiness is not None else 'unknown'}\n"
        f"Profile summary: {state.get('profile_summary') or 'No extra summary provided.'}\n"
        f"Ranked skill gaps:\n{json.dumps(gaps, ensure_ascii=False, indent=2)}"
    )


def generate_plan_node(state: PlannerState) -> PlannerState:
    """Generate a personalized 7-day plan + checkpoint quiz via Gemini."""
    gaps = state.get("gaps") or []
    companies = state.get("target_companies") or []
    overall_readiness = state.get("overall_readiness")
    prompt = GENERATE_PLAN_PROMPT + "\n\nCANDIDATE CONTEXT\n" + _context_block(state)
    method = "gemini"
    try:
        payload = generate_structured(
            prompt=prompt,
            response_schema=PLAN_JSON_SCHEMA,
            response_model=GeneratedPlanPayload,
            temperature=0.3,
        )
    except GeminiUnavailableError as e:
        logger.warning("Gemini plan generation unavailable for user %s: %s", state.get("user_id"), e)
        payload = _heuristic_plan(gaps, companies, is_replan=False)
        method = "heuristic"

    payload = _constrain_learning_plan(payload, gaps, companies, overall_readiness)
    return {
        "plan_summary": payload.summary.strip(),
        "tasks": _format_tasks(payload.tasks),
        "quiz_questions": _format_quiz(payload.quiz, gaps),
        "method": method,
        "status": "active",
        "needs_replan": False,
        "replan_reason": "",
    }


def evaluate_progress_node(state: PlannerState) -> PlannerState:
    """Evaluate completion % and quiz average against replan thresholds."""
    tasks = state.get("current_tasks") or []
    total = len(tasks)
    completed = sum(1 for t in tasks if t.get("is_done"))
    completion_pct = round((completed / total) * 100.0, 1) if total else 0.0

    quiz_scores = [float(s) for s in (state.get("quiz_scores") or [])]
    quiz_avg = round(sum(quiz_scores) / len(quiz_scores), 1) if quiz_scores else None

    reasons: list[str] = []
    if completion_pct < COMPLETION_REPLAN_THRESHOLD:
        reasons.append(f"completion rate ({completion_pct:.1f}%) is below {COMPLETION_REPLAN_THRESHOLD:.0f}%")
    if quiz_avg is not None and quiz_avg < QUIZ_REPLAN_THRESHOLD:
        reasons.append(f"quiz average ({quiz_avg:.1f}%) is below {QUIZ_REPLAN_THRESHOLD:.0f}%")

    needs_replan = bool(reasons)
    replan_reason = "; ".join(reasons)
    notes = list(state.get("verification_notes") or [])
    if needs_replan:
        notes.append(f"Replan triggered: {replan_reason}.")
    else:
        quiz_note = f", quiz avg {quiz_avg:.1f}%" if quiz_avg is not None else ""
        notes.append(f"On track: completion {completion_pct:.1f}%{quiz_note}.")

    return {
        "completion_pct": completion_pct,
        "quiz_avg": quiz_avg,
        "needs_replan": needs_replan,
        "replan_reason": replan_reason,
        "verification_notes": notes,
    }


def replan_node(state: PlannerState) -> PlannerState:
    """Generate a lighter, gap-focused recovery plan when progress or quiz scores drop."""
    gaps = state.get("gaps") or []
    companies = state.get("target_companies") or []
    overall_readiness = state.get("overall_readiness")
    current_tasks = state.get("current_tasks") or []
    done_titles = [t.get("title", "") for t in current_tasks if t.get("is_done")]
    pending_titles = [t.get("title", "") for t in current_tasks if not t.get("is_done")]
    replan_reason = state.get("replan_reason") or "progress below target threshold"

    prompt = (
        REPLAN_PROMPT
        + "\n\nCANDIDATE CONTEXT\n"
        + _context_block(state)
        + f"\n\nPROGRESS SIGNALS\n"
        + f"Trigger reason: {replan_reason}\n"
        + f"Completion: {state.get('completion_pct', 0.0)}%\n"
        + f"Quiz average: {state.get('quiz_avg')}\n"
        + f"Completed tasks ({len(done_titles)}): {json.dumps(done_titles[:10], ensure_ascii=False)}\n"
        + f"Incomplete tasks ({len(pending_titles)}): {json.dumps(pending_titles[:10], ensure_ascii=False)}\n"
    )

    method = "gemini"
    try:
        payload = generate_structured(
            prompt=prompt,
            response_schema=PLAN_JSON_SCHEMA,
            response_model=GeneratedPlanPayload,
            temperature=0.25,
        )
    except GeminiUnavailableError as e:
        logger.warning("Gemini replan unavailable for user %s: %s", state.get("user_id"), e)
        payload = _heuristic_plan(gaps, companies, is_replan=True, replan_reason=replan_reason)
        method = "heuristic"

    payload = _constrain_learning_plan(payload, gaps, companies, overall_readiness)
    return {
        "plan_summary": payload.summary.strip(),
        "tasks": _format_tasks(payload.tasks),
        "quiz_questions": _format_quiz(payload.quiz, gaps),
        "method": method,
        "status": "replanned",
        "replan_reason": replan_reason,
    }


def _route_entry(state: PlannerState) -> str:
    return "evaluate_progress" if state.get("action") == "verify" else "generate_plan"


def _route_after_evaluate(state: PlannerState) -> str:
    return "replan" if state.get("needs_replan") else END


def build_planner_graph():
    graph = StateGraph(PlannerState)
    graph.add_node("generate_plan", generate_plan_node)
    graph.add_node("evaluate_progress", evaluate_progress_node)
    graph.add_node("replan", replan_node)

    graph.add_conditional_edges(
        START,
        _route_entry,
        {
            "generate_plan": "generate_plan",
            "evaluate_progress": "evaluate_progress",
        },
    )
    graph.add_conditional_edges(
        "evaluate_progress",
        _route_after_evaluate,
        {
            "replan": "replan",
            END: END,
        },
    )
    graph.add_edge("generate_plan", END)
    graph.add_edge("replan", END)
    return graph.compile()


planner_graph = build_planner_graph()


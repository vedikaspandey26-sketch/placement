"""Service layer for 7-day plan generation, task toggling, verification, quizzes, and replanning."""

import logging
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from app.agents.planner_agent import (
    COMPLETION_REPLAN_THRESHOLD,
    QUIZ_REPLAN_THRESHOLD,
    planner_graph,
)
from app.db import models, schemas
from app.services import gap_service

logger = logging.getLogger(__name__)


def _latest_quiz_scores(db: Session, user_id: int, plan_id: int | None) -> list[float]:
    query = db.query(models.Verification).filter(
        models.Verification.user_id == user_id,
        models.Verification.kind == "quiz",
        models.Verification.score.isnot(None),
    )
    if plan_id is not None:
        query = query.filter(models.Verification.plan_id == plan_id)
    rows = query.order_by(models.Verification.created_at.asc()).all()
    return [float(r.score) for r in rows if r.score is not None]


def _public_quiz(plan: models.Plan) -> list[schemas.QuizQuestionPublic]:
    raw_quiz = (plan.plan_data or {}).get("quiz") or []
    questions: list[schemas.QuizQuestionPublic] = []
    for item in raw_quiz:
        if not isinstance(item, dict):
            continue
        qid = str(item.get("id") or "")
        options = item.get("options") or []
        if not qid or not isinstance(options, list) or len(options) < 2:
            continue
        questions.append(
            schemas.QuizQuestionPublic(
                id=qid,
                skill=str(item.get("skill") or "General"),
                question=str(item.get("question") or ""),
                options=[str(o) for o in options],
            )
        )
    return questions


def _replan_reason(completion_pct: float, quiz_avg: float | None) -> str:
    reasons: list[str] = []
    if completion_pct < COMPLETION_REPLAN_THRESHOLD:
        reasons.append(f"completion rate ({completion_pct:.1f}%) is below {COMPLETION_REPLAN_THRESHOLD:.0f}%")
    if quiz_avg is not None and quiz_avg < QUIZ_REPLAN_THRESHOLD:
        reasons.append(f"quiz average ({quiz_avg:.1f}%) is below {QUIZ_REPLAN_THRESHOLD:.0f}%")
    return "; ".join(reasons)


def get_plan_for_user(db: Session, user_id: int) -> models.Plan | None:
    return (
        db.query(models.Plan)
        .filter(
            models.Plan.user_id == user_id,
            models.Plan.status != "superseded",
        )
        .order_by(models.Plan.created_at.desc(), models.Plan.id.desc())
        .first()
    )


def serialize_plan(db: Session, plan: models.Plan) -> schemas.PlanOut:
    tasks = (
        db.query(models.Task)
        .filter(models.Task.plan_id == plan.id)
        .order_by(models.Task.day.asc(), models.Task.id.asc())
        .all()
    )
    total = len(tasks)
    completed = sum(1 for t in tasks if t.is_done)
    completion_pct = round((completed / total) * 100.0, 1) if total else 0.0

    quiz_scores = _latest_quiz_scores(db, plan.user_id, plan.id)
    quiz_avg = round(sum(quiz_scores) / len(quiz_scores), 1) if quiz_scores else None
    plan_data = plan.plan_data or {}

    return schemas.PlanOut(
        id=plan.id,
        user_id=plan.user_id,
        week_start=plan.week_start,
        status=plan.status,
        summary=plan.summary,
        tasks=[schemas.TaskOut.model_validate(t) for t in tasks],
        completion_pct=completion_pct,
        tasks_completed=completed,
        tasks_total=total,
        quiz_avg=quiz_avg,
        quiz_attempts=len(quiz_scores),
        replan_reason=str(plan_data.get("replan_reason") or ""),
        method=str(plan_data.get("method") or "gemini"),
        quiz=_public_quiz(plan),
    )


def _planner_context(db: Session, user: models.User) -> dict[str, Any]:
    gap_resp = gap_service.get_gap_for_user(db, user.id)
    gaps = [g.model_dump() for g in (gap_resp.gaps if gap_resp else [])]
    companies = list(gap_resp.companies) if gap_resp else []
    profile = user.profile_data or {}
    if not companies:
        companies = gap_service._target_company_names(profile)
    profile_summary = (profile.get("resume") or {}).get("raw_summary") or user.resume_text or ""
    if gap_resp and gap_resp.summary:
        profile_summary = f"{profile_summary}\nGap summary: {gap_resp.summary}".strip()
    return {
        "user_id": user.id,
        "user_name": user.name or "Candidate",
        "target_companies": companies,
        "gaps": gaps,
        "overall_readiness": float(gap_resp.overall_readiness) if gap_resp else None,
        "profile_summary": profile_summary[:1200],
    }


def _persist_plan(
    db: Session,
    user_id: int,
    result: dict[str, Any],
    target_companies: list[str],
    status: str,
    version: int = 1,
    previous_plan_id: int | None = None,
) -> models.Plan:
    plan = models.Plan(
        user_id=user_id,
        week_start=date.today(),
        status=status,
        summary=str(result.get("plan_summary") or "Your 7-day placement preparation plan."),
        plan_data={
            "method": result.get("method") or "gemini",
            "target_companies": target_companies,
            "quiz": result.get("quiz_questions") or [],
            "replan_reason": result.get("replan_reason") or "",
            "version": version,
            "previous_plan_id": previous_plan_id,
        },
    )
    db.add(plan)
    db.flush()

    for item in result.get("tasks") or []:
        db.add(
            models.Task(
                plan_id=plan.id,
                day=int(item.get("day", 1)),
                title=str(item.get("title") or "Study task")[:255],
                description=str(item.get("description") or ""),
                task_type=str(item.get("task_type") or "DSA"),
                est_minutes=int(item.get("est_minutes") or 30),
                resource_query=str(item.get("resource_query") or "")[:255],
                resources=item.get("resources") or {},
                is_done=False,
            )
        )
    db.commit()
    db.refresh(plan)
    return plan


def generate_plan_for_user(db: Session, user_id: int) -> schemas.PlanOut:
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise ValueError(f"User {user_id} not found")

    context = _planner_context(db, user)
    existing = get_plan_for_user(db, user_id)
    version = 1
    if existing:
        version = int((existing.plan_data or {}).get("version") or 1) + 1
        existing.status = "superseded"
        db.add(existing)
        db.flush()

    state = {**context, "action": "generate"}
    result = planner_graph.invoke(state)
    plan = _persist_plan(
        db=db,
        user_id=user_id,
        result=result,
        target_companies=context["target_companies"],
        status="active",
        version=version,
        previous_plan_id=existing.id if existing else None,
    )
    logger.info("Generated plan %s for user %s (%s tasks, %s)", plan.id, user_id, len(result.get("tasks") or []), result.get("method"))
    return serialize_plan(db, plan)


def toggle_task(db: Session, task_id: int, is_done: bool) -> models.Task | None:
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not task:
        return None
    task.is_done = is_done
    task.completed_at = datetime.utcnow() if is_done else None
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


def verify_plan_for_user(db: Session, user_id: int, plan_id: int | None = None) -> schemas.PlanVerifyResponse:
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise ValueError(f"User {user_id} not found")

    if plan_id is not None:
        plan = db.query(models.Plan).filter(models.Plan.id == plan_id, models.Plan.user_id == user_id).first()
    else:
        plan = get_plan_for_user(db, user_id)
    if not plan:
        raise ValueError(f"No plan found for user {user_id}")

    tasks = (
        db.query(models.Task)
        .filter(models.Task.plan_id == plan.id)
        .order_by(models.Task.day.asc(), models.Task.id.asc())
        .all()
    )
    task_dicts = [
        {
            "id": t.id,
            "day": t.day,
            "title": t.title,
            "description": t.description,
            "task_type": t.task_type,
            "is_done": bool(t.is_done),
        }
        for t in tasks
    ]
    quiz_scores = _latest_quiz_scores(db, user_id, plan.id)
    context = _planner_context(db, user)
    state = {
        **context,
        "action": "verify",
        "current_plan_id": plan.id,
        "current_tasks": task_dicts,
        "quiz_scores": quiz_scores,
    }
    result = planner_graph.invoke(state)

    completion_pct = float(result.get("completion_pct") or 0.0)
    quiz_avg = result.get("quiz_avg")
    needs_replan = bool(result.get("needs_replan"))
    replan_reason = str(result.get("replan_reason") or "")

    active_plan = plan
    replanned = False
    if needs_replan:
        version = int((plan.plan_data or {}).get("version") or 1) + 1
        plan.status = "superseded"
        db.add(plan)
        db.flush()
        active_plan = _persist_plan(
            db=db,
            user_id=user_id,
            result=result,
            target_companies=context["target_companies"],
            status="replanned",
            version=version,
            previous_plan_id=plan.id,
        )
        replanned = True
        logger.info("Replanned user %s from plan %s -> %s (%s)", user_id, plan.id, active_plan.id, replan_reason)

    verification = models.Verification(
        user_id=user_id,
        plan_id=active_plan.id,
        kind="plan_verify",
        payload={
            "previous_plan_id": plan.id,
            "new_plan_id": active_plan.id if replanned else None,
            "completion_pct": completion_pct,
            "quiz_avg": quiz_avg,
            "needs_replan": needs_replan,
            "replanned": replanned,
            "replan_reason": replan_reason,
            "notes": result.get("verification_notes") or [],
        },
        score=completion_pct,
    )
    db.add(verification)
    db.commit()
    db.refresh(verification)

    return schemas.PlanVerifyResponse(
        plan=serialize_plan(db, active_plan),
        completion_pct=completion_pct,
        quiz_avg=quiz_avg,
        needs_replan=needs_replan,
        replanned=replanned,
        replan_reason=replan_reason,
        verification_id=verification.id,
    )


def submit_quiz(db: Session, payload: schemas.QuizSubmitRequest) -> schemas.QuizSubmitResponse:
    user = db.query(models.User).filter(models.User.id == payload.user_id).first()
    if not user:
        raise ValueError(f"User {payload.user_id} not found")

    if payload.plan_id is not None:
        plan = db.query(models.Plan).filter(models.Plan.id == payload.plan_id, models.Plan.user_id == payload.user_id).first()
    else:
        plan = get_plan_for_user(db, payload.user_id)

    feedback: list[schemas.QuizQuestionFeedback] = []
    correct_count = 0
    total_questions = 0
    score_pct: float

    if payload.answers and plan and (plan.plan_data or {}).get("quiz"):
        quiz_by_id = {
            str(q.get("id")): q
            for q in (plan.plan_data or {}).get("quiz") or []
            if isinstance(q, dict) and q.get("id")
        }
        for ans in payload.answers:
            question = quiz_by_id.get(ans.question_id)
            if not question:
                continue
            total_questions += 1
            correct_idx = int(question.get("correct_index", 0))
            is_correct = ans.selected_index == correct_idx
            if is_correct:
                correct_count += 1
            feedback.append(
                schemas.QuizQuestionFeedback(
                    question_id=ans.question_id,
                    skill=str(question.get("skill") or "General"),
                    selected_index=ans.selected_index,
                    correct_index=correct_idx,
                    is_correct=is_correct,
                    explanation=str(question.get("explanation") or ""),
                )
            )
        if total_questions == 0:
            raise ValueError("No submitted answers matched the current plan quiz")
        score_pct = round((correct_count / total_questions) * 100.0, 1)
    elif payload.score is not None:
        score_pct = round(float(payload.score), 1)
    else:
        raise ValueError("Provide either quiz answers matching the current plan or a numeric score (0-100)")

    verification = models.Verification(
        user_id=payload.user_id,
        plan_id=plan.id if plan else None,
        kind="quiz",
        payload={
            "topic": payload.topic,
            "correct_count": correct_count,
            "total_questions": total_questions,
            "answers": [a.model_dump() for a in payload.answers],
        },
        score=score_pct,
    )
    db.add(verification)
    db.commit()
    db.refresh(verification)

    quiz_scores = _latest_quiz_scores(db, payload.user_id, plan.id if plan else None)
    quiz_avg = round(sum(quiz_scores) / len(quiz_scores), 1) if quiz_scores else score_pct

    completion_pct = 0.0
    if plan:
        tasks = db.query(models.Task).filter(models.Task.plan_id == plan.id).all()
        if tasks:
            completion_pct = round((sum(1 for t in tasks if t.is_done) / len(tasks)) * 100.0, 1)

    reason = _replan_reason(completion_pct, quiz_avg)
    replan_recommended = bool(reason)

    replanned_plan: schemas.PlanOut | None = None
    if payload.auto_replan and replan_recommended and plan:
        verify_resp = verify_plan_for_user(db, payload.user_id, plan.id)
        if verify_resp.replanned:
            replanned_plan = verify_resp.plan

    return schemas.QuizSubmitResponse(
        verification_id=verification.id,
        plan_id=plan.id if plan else None,
        score=score_pct,
        correct_count=correct_count,
        total_questions=total_questions,
        quiz_avg=quiz_avg,
        completion_pct=completion_pct,
        replan_recommended=replan_recommended,
        replan_reason=reason,
        feedback=feedback,
        replanned_plan=replanned_plan,
    )

"""Create an idempotent demo account and representative placement data.

Run from the repository root:
    cd backend && DEMO_PASSWORD='choose-a-local-password' python ../scripts/seed_demo.py
"""

import os
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
if not BACKEND.is_dir():
    BACKEND = ROOT
sys.path.insert(0, str(BACKEND))

from app.db import models, schemas  # noqa: E402
from app.db.database import Base, SessionLocal, engine  # noqa: E402
from app.services.auth_service import create_user  # noqa: E402
from app.services.company_service import resolve_companies, seed_default_companies  # noqa: E402


DEMO_EMAIL = os.getenv("DEMO_EMAIL", "demo@placementor.example.com").strip().lower()


def _ensure_plan(db, user: models.User) -> models.Plan:
    plan = (
        db.query(models.Plan)
        .filter(models.Plan.user_id == user.id, models.Plan.status != "superseded")
        .order_by(models.Plan.created_at.desc(), models.Plan.id.desc())
        .first()
    )
    if plan:
        return plan

    plan = models.Plan(
        user_id=user.id,
        week_start=date.today() - timedelta(days=date.today().weekday()),
        status="active",
        summary="A balanced week of DSA practice, system design, and interview readiness.",
        plan_data={"method": "demo", "target_companies": ["Amazon", "Google"], "quiz": []},
    )
    db.add(plan)
    db.flush()
    db.add_all(
        [
            models.Task(
                plan_id=plan.id,
                day=1,
                title="Practice array and hash-map patterns",
                description="Solve two focused problems and explain time and space complexity.",
                task_type="DSA",
                est_minutes=45,
                is_done=True,
                completed_at=datetime.utcnow(),
            ),
            models.Task(
                plan_id=plan.id,
                day=2,
                title="Design a URL shortener",
                description="Sketch the API, storage model, and a scalable redirect path.",
                task_type="SystemDesign",
                est_minutes=50,
                is_done=True,
                completed_at=datetime.utcnow(),
            ),
            models.Task(
                plan_id=plan.id,
                day=3,
                title="Review graph traversal",
                description="Implement BFS and test disconnected and cyclic inputs.",
                task_type="DSA",
                est_minutes=40,
            ),
        ]
    )
    db.flush()
    return plan


def _ensure_interview(db, user: models.User) -> models.MockInterview:
    interview = (
        db.query(models.MockInterview)
        .filter(models.MockInterview.user_id == user.id, models.MockInterview.status == "completed")
        .order_by(models.MockInterview.created_at.desc(), models.MockInterview.id.desc())
        .first()
    )
    if interview:
        return interview

    interview = models.MockInterview(
        user_id=user.id,
        interview_type="behavioral",
        status="completed",
        transcript=[
            {"role": "interviewer", "content": "Tell me about a technical challenge you solved."},
            {"role": "candidate", "content": "I broke the issue into smaller pieces, tested assumptions, and shared progress with my team."},
        ],
        scores={"correctness": 7, "communication": 8, "complexity": 7, "edge_cases": 6},
        feedback="Clear communication and a structured approach. Add more detail about trade-offs and measurable impact.",
        completed_at=datetime.utcnow(),
    )
    db.add(interview)
    db.flush()
    return interview


def _ensure_report(db, user: models.User, plan: models.Plan, interview: models.MockInterview) -> None:
    if db.query(models.WeeklyReport).filter(models.WeeklyReport.user_id == user.id).first():
        return

    tasks = db.query(models.Task).filter(models.Task.plan_id == plan.id).all()
    completed = sum(1 for task in tasks if task.is_done)
    scores = interview.scores or {}
    numeric_scores = [float(value) for value in scores.values() if isinstance(value, (int, float))]
    average = round(sum(numeric_scores) / len(numeric_scores), 1) if numeric_scores else 0.0
    skill_gaps = db.query(models.SkillGap).filter(models.SkillGap.user_id == user.id).all()
    db.add(
        models.WeeklyReport(
            user_id=user.id,
            week_start=plan.week_start,
            completion_pct=round((completed / len(tasks)) * 100, 1) if tasks else 0.0,
            tasks_completed=completed,
            tasks_total=len(tasks),
            skills_improved=["Data Structures & Algorithms"],
            remaining_gaps=[gap.skill for gap in skill_gaps if gap.proficiency < 65][:4],
            interview_trend=[
                {
                    "id": interview.id,
                    "type": interview.interview_type,
                    "avg_score": average,
                    "scores": scores,
                    "completed_at": interview.completed_at.isoformat() if interview.completed_at else None,
                }
            ],
            narrative=(
                "You have a strong start: two preparation tasks are complete, and your latest mock interview "
                f"averaged {average}/10. Keep building your system-design depth and continue the next DSA block."
            ),
        )
    )


def main() -> None:
    password = os.getenv("DEMO_PASSWORD", "")
    if len(password) < 8:
        raise SystemExit("Set DEMO_PASSWORD to a value of at least 8 characters before seeding.")

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_default_companies(db)
        user = db.query(models.User).filter(models.User.email == DEMO_EMAIL).first()
        if not user:
            user = create_user(
                db,
                schemas.UserCreate(name="Demo Student", email=DEMO_EMAIL, password=password),
            )

        if not user.profile_data:
            user.profile_data = {
                "resume": {
                    "skills": ["Python", "SQL", "Data Structures", "React"],
                    "raw_summary": "Computer science student focused on backend engineering and placement preparation.",
                },
                "self_assessment": {"dsa": 65, "systemDesign": 42, "csFundamentals": 60, "communication": 72},
                "target_roles": ["Software Engineer"],
                "target_companies": ["Amazon", "Google"],
            }
            user.resume_text = user.profile_data["resume"]["raw_summary"]
            db.add(user)

        companies = resolve_companies(db, company_names=["Amazon", "Google"])
        if db.query(models.SkillGap).filter(models.SkillGap.user_id == user.id).count() == 0:
            for skill, proficiency, severity, reason in [
                ("System Design", 42, "critical", "Build confidence with APIs, data modeling, and scale trade-offs."),
                ("Data Structures & Algorithms", 65, "moderate", "Practice graph and dynamic-programming patterns consistently."),
                ("Communication", 72, "strong", "Keep narrating assumptions and decisions during practice."),
            ]:
                db.add(
                    models.SkillGap(
                        user_id=user.id,
                        company_id=companies[0].id if companies else None,
                        skill=skill,
                        proficiency=proficiency,
                        severity=severity,
                        reason=reason,
                    )
                )
            db.add(
                models.GapAnalysis(
                    user_id=user.id,
                    company_ids=[company.id for company in companies],
                    summary="Build system-design fundamentals while maintaining steady DSA practice.",
                    method="demo",
                )
            )

        db.flush()
        plan = _ensure_plan(db, user)
        db.flush()
        interview = _ensure_interview(db, user)
        db.flush()
        _ensure_report(db, user, plan, interview)
        db.commit()

    print(f"Demo data is ready for {DEMO_EMAIL}. Use the DEMO_PASSWORD value you supplied to sign in.")


if __name__ == "__main__":
    main()

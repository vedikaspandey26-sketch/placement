"""Context-aware AI Chat Mentor service backed by the LangGraph router."""

import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from app.agents.chat_agent import chat_graph
from app.db import models, schemas
from app.services import company_service, gap_service, interview_service, plan_service
from app.tools.youtube_tool import search_youtube_resources

logger = logging.getLogger(__name__)


def _build_context(db: Session, user: models.User) -> str:
    gap_resp = gap_service.get_gap_for_user(db, user.id)
    plan = plan_service.get_plan_for_user(db, user.id)
    plan_out = plan_service.serialize_plan(db, plan) if plan else None
    interviews = interview_service.list_interviews(db, user.id)
    profile = user.profile_data or {}
    resume = profile.get("resume") or {}

    parts = [
        f"Candidate: {user.name or 'Candidate'}",
        f"Target companies: {', '.join(gap_resp.companies) if gap_resp and gap_resp.companies else 'Not specified'}",
        f"Target roles: {json.dumps(profile.get('target_roles') or [], ensure_ascii=False)}",
        f"Profile skills: {json.dumps(resume.get('skills') or [], ensure_ascii=False)}",
        f"Profile summary: {(resume.get('raw_summary') or user.resume_text or 'Not provided')[:1200]}",
        f"Self-assessment: {json.dumps(profile.get('self_assessment') or {}, ensure_ascii=False)}",
        f"Overall readiness: {gap_resp.overall_readiness if gap_resp else 0}%",
        f"Top gaps: {json.dumps([g.model_dump() for g in (gap_resp.gaps[:4] if gap_resp else [])], ensure_ascii=False)}",
    ]
    if plan_out:
        parts.append(
            f"Current 7-day plan ({plan_out.status}): {plan_out.completion_pct}% done "
            f"({plan_out.tasks_completed}/{plan_out.tasks_total}), quiz_avg={plan_out.quiz_avg}"
        )
    if interviews:
        latest = interviews[0]
        parts.append(f"Latest mock interview ({latest.interview_type}, {latest.status}): scores={latest.scores}")
    return "\n".join(parts)


def handle_chat_message(db: Session, payload: schemas.ChatMessage) -> schemas.ChatResponse:
    user = db.query(models.User).filter(models.User.id == payload.user_id).first()
    if not user:
        raise ValueError(f"User {payload.user_id} not found")

    context = _build_context(db, user)
    state = chat_graph.invoke(
        {
            "user_id": user.id,
            "message": payload.message.strip(),
            "history": payload.history,
            "context": context,
        }
    )

    action = state.get("action", "explain_concept")
    method = state.get("method", "gemini")
    replanned = False
    suggested_actions: list[str] = list(state.get("suggested_actions") or [])
    reply = str(state.get("reply") or "")

    if action == "replan":
        plan = plan_service.get_plan_for_user(db, user.id)
        if plan:
            verify_res = plan_service.verify_plan_for_user(db, user.id, plan.id)
            replanned = verify_res.replanned
            if replanned:
                reply = (
                    f"I've adapted your 7-day plan ({verify_res.replan_reason}). "
                    f"Your updated schedule has {verify_res.plan.tasks_total} focused tasks—open /plan to review."
                )
            else:
                new_plan = plan_service.generate_plan_for_user(db, user.id)
                replanned = True
                reply = (
                    f"Your current progress was on track ({verify_res.completion_pct}%), so I generated a fresh "
                    f"7-day plan ({new_plan.tasks_total} tasks) tailored to your latest skill gaps."
                )
        else:
            new_plan = plan_service.generate_plan_for_user(db, user.id)
            replanned = True
            reply = f"I generated a new 7-day plan ({new_plan.tasks_total} tasks) for your profile. Open /plan to start."
        suggested_actions = ["Open 7-day plan", "Export to Calendar (.ics)"]

    elif action == "add_company":
        name = (state.get("company_name") or "").strip()
        desc = (state.get("company_description") or payload.message).strip()
        role = (state.get("company_role") or "Software Engineer").strip()
        if not name:
            reply = (
                "Tell me the company name and a brief job description (e.g. 'Add company Stripe: Backend Engineer with distributed systems and Go'), "
                "or add it directly on /dashboard."
            )
            suggested_actions = ["Open Dashboard", "Explain System Design"]
        else:
            company, chunks = company_service.add_company(
                db,
                schemas.CompanyCreate(name=name, role=role, description=desc),
                is_custom=True,
            )
            reply = (
                f"Added {company.name} ({company.role}) to the knowledge base ({chunks} embedded chunks). "
                "You can now recompute your skill-gap radar against it on /dashboard."
            )
            suggested_actions = ["Open Dashboard", "Recompute skill gaps"]

    elif action == "start_interview":
        itype = state.get("interview_type") or "dsa"
        interview = interview_service.start_interview(db, user.id, itype)
        first_q = (interview.transcript or [{}])[0].get("content", "")
        reply = (
            f"Started a {itype.replace('_', ' ').upper()} mock interview (session #{interview.id}).\n\n"
            f"Opening question: {first_q}\n\n"
            "Continue in /interview for full transcript & 0–10 rubric scoring."
        )
        suggested_actions = ["Open Mock Interview", "View 7-day plan"]

    resource_query = str(state.get("resource_query") or "").strip()
    resources: list[dict[str, Any]] = search_youtube_resources(resource_query) if resource_query else []

    return schemas.ChatResponse(
        reply=reply.strip(),
        suggested_actions=suggested_actions,
        resources=resources,
        replanned=replanned,
        method=method,
    )

import json
from unittest.mock import patch

import chromadb
import pytest
from chromadb.config import Settings as ChromaSettings
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.agents.planner_agent import GeneratedPlanPayload, planner_graph
from app.db import models
from app.db.database import Base, get_db
from app.main import app
from app.services import company_service


def _fake_plan_payload(prefix: str = "Plan") -> dict:
    tasks = []
    for day in range(1, 8):
        tasks.append(
            {
                "day": day,
                "title": f"{prefix} Day {day} System Design",
                "description": f"Practice distributed design topic {day}.",
                "task_type": "SystemDesign",
                "est_minutes": 40,
                "resource_query": f"system design topic {day}",
            }
        )
        tasks.append(
            {
                "day": day,
                "title": f"{prefix} Day {day} DSA Drill",
                "description": f"Solve 2 timed DSA problems for day {day}.",
                "task_type": "DSA",
                "est_minutes": 45,
                "resource_query": f"leetcode medium day {day}",
            }
        )
    quiz = [
        {
            "id": f"q{i}",
            "skill": "System Design" if i % 2 == 0 else "DSA",
            "question": f"Sample placement question number {i}?",
            "options": ["Option A", "Option B", "Option C", "Option D"],
            "correct_index": 1,
            "explanation": f"Option B is correct for question {i}.",
        }
        for i in range(1, 6)
    ]
    return {
        "summary": f"{prefix} 7-day preparation roadmap prioritizing System Design and DSA.",
        "tasks": tasks,
        "quiz": quiz,
    }


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client, session
    app.dependency_overrides.clear()
    session.close()


@pytest.fixture
def ephemeral_chroma():
    client = chromadb.Client(ChromaSettings(anonymized_telemetry=False))
    collection = client.get_or_create_collection("phase4_test", metadata={"hnsw:space": "cosine"})
    with patch("app.services.company_service.get_company_collection", return_value=collection), \
         patch("app.db.chroma_client.get_company_collection", return_value=collection):
        yield collection


def _seed_user_with_gaps(db) -> models.User:
    company_service.seed_default_companies(db)
    user = models.User(
        email="planner@example.com",
        name="Rohan Gupta",
        profile_data={
            "resume": {"skills": ["Python", "SQL", "React"], "raw_summary": "CS undergrad building web apps."},
            "self_assessment": {"dsa": 55, "systemDesign": 35, "csFundamentals": 50, "communication": 70},
            "target_companies": ["Amazon", "Google", "Microsoft"],
        },
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    db.add_all(
        [
            models.SkillGap(user_id=user.id, skill="System Design", proficiency=35, severity="critical", reason="Low self-assessment."),
            models.SkillGap(user_id=user.id, skill="Data Structures & Algorithms", proficiency=55, severity="moderate", reason="Needs harder reps."),
        ]
    )
    db.add(models.GapAnalysis(user_id=user.id, company_ids=[1, 2, 3], summary="Focus on System Design first.", method="gemini"))
    db.commit()
    return user


def _make_fake_model(payload_factory):
    class FakeModel:
        def __init__(self, model_name, **kwargs):
            self.model_name = model_name

        def generate_content(self, contents, generation_config):
            assert generation_config["response_mime_type"] == "application/json"
            payload = payload_factory(contents[0])
            return type("Resp", (), {"text": json.dumps(payload)})()

    return FakeModel


def test_langgraph_generate_and_conditional_replan():
    def factory(prompt: str):
        return _fake_plan_payload("Replanned" if "recovery" in prompt.lower() else "Initial")

    with patch("google.generativeai.configure"), \
         patch("app.services.llm_service.is_gemini_configured", return_value=True), \
         patch("app.services.llm_service.get_settings") as mock_settings, \
         patch("google.generativeai.list_models", return_value=[]), \
         patch("google.generativeai.GenerativeModel", _make_fake_model(factory)):
        mock_settings.return_value.gemini_api_key = "AIzaFakeKeyForUnitTest"
        mock_settings.return_value.gemini_model = "gemini-1.5-pro"

        gen = planner_graph.invoke(
            {
                "user_id": 1,
                "user_name": "Rohan",
                "target_companies": ["Amazon", "Google"],
                "gaps": [{"skill": "System Design", "proficiency": 35, "severity": "critical", "reason": "Gap"}],
                "action": "generate",
            }
        )
        assert gen["status"] == "active"
        assert gen["method"] == "gemini"
        assert len(gen["tasks"]) == 14
        assert len(gen["quiz_questions"]) == 5

        # On track: >= 50% completion and >= 70% quiz avg => no replan
        ok_verify = planner_graph.invoke(
            {
                "user_id": 1,
                "action": "verify",
                "current_tasks": [{"is_done": True}] * 6 + [{"is_done": False}] * 4,
                "quiz_scores": [80.0, 90.0],
                "gaps": [{"skill": "System Design", "proficiency": 35, "severity": "critical", "reason": "Gap"}],
            }
        )
        assert ok_verify["needs_replan"] is False
        assert ok_verify["completion_pct"] == 60.0
        assert ok_verify["quiz_avg"] == 85.0
        assert "tasks" not in ok_verify

        # Completion < 50% => replan node runs
        low_comp = planner_graph.invoke(
            {
                "user_id": 1,
                "action": "verify",
                "current_tasks": [{"is_done": True}] * 2 + [{"is_done": False}] * 8,
                "quiz_scores": [90.0],
                "gaps": [{"skill": "System Design", "proficiency": 35, "severity": "critical", "reason": "Gap"}],
            }
        )
        assert low_comp["needs_replan"] is True
        assert low_comp["status"] == "replanned"
        assert "below 50%" in low_comp["replan_reason"]
        assert len(low_comp["tasks"]) == 14

        # Quiz avg < 70% even when completion >= 50% => replan node runs
        low_quiz = planner_graph.invoke(
            {
                "user_id": 1,
                "action": "verify",
                "current_tasks": [{"is_done": True}] * 8 + [{"is_done": False}] * 2,
                "quiz_scores": [60.0, 65.0],
                "gaps": [{"skill": "System Design", "proficiency": 35, "severity": "critical", "reason": "Gap"}],
            }
        )
        assert low_quiz["needs_replan"] is True
        assert low_quiz["status"] == "replanned"
        assert "below 70%" in low_quiz["replan_reason"]


def test_low_readiness_system_design_plan_is_foundational_and_paced():
    payload = GeneratedPlanPayload.model_validate(_fake_plan_payload("Unrelated advanced topic"))
    state = {
        "user_id": 17,
        "overall_readiness": 42,
        "target_companies": ["Amazon"],
        "gaps": [
            {"skill": "System Design", "proficiency": 35, "severity": "critical", "reason": "Needs fundamentals."},
            {"skill": "Data Structures & Algorithms", "proficiency": 45, "severity": "moderate", "reason": "Keep practicing."},
        ],
    }

    with patch("app.agents.planner_agent.generate_structured", return_value=payload) as generate:
        result = planner_graph.invoke(state)

    assert result["method"] == "gemini"
    assert "A bad sequence" in generate.call_args.kwargs["prompt"]
    assert "Overall readiness: 42.0" in generate.call_args.kwargs["prompt"]

    tasks_by_day = {
        day: [task for task in result["tasks"] if task["day"] == day]
        for day in range(1, 8)
    }
    assert [tasks_by_day[day][0]["title"].split(":", 1)[0] for day in range(1, 8)] == [
        "Client-Server Fundamentals",
        "Scaling Basics",
        "Caching",
        "Load Balancing",
        "Rate Limiter",
        "Database Sharding",
        "Database Sharding",
    ]
    expected_foundations = [
        "Client-Server Fundamentals",
        "Scaling Basics",
        "Caching",
    ]
    for day, topic in enumerate(expected_foundations, start=1):
        day_tasks = tasks_by_day[day]
        assert len(day_tasks) <= 2
        assert all(task["task_type"] == "SystemDesign" for task in day_tasks)
        assert all(topic in task["title"] for task in day_tasks)
        assert sum(task["est_minutes"] for task in day_tasks) <= 45
    assert all("Rate Limiter" not in task["title"] for task in tasks_by_day[2])
    assert all("Database Sharding" not in task["title"] for day in range(1, 4) for task in tasks_by_day[day])


def test_dsa_plan_keeps_prerequisites_in_order():
    payload = GeneratedPlanPayload.model_validate(_fake_plan_payload("Unrelated topic"))
    state = {
        "user_id": 18,
        "overall_readiness": 55,
        "gaps": [
            {"skill": "Data Structures & Algorithms", "proficiency": 40, "severity": "moderate", "reason": "Needs practice."},
            {"skill": "System Design", "proficiency": 50, "severity": "moderate", "reason": "Keep learning."},
        ],
    }

    with patch("app.agents.planner_agent.generate_structured", return_value=payload):
        result = planner_graph.invoke(state)

    topics_by_day = {
        day: [task["title"].split(":", 1)[0] for task in result["tasks"] if task["day"] == day]
        for day in range(1, 8)
    }
    assert [topics_by_day[day][0] for day in range(1, 7)] == [
        "Arrays",
        "Strings & Hashing",
        "Two Pointers",
        "Sliding Window",
        "Recursion",
        "Trees",
    ]
    assert topics_by_day[7] == ["Graphs", "Dynamic Programming"]


def test_plan_generate_toggle_quiz_and_verify_endpoints(client, ephemeral_chroma):
    api_client, db = client
    user = _seed_user_with_gaps(db)

    def factory(prompt: str):
        return _fake_plan_payload("Adapted" if "recovery" in prompt.lower() else "Week1")

    with patch("google.generativeai.configure"), \
         patch("app.services.llm_service.is_gemini_configured", return_value=True), \
         patch("app.services.llm_service.get_settings") as mock_settings, \
         patch("google.generativeai.list_models", return_value=[]), \
         patch("google.generativeai.GenerativeModel", _make_fake_model(factory)):
        mock_settings.return_value.gemini_api_key = "AIzaFakeKeyForUnitTest"
        mock_settings.return_value.gemini_model = "gemini-1.5-pro"

        gen_resp = api_client.post("/api/plan/generate", json={"user_id": user.id})
        assert gen_resp.status_code == 200, gen_resp.text
        plan = gen_resp.json()
        assert plan["status"] == "active"
        assert len(plan["tasks"]) == 14
        assert plan["tasks_total"] == 14
        assert plan["completion_pct"] == 0.0
        assert len(plan["quiz"]) == 5
        assert all("correct_index" not in q for q in plan["quiz"])

        # Toggle 8 of 14 tasks (>= 50%)
        for task in plan["tasks"][:8]:
            t_resp = api_client.post(f"/api/plan/task/{task['id']}/toggle", json={"is_done": True})
            assert t_resp.status_code == 200
            assert t_resp.json()["is_done"] is True

        # Submit passing quiz (4/5 = 80%)
        pass_answers = [{"question_id": f"q{i}", "selected_index": 1 if i <= 4 else 0} for i in range(1, 6)]
        q_resp = api_client.post("/api/quiz/submit", json={"user_id": user.id, "plan_id": plan["id"], "answers": pass_answers})
        assert q_resp.status_code == 200, q_resp.text
        q_data = q_resp.json()
        assert q_data["score"] == 80.0
        assert q_data["correct_count"] == 4
        assert q_data["quiz_avg"] == 80.0
        assert q_data["replan_recommended"] is False

        # Verify plan stays active (not replanned)
        v_ok = api_client.post("/api/plan/verify", json={"user_id": user.id})
        assert v_ok.status_code == 200, v_ok.text
        assert v_ok.json()["needs_replan"] is False
        assert v_ok.json()["replanned"] is False

        # Submit failing quiz (score 40 => avg (80+40)/2 = 60 < 70%)
        q_fail = api_client.post("/api/quiz/submit", json={"user_id": user.id, "plan_id": plan["id"], "score": 40})
        assert q_fail.status_code == 200, q_fail.text
        assert q_fail.json()["quiz_avg"] == 60.0
        assert q_fail.json()["replan_recommended"] is True

        # Verify now triggers replan node and persists new replanned plan
        v_replan = api_client.post("/api/plan/verify", json={"user_id": user.id})
        assert v_replan.status_code == 200, v_replan.text
        vr = v_replan.json()
        assert vr["needs_replan"] is True
        assert vr["replanned"] is True
        assert vr["plan"]["status"] == "replanned"
        assert vr["plan"]["id"] != plan["id"]
        assert "below 70%" in vr["replan_reason"]

        old_plan = db.query(models.Plan).filter(models.Plan.id == plan["id"]).first()
        assert old_plan.status == "superseded"

        # GET /api/plan/{user_id} returns the newly replanned plan
        latest = api_client.get(f"/api/plan/{user.id}")
        assert latest.status_code == 200
        assert latest.json()["id"] == vr["plan"]["id"]
        assert latest.json()["status"] == "replanned"


import json
from unittest.mock import patch

import chromadb
import pytest
from chromadb.config import Settings as ChromaSettings
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import models
from app.db.database import Base, get_db
from app.main import app
from app.services import chat_service, company_service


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
    collection = client.get_or_create_collection("phase6_test", metadata={"hnsw:space": "cosine"})
    with patch("app.services.company_service.get_company_collection", return_value=collection), \
         patch("app.db.chroma_client.get_company_collection", return_value=collection):
        yield collection


def _seed_user_with_data(db) -> models.User:
    company_service.seed_default_companies(db)
    user = models.User(
        email="phase6@example.com",
        name="Meera Iyer",
        profile_data={
            "resume": {"skills": ["Python", "SQL", "React"], "raw_summary": "Final year CS student."},
            "self_assessment": {"dsa": 6, "systemDesign": 4},
            "target_companies": ["Amazon", "Google"],
        },
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    db.add_all(
        [
            models.SkillGap(user_id=user.id, skill="System Design", proficiency=42, severity="critical", reason="Low score"),
            models.SkillGap(user_id=user.id, skill="SQL & Databases", proficiency=78, severity="moderate", reason="Good base"),
        ]
    )
    db.add(models.GapAnalysis(user_id=user.id, company_ids=[1, 2], summary="Focus on System Design.", method="gemini"))

    plan = models.Plan(user_id=user.id, status="active", summary="Week 1 plan", plan_data={"method": "gemini"})
    db.add(plan)
    db.flush()
    db.add_all(
        [
            models.Task(plan_id=plan.id, day=1, title="Consistent Hashing", description="Read & sketch", task_type="SystemDesign", est_minutes=40, is_done=True),
            models.Task(plan_id=plan.id, day=2, title="BFS Shortest Path", description="Solve 2 problems", task_type="DSA", est_minutes=45, is_done=False),
        ]
    )
    db.add(
        models.MockInterview(
            user_id=user.id,
            interview_type="dsa",
            status="completed",
            transcript=[],
            scores={"correctness": 7, "communication": 8, "complexity": 6, "edge_cases": 7},
            feedback="Solid structure.",
        )
    )
    db.commit()
    return user


def test_chat_context_includes_profile_and_goals():
    user = models.User(
        id=42,
        name="Meera Iyer",
        profile_data={
            "resume": {"skills": ["Python", "SQL"], "raw_summary": "Final year CS student."},
            "self_assessment": {"dsa": 6},
            "target_roles": ["Backend Engineer"],
            "target_companies": ["Stripe"],
        },
    )
    with patch("app.services.chat_service.gap_service.get_gap_for_user", return_value=None), \
         patch("app.services.chat_service.plan_service.get_plan_for_user", return_value=None), \
         patch("app.services.chat_service.interview_service.list_interviews", return_value=[]):
        context = chat_service._build_context(None, user)

    assert "Backend Engineer" in context
    assert "Python" in context
    assert "Final year CS student." in context
    assert '"dsa": 6' in context


def test_weekly_report_calendar_and_email_preview(client, ephemeral_chroma):
    api_client, db = client
    user = _seed_user_with_data(db)

    class FakeModel:
        def __init__(self, model_name, **kwargs):
            pass

        def generate_content(self, contents, generation_config):
            payload = {
                "skills_improved": ["SQL & Databases"],
                "remaining_gaps": ["System Design"],
                "narrative": "Meera completed 50% of her weekly plan and averaged 7.0/10 in her DSA mock interview. Keep prioritizing System Design next week.",
            }
            return type("Resp", (), {"text": json.dumps(payload)})()

    with patch("google.generativeai.configure"), \
         patch("app.services.llm_service.is_gemini_configured", return_value=True), \
         patch("app.services.llm_service.get_settings") as mock_settings, \
         patch("google.generativeai.list_models", return_value=[]), \
         patch("google.generativeai.GenerativeModel", FakeModel):
        mock_settings.return_value.gemini_api_key = "AIzaFakeKeyForUnitTest"
        mock_settings.return_value.gemini_model = "gemini-1.5-pro"

        resp = api_client.post(f"/api/report/weekly/{user.id}")
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["completion_pct"] == 50.0
        assert data["tasks_completed"] == 1
        assert data["tasks_total"] == 2
        assert len(data["interview_trend"]) == 1
        assert data["interview_trend"][0]["avg_score"] == 7.0
        assert "System Design" in data["narrative"]

        ics_resp = api_client.get(f"/api/report/{user.id}/calendar.ics")
        assert ics_resp.status_code == 200
        assert "BEGIN:VCALENDAR" in ics_resp.text
        assert "Consistent Hashing" in ics_resp.text

        email_resp = api_client.post(f"/api/report/{user.id}/email-preview")
        assert email_resp.status_code == 200
        assert email_resp.json()["to"] == "phase6@example.com"
        assert "50%" in email_resp.json()["subject"]
        assert email_resp.json()["mode"] == "digest_preview"


def test_chat_router_explain_and_start_interview(client, ephemeral_chroma):
    api_client, db = client
    user = _seed_user_with_data(db)

    class FakeModel:
        def __init__(self, model_name, **kwargs):
            pass

        def generate_content(self, contents, generation_config):
            prompt = contents[0]
            if "Classify the student's message" in prompt:
                user_msg = prompt.split("MESSAGE:")[-1].lower()
                if "mock interview" in user_msg:
                    payload = {
                        "action": "start_interview",
                        "company_name": "",
                        "company_role": "Software Engineer",
                        "company_description": "",
                        "interview_type": "behavioral",
                        "concept_topic": "",
                        "resource_query": "",
                    }
                else:
                    payload = {
                        "action": "explain_concept",
                        "company_name": "",
                        "company_role": "Software Engineer",
                        "company_description": "",
                        "interview_type": "dsa",
                        "concept_topic": "Consistent Hashing",
                        "resource_query": "consistent hashing system design",
                    }
            elif "opening question" in prompt.lower():
                payload = {
                    "topic": "Behavioral Leadership",
                    "question": "Tell me about a time you resolved a technical disagreement on a project.",
                }
            else:
                payload = {
                    "reply": "Consistent hashing maps keys and nodes onto a ring so adding or removing a node only remaps a small fraction of keys.",
                    "suggested_actions": ["Open 7-day plan", "Start mock interview"],
                    "resource_query": "consistent hashing system design",
                }
            return type("Resp", (), {"text": json.dumps(payload)})()

    with patch("google.generativeai.configure"), \
         patch("app.services.llm_service.is_gemini_configured", return_value=True), \
         patch("app.services.llm_service.get_settings") as mock_settings, \
         patch("google.generativeai.list_models", return_value=[]), \
         patch("google.generativeai.GenerativeModel", FakeModel):
        mock_settings.return_value.gemini_api_key = "AIzaFakeKeyForUnitTest"
        mock_settings.return_value.gemini_model = "gemini-1.5-pro"

        c1 = api_client.post("/api/chat", json={"user_id": user.id, "message": "Explain consistent hashing"})
        assert c1.status_code == 200, c1.text
        assert "ring" in c1.json()["reply"].lower()
        assert len(c1.json()["resources"]) >= 1, f"Got response: {c1.json()}"

        c2 = api_client.post("/api/chat", json={"user_id": user.id, "message": "Start a behavioral mock interview"})
        assert c2.status_code == 200, c2.text
        assert "BEHAVIORAL" in c2.json()["reply"]
        assert db.query(models.MockInterview).filter(models.MockInterview.user_id == user.id).count() == 2

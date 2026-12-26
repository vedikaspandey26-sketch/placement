from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from unittest.mock import patch

import pytest

from fastapi import FastAPI
from app.config import Settings
from app.db import models
from app.db.database import Base, get_db
from app.main import app
from app.middleware import FixedWindowRateLimiter, RateLimitMiddleware
from app.services.llm_service import GeminiUnavailableError


def test_production_requires_a_strong_secret():
    with pytest.raises(ValueError, match="SECRET_KEY"):
        Settings(app_env="production", secret_key="change-me-in-production")

    Settings(app_env="production", secret_key="s" * 32)


def test_signup_login_and_current_user():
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
    try:
        with TestClient(app) as client:
            signup = client.post(
                "/api/auth/signup",
                json={"name": "Asha Rao", "email": "Asha@example.com", "password": "placement-pass"},
            )
            assert signup.status_code == 200, signup.text

            duplicate = client.post(
                "/api/auth/signup",
                json={"name": "Asha Rao", "email": "asha@EXAMPLE.com", "password": "placement-pass"},
            )
            assert duplicate.status_code == 400

            login = client.post(
                "/api/auth/login",
                json={"email": "ASHA@example.com", "password": "placement-pass"},
            )
            assert login.status_code == 200, login.text
            identity = client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {login.json()['access_token']}"},
            )
            assert identity.status_code == 200
            assert identity.json()["email"] == "asha@example.com"

            bad_password = client.post(
                "/api/auth/signup",
                json={"name": "Invalid", "email": "invalid@example.com", "password": "é" * 37},
            )
            assert bad_password.status_code == 422
            assert bad_password.headers.get("x-request-id")
    finally:
        app.dependency_overrides.clear()
        session.close()


def test_fixed_window_rate_limiter_limits_auth_and_resets():
    limiter = FixedWindowRateLimiter(window_seconds=10, auth_limit=2, general_limit=4)

    assert limiter.check("client-a", "/api/auth/login", now=100) == (True, 0)
    assert limiter.check("client-a", "/api/auth/login", now=101) == (True, 0)
    assert limiter.check("client-a", "/api/auth/login", now=102) == (False, 8)
    assert limiter.check("client-a", "/api/auth/login", now=110) == (True, 0)
    assert limiter.check("client-b", "/api/auth/login", now=110) == (True, 0)


def test_rate_limit_middleware_returns_retry_after():
    rate_limited_app = FastAPI()
    rate_limited_app.add_middleware(
        RateLimitMiddleware,
        window_seconds=10,
        auth_limit=2,
        general_limit=4,
    )
    rate_limited_app.get("/api/auth/login")(lambda: {"ok": True})

    with TestClient(rate_limited_app) as client:
        assert client.get("/api/auth/login").status_code == 200
        assert client.get("/api/auth/login").status_code == 200
        limited = client.get("/api/auth/login")

    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) > 0


def test_signup_onboarding_to_weekly_report_journey():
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

    def fake_compute_gap(db, user_id, company_ids=None):
        db.add(
            models.SkillGap(
                user_id=user_id,
                skill="System Design",
                proficiency=42,
                severity="critical",
                reason="Practice service boundaries and data modeling.",
            )
        )
        db.commit()
        return {
            "user_id": user_id,
            "gaps": [
                {
                    "skill": "System Design",
                    "proficiency": 42,
                    "severity": "critical",
                    "reason": "Practice service boundaries and data modeling.",
                }
            ],
            "overall_readiness": 42,
            "summary": "Build system-design fundamentals with focused practice.",
            "companies": ["Amazon"],
            "method": "test",
        }

    planner_result = {
        "method": "fallback",
        "plan_summary": "A week of focused DSA and system design practice.",
        "tasks": [
            {
                "day": 1,
                "title": "Practice graph traversal",
                "description": "Solve a BFS problem and explain complexity.",
                "task_type": "DSA",
                "est_minutes": 40,
            },
            {
                "day": 2,
                "title": "Sketch a URL shortener",
                "description": "Describe APIs, storage, and scaling decisions.",
                "task_type": "SystemDesign",
                "est_minutes": 45,
            },
        ],
    }

    try:
        with (
            TestClient(app) as client,
            patch("app.api.routes_gap.compute_gap", side_effect=fake_compute_gap),
            patch("app.services.plan_service.planner_graph.invoke", return_value=planner_result),
            patch(
                "app.services.interview_service.generate_structured",
                side_effect=GeminiUnavailableError("Gemini disabled for journey test"),
            ),
            patch(
                "app.services.report_service.generate_structured",
                side_effect=GeminiUnavailableError("Gemini disabled for journey test"),
            ),
        ):
            signup = client.post(
                "/api/auth/signup",
                json={"name": "Asha Rao", "email": "journey@example.com", "password": "placement-pass"},
            )
            assert signup.status_code == 200, signup.text
            headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}
            user_id = client.get("/api/auth/me", headers=headers).json()["id"]

            profile = client.post(
                "/api/profile/",
                headers=headers,
                json={
                    "user_id": user_id,
                    "name": "Asha Rao",
                    "resume": {
                        "skills": ["Python", "SQL"],
                        "raw_summary": "Computer science student preparing for software roles.",
                    },
                    "target_roles": ["Software Engineer"],
                    "target_companies": ["Amazon"],
                    "self_assessment": {"dsa": 65, "systemDesign": 42},
                },
            )
            assert profile.status_code == 200, profile.text

            gap = client.post("/api/gap/compute", headers=headers, json={"user_id": user_id, "company_ids": []})
            assert gap.status_code == 200, gap.text
            plan = client.post("/api/plan/generate", headers=headers, json={"user_id": user_id})
            assert plan.status_code == 200, plan.text
            task = plan.json()["tasks"][0]
            toggled = client.post(
                f"/api/plan/task/{task['id']}/toggle",
                headers=headers,
                json={"is_done": True},
            )
            assert toggled.status_code == 200, toggled.text

            interview = client.post(
                "/api/interview/start",
                headers=headers,
                json={"user_id": user_id, "type": "behavioral"},
            )
            assert interview.status_code == 200, interview.text
            scored = client.post(
                "/api/interview/end",
                headers=headers,
                json={"interview_id": interview.json()["id"]},
            )
            assert scored.status_code == 200, scored.text

            report = client.post(f"/api/report/weekly/{user_id}", headers=headers)
            assert report.status_code == 200, report.text
            report_data = report.json()
            assert report_data["tasks_completed"] == 1
            assert report_data["tasks_total"] == 2
            assert report_data["interview_trend"]
            assert report_data["remaining_gaps"] == ["System Design"]
    finally:
        app.dependency_overrides.clear()
        session.close()

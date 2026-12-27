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
from app.services import company_service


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
    """Isolated in-memory Chroma collection so tests never touch the persistent store."""
    client = chromadb.Client(ChromaSettings(anonymized_telemetry=False))
    collection = client.get_or_create_collection("phase3_test", metadata={"hnsw:space": "cosine"})
    with patch("app.services.company_service.get_company_collection", return_value=collection), \
         patch("app.db.chroma_client.get_company_collection", return_value=collection):
        yield collection


def test_seed_companies_and_custom_jd(client, ephemeral_chroma):
    _, db = client
    seeded = company_service.seed_default_companies(db)
    expected_names = {company["name"] for company in company_service.SEED_COMPANIES}
    assert len(seeded) == 20
    assert {c.name for c, _ in seeded} == expected_names
    assert ephemeral_chroma.count() == sum(n for _, n in seeded) >= 15
    stored_ids = {m["company_id"] for m in ephemeral_chroma.get(include=["metadatas"])["metadatas"] or []}
    assert len(stored_ids) == 20

    # Idempotent re-seed keeps exactly the same chunk count
    company_service.seed_default_companies(db)
    assert ephemeral_chroma.count() == sum(n for _, n in seeded)
    before = ephemeral_chroma.count()

    custom = {
        "name": "Custom Test Co",
        "role": "Backend Engineer",
        "description": "Build Java REST APIs, distributed services, and data pipelines with strong testing and ownership.",
        "requirements": {"core_skills": ["Java", "System Design", "SQL", "REST APIs"], "minimum_bar": "Production internship or project."},
        "interview_pattern": {"rounds": ["Coding screen", "System design", "Values interview"], "focus": ["Ownership", "Scale"]},
    }
    resp = client[0].post("/api/company/add-custom", json=custom)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["name"] == "Custom Test Co"
    assert data["is_custom"] is True
    assert data["chunks_stored"] >= 1
    assert ephemeral_chroma.count() > before
    saved = db.query(models.Company).filter(models.Company.name == "Custom Test Co").first()
    assert saved is not None and saved.is_custom is True

    listing = client[0].get("/api/companies")
    assert listing.status_code == 200
    assert len(listing.json()) == 21


def test_chunking_respects_overlap():
    text = " ".join(f"skill{i}" for i in range(120))
    chunks = company_service.chunk_text(text, chunk_size=200, overlap=40)
    assert len(chunks) > 1
    assert all(len(c) <= 200 for c in chunks)
    assert " ".join(text.split()) in " ".join(chunks) or chunks[0][-30:] in chunks[1]


def test_get_gap_computes_and_persists_gemini_output(client, ephemeral_chroma):
    api_client, db = client
    company_service.seed_default_companies(db)

    user = models.User(email="phase3@example.com", name="Ananya Sharma")
    db.add(user)
    db.commit()
    db.refresh(user)
    user.profile_data = {
        "resume": {
            "skills": ["Python", "Java", "React", "SQL", "Docker", "AWS", "Data Structures"],
            "raw_summary": "B.Tech CS student with full-stack projects and Atlassian internship.",
        },
        "self_assessment": {"dsa": 65, "systemDesign": 40, "csFundamentals": 55, "communication": 70},
        "leetcode": {"handle": "ananya_lc", "total_solved": 340, "available": True},
        "target_roles": ["Software Engineer", "Amazon", "Google", "Microsoft"],
    }
    db.commit()

    gemini_payload = {
        "gaps": [
            {"skill": "System Design", "proficiency": 38, "severity": "critical", "reason": "Self-assessment 40 and no large-scale architecture project."},
            {"skill": "CS Fundamentals", "proficiency": 55, "severity": "moderate", "reason": "Need deeper OS and DBMS revision for Google rounds."},
            {"skill": "Data Structures & Algorithms", "proficiency": 68, "severity": "moderate", "reason": "340 LeetCode solved but medium/hard consistency needed."},
            {"skill": "Full-Stack Engineering", "proficiency": 82, "severity": "strong", "reason": "Next.js, FastAPI, and PostgreSQL project evidence."},
            {"skill": "Communication & Leadership", "proficiency": 70, "severity": "moderate", "reason": "Prepare STAR stories for Amazon Leadership Principles."},
            {"skill": "Cloud & DevOps", "proficiency": 45, "severity": "critical", "reason": "AWS and Docker listed but no deployed production workload."},
        ],
        "summary": "Your full-stack base is strong, but System Design and Cloud depth are critical gaps across Amazon, Google, and Microsoft.",
    }

    class FakeModel:
        def __init__(self, model_name, **kwargs):
            assert model_name == "gemini-1.5-pro"

        def generate_content(self, contents, generation_config):
            assert generation_config["response_mime_type"] == "application/json"
            assert "enum" in json.dumps(generation_config["response_schema"])
            prompt = contents[0]
            assert "Ananya Sharma" in prompt
            assert "Amazon" in prompt and "Google" in prompt
            return type("Resp", (), {"text": json.dumps(gemini_payload)})()

    with patch("google.generativeai.configure"), \
         patch("app.services.llm_service.is_gemini_configured", return_value=True), \
         patch("app.services.llm_service.get_settings") as mock_settings, \
         patch("google.generativeai.list_models", return_value=[]), \
         patch("google.generativeai.GenerativeModel", FakeModel):
        mock_settings.return_value.gemini_api_key = "AIzaFakeKeyForUnitTest"
        mock_settings.return_value.gemini_model = "gemini-1.5-pro"
        resp = api_client.get(f"/api/gap/{user.id}")

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["user_id"] == user.id
    assert len(data["gaps"]) == 6
    assert {g["severity"] for g in data["gaps"]} <= {"critical", "moderate", "strong"}
    assert data["overall_readiness"] == int(sum(g["proficiency"] for g in data["gaps"]) / 6)
    assert "Initial baseline estimate" not in data["summary"]
    assert "System Design" in data["summary"]
    assert set(data["companies"]) == {"Amazon", "Google", "Microsoft"}

    rows = db.query(models.SkillGap).filter(models.SkillGap.user_id == user.id).all()
    assert len(rows) == 6
    assert {r.severity for r in rows} <= {"critical", "moderate", "strong"}
    analysis = db.query(models.GapAnalysis).filter(models.GapAnalysis.user_id == user.id).first()
    assert analysis is not None and analysis.method == "gemini"


def test_no_baseline_stub_for_user_without_profile(client, ephemeral_chroma):
    api_client, db = client
    user = models.User(email="empty@example.com", name="New Guest")
    db.add(user)
    db.commit()
    db.refresh(user)

    resp = api_client.get(f"/api/gap/{user.id}")
    assert resp.status_code == 200
    data = resp.json()
    assert data["gaps"] == []
    assert data["overall_readiness"] == 0
    assert "Initial baseline estimate" not in data["summary"]


def test_profile_target_companies_triggers_gap_computation(client, ephemeral_chroma):
    api_client, db = client
    company_service.seed_default_companies(db)

    guest_resp = api_client.post("/api/auth/guest")
    assert guest_resp.status_code == 200
    token = guest_resp.json()["access_token"]
    me_resp = api_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    user_id = me_resp.json()["id"]

    save_resp = api_client.post(
        "/api/profile/",
        json={
            "user_id": user_id,
            "name": "Priya Verma",
            "self_assessment": {"dsa": 60, "systemDesign": 35, "csFundamentals": 55, "communication": 72},
            "target_companies": ["Amazon", "Google", "Microsoft"],
        },
    )
    assert save_resp.status_code == 200, save_resp.text

    saved_user = db.query(models.User).filter(models.User.id == user_id).first()
    assert saved_user.profile_data["target_companies"] == ["Amazon", "Google", "Microsoft"]

    gemini_payload = {
        "gaps": [
            {"skill": "System Design", "proficiency": 35, "severity": "critical", "reason": "Self-assessment 35 against Amazon/Google bar."},
            {"skill": "Data Structures & Algorithms", "proficiency": 60, "severity": "moderate", "reason": "Self-assessment 60; needs harder DP/graph reps."},
            {"skill": "CS Fundamentals", "proficiency": 55, "severity": "moderate", "reason": "Needs OS and DBMS review."},
            {"skill": "Behavioral & Leadership", "proficiency": 72, "severity": "moderate", "reason": "Prepare STAR stories."},
        ],
        "summary": "System Design is the highest-impact gap for Amazon, Google, and Microsoft, followed by DSA and CS fundamentals.",
    }

    class FakeModel:
        def __init__(self, model_name, **kwargs):
            pass

        def generate_content(self, contents, generation_config):
            prompt = contents[0]
            assert "Amazon" in prompt and "Google" in prompt and "Microsoft" in prompt
            return type("Resp", (), {"text": json.dumps(gemini_payload)})()

    with patch("google.generativeai.configure"), \
         patch("app.services.llm_service.is_gemini_configured", return_value=True), \
         patch("app.services.llm_service.get_settings") as mock_settings, \
         patch("google.generativeai.list_models", return_value=[]), \
         patch("google.generativeai.GenerativeModel", FakeModel):
        mock_settings.return_value.gemini_api_key = "AIzaFakeKeyForUnitTest"
        mock_settings.return_value.gemini_model = "gemini-1.5-pro"
        gap_resp = api_client.get(f"/api/gap/{user_id}")

    assert gap_resp.status_code == 200, gap_resp.text
    data = gap_resp.json()
    assert len(data["gaps"]) == 4
    assert data["overall_readiness"] > 0
    assert set(data["companies"]) == {"Amazon", "Google", "Microsoft"}
    assert "Complete onboarding" not in data["summary"]
    assert "System Design" in data["summary"]

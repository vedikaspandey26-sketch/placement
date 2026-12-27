"""Seed the 20 default target companies into SQL + ChromaDB.

Run from the repository root:
    cd backend && source .venv/bin/activate && cd .. && python scripts/seed_companies.py
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))

from app.db.database import Base, SessionLocal, engine  # noqa: E402
from app.db import models  # noqa: E402
from app.services.company_service import (  # noqa: E402
    SEED_COMPANIES,
    count_chunks_for_company,
    seed_default_companies,
)


def main() -> None:
    assert len(SEED_COMPANIES) == 20, f"Expected 20 seed companies, found {len(SEED_COMPANIES)}"
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        results = seed_default_companies(db)
        print(f"Seeded {len(results)} companies:")
        for company, chunks in results:
            print(f"  - {company.name:<10} id={company.id:<3} chunks={count_chunks_for_company(company.id)}")

    collection_count = __import__("app.db.chroma_client", fromlist=["get_company_collection"]).get_company_collection().count()
    total_chunks = sum(count_chunks_for_company(c.id) for c, _ in results)
    expected = {c["name"] for c in SEED_COMPANIES}
    stored = {c.name for c, _ in results}
    assert expected == stored, f"Missing companies: {expected - stored}"
    assert collection_count >= len(expected), f"Chroma has only {collection_count} documents"
    print(f"ChromaDB collection now holds {collection_count} embedded chunks ({total_chunks} for seeded companies).")


if __name__ == "__main__":
    main()

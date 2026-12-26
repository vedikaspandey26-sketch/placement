import logging
from typing import Optional
import chromadb
from chromadb.config import Settings as ChromaSettings
from app.config import get_settings

logger = logging.getLogger(__name__)

_client: Optional[chromadb.ClientAPI] = None
_collection = None


def get_chroma_client() -> chromadb.ClientAPI:
    global _client
    if _client is None:
        settings = get_settings()
        try:
            if settings.chroma_host.strip():
                _client = chromadb.HttpClient(
                    host=settings.chroma_host,
                    port=settings.chroma_port,
                    ssl=settings.chroma_ssl,
                    settings=ChromaSettings(anonymized_telemetry=False),
                )
                logger.info("ChromaDB HTTP client connected to %s:%s", settings.chroma_host, settings.chroma_port)
            else:
                _client = chromadb.PersistentClient(
                    path=settings.chroma_persist_dir,
                    settings=ChromaSettings(anonymized_telemetry=False),
                )
                logger.info("ChromaDB persistent client initialized at %s", settings.chroma_persist_dir)
        except Exception as e:
            logger.warning("Falling back to in-memory ChromaDB: %s", e)
            _client = chromadb.Client(ChromaSettings(anonymized_telemetry=False))
    return _client


def get_company_collection():
    global _collection
    if _collection is None:
        client = get_chroma_client()
        settings = get_settings()
        _collection = client.get_or_create_collection(
            name=settings.chroma_collection,
            metadata={"hnsw:space": "cosine"},
        )
    return _collection

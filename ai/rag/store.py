"""The catalogue as a searchable vector index.

Embeds each listing's text once at startup and answers semantic queries, for the
case the tool's keyword filters cannot express ("something like the villa on the
bay"). NVIDIA supplies the embeddings, so no second provider and no local model.

A failure to embed is a failure, not an empty index: an empty index would make
every semantic query return nothing, which reads as "nothing matches" rather than
"the index is broken".
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from langchain_nvidia_ai_endpoints import NVIDIAEmbeddings

from ..config import Settings


def listing_text(listing: dict[str, Any]) -> str:
    """The text a listing is embedded as."""

    fields = (
        "title",
        "location",
        "neighborhood",
        "type",
        "style",
        "description",
        "amenities",
    )
    parts = []
    for f in fields:
        v = listing.get(f)
        if isinstance(v, list):
            parts.extend(str(x) for x in v)
        elif v is not None:
            parts.append(str(v))
    return " ".join(parts)


class CatalogueIndex:
    """An in-memory similarity index over the catalogue."""

    def __init__(self, settings: Settings, catalogue: list[dict[str, Any]]) -> None:
        self._settings = settings
        self._catalogue = catalogue
        self._embeddings = NVIDIAEmbeddings(model=settings.embedding_model)

    @classmethod
    def build(cls, settings: Settings, catalogue: list[dict[str, Any]]) -> "CatalogueIndex":
        """Index the catalogue at startup. The embedding call is made once here,
        not per query, and a failure stops the process."""

        index = cls(settings, catalogue)
        index._embed_all()
        return index

    def _embed_all(self) -> None:
        texts = [listing_text(l) for l in self._catalogue]
        self._vectors = self._embeddings.embed_documents(texts)

    def search(self, query: str, limit: int = 4) -> list[dict[str, Any]]:
        """Rank the catalogue by cosine similarity to the query."""

        q = self._embeddings.embed_query(query)
        scored = []
        for listing, vec in zip(self._catalogue, self._vectors):
            dot = sum(a * b for a, b in zip(q, vec))
            scored.append((dot, listing))
        scored.sort(key=lambda p: p[0], reverse=True)
        return [listing for _, listing in scored[:limit]]

    def path(self) -> Path:
        return self._settings.catalogue_path
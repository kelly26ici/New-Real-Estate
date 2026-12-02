"""The catalogue as a searchable vector index.

Embeds each listing's text once at startup and answers semantic queries, for the
case the tool's keyword filters cannot express ("something like the villa on the
bay"). NVIDIA supplies the embeddings, so no second provider and no local model.

A failure to embed is a failure, not an empty index: an empty index would make
every semantic query return nothing, which reads as "nothing matches" rather than
"the index is broken".
"""

from __future__ import annotations

from typing import Any

from langchain_nvidia_ai_endpoints import NVIDIAEmbeddings

from ..config import Settings


def listing_text(listing: dict[str, Any]) -> str:
    """The text a listing is embedded as.

    The names here must be the ones the catalogue actually carries. A field no
    listing has is dropped silently, so an index built from one answers every
    semantic query without the listing's prose and never says it did — which is
    why `tests/test_store.py` reads the catalogue and checks these names against
    it. The catalogue's prose field is `summary`; see
    `scripts/build-catalogue.mjs`, which is where the field is written.
    """

    fields = (
        "title",
        "location",
        "neighborhood",
        "type",
        "style",
        "summary",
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
        self._catalogue = catalogue
        # The key is passed for the reason `create_model` gives: `Settings` reads
        # `.env.local`, and a value loaded from a file never reaches
        # `os.environ`, so the integration's own lookup starts an unauthenticated
        # client that warns instead of failing.
        self._embeddings = NVIDIAEmbeddings(
            model=settings.embedding_model,
            api_key=settings.nvidia_api_key.get_secret_value(),
        )

    @classmethod
    def build(cls, settings: Settings, catalogue: list[dict[str, Any]]) -> CatalogueIndex:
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
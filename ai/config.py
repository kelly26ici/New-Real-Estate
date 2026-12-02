"""Server configuration, read from the environment once at startup.

`CONCIERGE_*` (the frontend's `lib/api/concierge.ts`) and `NVIDIA_*` name the same
credentials, and each is accepted: one `.env.local` boots both services without
either layer renaming the other.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlparse

from pydantic import (
    AliasChoices,
    AnyHttpUrl,
    Field,
    SecretStr,
    ValidationError,
    field_validator,
    model_validator,
)
from pydantic.networks import UrlConstraints
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

Scheme = UrlConstraints(allowed_schemes=["http", "https"])
Url = Annotated[AnyHttpUrl, Scheme]
TcpPort = Annotated[int, Field(ge=1, le=65535)]
Positive = Annotated[float, Field(gt=0)]

# Inference paths a base URL must not end in: `ChatNVIDIA` rejects them and
# appends `/chat/completions` itself.
_SUFFIXES = ("/chat/completions", "/models", "/completions", "/embeddings")


def _deployment_root(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("must be an http(s) URL")
    path = parsed.path
    for suffix in _SUFFIXES:
        if path.endswith(suffix):
            path = path[: -len(suffix)]
            break
    return f"{parsed.scheme}://{parsed.netloc}{path.rstrip('/')}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.local", extra="ignore", populate_by_name=True)

    nvidia_api_key: SecretStr = Field(
        validation_alias=AliasChoices("NVIDIA_API_KEY", "CONCIERGE_API_KEY"),
    )
    model: str = Field(
        validation_alias=AliasChoices("NVIDIA_MODEL", "CONCIERGE_MODEL"),
    )
    # Named explicitly for the reason `request_timeout` gives: `.env.example`
    # documents `NVIDIA_EMBEDDING_MODEL`, and the `EMBEDDING_MODEL` the field name
    # derives is a different variable. Without the alias the documented name is
    # accepted and dropped, so an embedding model set by hand is silently
    # replaced by this default and nothing says so.
    embedding_model: Annotated[
        str,
        Field(validation_alias=AliasChoices("NVIDIA_EMBEDDING_MODEL", "EMBEDDING_MODEL")),
    ] = "nvidia/nemotron-3.5-embed-1b"
    # Read by nothing yet: `ai/rag/store.py` ranks by embedding cosine similarity
    # and never calls a reranker, so this is the configured value for the step that
    # adds one rather than a value in use.
    rerank_model: Annotated[
        str,
        Field(validation_alias=AliasChoices("NVIDIA_RERANK_MODEL", "RERANK_MODEL")),
    ] = "nvidia/nemotron-3.5-rerank-1b"
    base_url: Annotated[Url, Field(validation_alias=AliasChoices("NVIDIA_BASE_URL", "CONCIERGE_PROVIDER_URL"))]
    port: TcpPort = 8000
    host: str = "127.0.0.1"
    catalogue_path: Path = Path("data/properties.json")
    # The env name is documented in `.env.example` and read by nothing else, so it
    # is stated explicitly rather than derived: `BaseSettings` would look for
    # `REQUEST_TIMEOUT` from the field name, and a timeout silently left at its
    # default is not an error anyone would see.
    request_timeout: Annotated[Positive, Field(validation_alias="REQUEST_TIMEOUT_SECONDS")] = 60.0
    # A session token is a signature made with this key, so it is required rather
    # than defaulted: a process that started without one and signed with a
    # published default would mint tokens anyone could forge.
    signing_key: Annotated[SecretStr, Field(validation_alias="AUTH_SIGNING_KEY")]
    # Both auth names are stated for the reason `request_timeout` gives: the
    # default `SIGNING_KEY` and `ACCOUNT_STORE_PATH` the field names derive are
    # not the names documented, and a value read under the wrong name then
    # silently defaulted is not an error anyone would see.
    account_store_path: Annotated[Path, Field(validation_alias="AUTH_STORE_PATH")] = Path(
        "data/users/users.json"
    )
    # Where the lead pipeline is kept. Named for the reason the two paths above
    # are: the documented variable is `LEADS_STORE_PATH`, which is not the name
    # the field derives, and a value read under the wrong name would silently
    # default to a different file than the one being edited.
    leads_store_path: Annotated[Path, Field(validation_alias="LEADS_STORE_PATH")] = Path(
        "data/leads/leads.json"
    )
    webauthn_rp_id: Annotated[str, Field(validation_alias="WEBAUTHN_RP_ID")] = "localhost"
    webauthn_rp_name: Annotated[str, Field(validation_alias="WEBAUTHN_RP_NAME")] = "Atlas"
    # The origins a browser may really be calling a passkey ceremony from. The
    # documented env var holds several as one comma-separated line, which
    # `normalise` splits; each is validated as a URL so a value the browser will
    # never send refuses the process instead of every sign-in.
    # `NoDecode` is what makes this a comma-separated line at all: without it the
    # env source reads a list-typed field as JSON and raises before any validator
    # can split it, so a documented comma-separated variable would never load.
    webauthn_origins: Annotated[
        list[str],
        NoDecode,
        Field(validation_alias="WEBAUTHN_ORIGINS"),
    ] = ["http://localhost:3000"]

    @field_validator("webauthn_origins")
    @classmethod
    def each_origin_is_a_url(cls, value: list[str]) -> list[str]:
        for origin in value:
            parsed = urlparse(origin)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                raise ValueError("must be an http(s) origin, such as https://atlas.example")
        return value

    @model_validator(mode="before")
    @classmethod
    def normalise(cls, data: Any) -> Any:
        """A whitespace-only value is an unset one, a base URL is a deployment root,
        and a passkey origin list is one comma-separated variable.

        `HOST=""` must mean "use the default", and an empty required value must
        fail as missing rather than start a server bound to nothing — dropping
        blank entries gives both without a special case per field.

        `NVIDIA_BASE_URL` is a deployment root because `ChatNVIDIA` rejects any URL
        ending in an inference path and appends the path itself.
        """

        if not isinstance(data, dict):
            return data
        data = {k: v.strip() if isinstance(v, str) else v for k, v in data.items()}
        data = {k: v for k, v in data.items() if not isinstance(v, str) or v}
        for key in ("NVIDIA_BASE_URL", "CONCIERGE_PROVIDER_URL", "base_url"):
            if isinstance(data.get(key), str):
                data[key] = _deployment_root(data[key])
        # An origin list is one variable rather than one per origin, because the
        # person setting them edits a single line: one RP ID is served from
        # `localhost:3000` for Next.js and `localhost:8000` for this server, and
        # an entry lost while adding a second origin is a misconfiguration no error
        # would otherwise name.
        if isinstance(data.get("WEBAUTHN_ORIGINS"), str):
            data["WEBAUTHN_ORIGINS"] = [
                origin.strip() for origin in data["WEBAUTHN_ORIGINS"].split(",") if origin.strip()
            ]
        return data


@lru_cache(maxsize=1)
def settings() -> Settings:
    """Read the environment once; a missing or malformed value raises here so the
    process refuses to start instead of failing per request."""

    # The four required fields come from the environment, not from arguments. Pyright
    # cannot see that: `ModelMetaclass` is decorated `@dataclass_transform`, so it
    # synthesises a constructor from the field annotations and demands them as keyword
    # arguments, shadowing the real `__init__` that takes `**values` and reads the
    # environment. Passing them here would abandon the environment contract, and
    # defaulting them would defeat fail-at-startup, so the one remaining path is the
    # suppression pydantic documents for exactly this case.
    return Settings()  # pyright: ignore[reportCallIssue]


ConfigError = ValidationError
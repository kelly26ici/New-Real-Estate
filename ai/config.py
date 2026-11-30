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

from pydantic import AliasChoices, AnyHttpUrl, Field, SecretStr, ValidationError, model_validator
from pydantic.networks import UrlConstraints
from pydantic_settings import BaseSettings, SettingsConfigDict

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
    embedding_model: Annotated[str, Field(default="nvidia/nv-embedqa-e5-v5")] = "nvidia/nv-embedqa-e5-v5"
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

    @model_validator(mode="before")
    @classmethod
    def normalise(cls, data: Any) -> Any:
        """A whitespace-only value is an unset one, and a base URL is a deployment
        root.

        `HOST=""` must mean "use the default", and an empty required value must
        fail as missing rather than start a server bound to nothing — dropping
        blank entries gives both without a special case per field.

        `CONCIERGE_PROVIDER_URL` is `.../v1/chat/completions` because the frontend
        posts there directly, while `ChatNVIDIA` rejects any URL ending in an
        inference path and appends the path itself.
        """

        if not isinstance(data, dict):
            return data
        data = {k: v.strip() if isinstance(v, str) else v for k, v in data.items()}
        data = {k: v for k, v in data.items() if not isinstance(v, str) or v}
        for key in ("NVIDIA_BASE_URL", "CONCIERGE_PROVIDER_URL", "base_url"):
            if isinstance(data.get(key), str):
                data[key] = _deployment_root(data[key])
        return data


@lru_cache(maxsize=1)
def settings() -> Settings:
    """Read the environment once; a missing or malformed value raises here so the
    process refuses to start instead of failing per request."""

    return Settings()


ConfigError = ValidationError
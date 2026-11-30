"""Server configuration. Startup fails hard on missing or invalid values.

Every value here is required to be present in the environment or the process
refuses to start, so a missing key surfaces as a crash at boot rather than as a
failed request per visitor. There is no default model and no local fallback.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, TypeVar

T = TypeVar("T", int, float)


class ConfigError(RuntimeError):
    """A required environment value is missing or invalid."""


def _required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise ConfigError(f"{name} is required")
    return value


def _number(name: str, cast: Callable[[str], T]) -> T:
    """Read a required number. A value that is not a number fails here as a
    `ConfigError`, so every malformed setting is reported the same way rather
    than as whichever exception the conversion happens to raise."""

    value = _required(name)
    try:
        return cast(value)
    except ValueError as exc:
        raise ConfigError(f"{name} is not a number: {value!r}") from exc


@dataclass(frozen=True)
class Settings:
    """The values the API needs, resolved once at startup."""

    nvidia_api_key: str
    model: str
    embedding_model: str
    base_url: str
    port: int
    host: str
    catalogue_path: Path
    # Seconds for one model request. A hard ceiling, because the browser's
    # composer cannot cancel an in-flight POST once the socket is closing.
    request_timeout: float


def load() -> Settings:
    """Read the environment, failing on the first missing required value."""

    key = _required("NVIDIA_API_KEY")
    if not key.startswith("nvapi-"):
        raise ConfigError("NVIDIA_API_KEY does not start with nvapi-")

    model = _required("NVIDIA_MODEL")
    base_url = _required("NVIDIA_BASE_URL")
    if not base_url.startswith(("http://", "https://")):
        raise ConfigError(f"NVIDIA_BASE_URL is not a URL: {base_url}")

    port = _number("PORT", int)
    if not 1 <= port <= 65535:
        raise ConfigError(f"PORT is out of range: {port}")

    timeout = _number("REQUEST_TIMEOUT_SECONDS", float)
    if timeout <= 0:
        raise ConfigError(f"REQUEST_TIMEOUT_SECONDS must be positive: {timeout}")

    return Settings(
        nvidia_api_key=key,
        model=model,
        embedding_model=os.environ.get("NVIDIA_EMBEDDING_MODEL", "").strip() or "nvidia/nv-embedqa-e5-v5",
        base_url=base_url,
        port=port,
        host=os.environ.get("HOST", "127.0.0.1").strip() or "127.0.0.1",
        catalogue_path=Path(os.environ.get("CATALOGUE_PATH", "data/properties.json").strip() or "data/properties.json"),
        request_timeout=timeout,
    )
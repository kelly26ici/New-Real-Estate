"""Tests for the startup configuration check.

`load` is the process's gate: every required value is read once, and a missing or
malformed one must stop the process here. The tests therefore assert on failures,
not only on the happy path — a `load` that returns a Settings built from defaults
would start a server that cannot answer anything.
"""

from __future__ import annotations

import pytest

from ai.config import ConfigError, load

VALID = {
    "NVIDIA_API_KEY": "nvapi-test-key",
    "NVIDIA_MODEL": "stepfun-ai/step-5-preview",
    "NVIDIA_BASE_URL": "https://integrate.api.nvidia.com/v1",
    "PORT": "8000",
    "REQUEST_TIMEOUT_SECONDS": "30",
}

ALL_KEYS = [
    "NVIDIA_API_KEY",
    "NVIDIA_MODEL",
    "NVIDIA_BASE_URL",
    "PORT",
    "REQUEST_TIMEOUT_SECONDS",
    "NVIDIA_EMBEDDING_MODEL",
    "HOST",
    "CATALOGUE_PATH",
]


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    for key in ALL_KEYS:
        monkeypatch.delenv(key, raising=False)
    for key, value in VALID.items():
        monkeypatch.setenv(key, value)
    return VALID


@pytest.mark.usefixtures("env")
def test_loads_the_required_values() -> None:
    settings = load()

    assert settings.nvidia_api_key == VALID["NVIDIA_API_KEY"]
    assert settings.model == VALID["NVIDIA_MODEL"]
    assert settings.base_url == VALID["NVIDIA_BASE_URL"]
    assert settings.port == 8000
    assert settings.request_timeout == 30.0


@pytest.mark.usefixtures("env")
def test_missing_required_value_fails_the_process(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ALL_KEYS:
        monkeypatch.delenv(key, raising=False)
    for key, value in VALID.items():
        monkeypatch.setenv(key, value)

    for name in ALL_KEYS[:5]:
        monkeypatch.delenv(name, raising=False)
        with pytest.raises(ConfigError, match=f"{name} is required"):
            load()
        monkeypatch.setenv(name, VALID[name])


def test_blank_required_value_fails_the_process(env: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NVIDIA_MODEL", "   ")

    with pytest.raises(ConfigError, match="NVIDIA_MODEL is required"):
        load()


def test_key_without_the_provider_prefix_is_rejected(env: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NVIDIA_API_KEY", "sk-not-an-nvidia-key")

    with pytest.raises(ConfigError, match="does not start with nvapi-"):
        load()


def test_base_url_must_be_a_url(env: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NVIDIA_BASE_URL", "integrate.api.nvidia.com/v1")

    with pytest.raises(ConfigError, match="is not a URL"):
        load()


@pytest.mark.parametrize("port", ["0", "-1", "65536", "abc", "80.5"])
def test_invalid_port_fails_the_process(env: dict[str, str], monkeypatch: pytest.MonkeyPatch, port: str) -> None:
    monkeypatch.setenv("PORT", port)

    with pytest.raises(ConfigError):
        load()


@pytest.mark.parametrize("seconds", ["0", "-5", "not-a-number"])
def test_non_positive_or_non_numeric_timeout_fails(env: dict[str, str], monkeypatch: pytest.MonkeyPatch, seconds: str) -> None:
    monkeypatch.setenv("REQUEST_TIMEOUT_SECONDS", seconds)

    with pytest.raises(ConfigError):
        load()


def test_optional_values_have_defaults(env: dict[str, str]) -> None:
    settings = load()

    assert settings.host == "127.0.0.1"
    assert settings.embedding_model == "nvidia/nv-embedqa-e5-v5"
    assert settings.catalogue_path.name == "properties.json"


def test_blank_optional_values_fall_back_to_the_default(env: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HOST", "")
    monkeypatch.setenv("NVIDIA_EMBEDDING_MODEL", "  ")

    settings = load()

    assert settings.host == "127.0.0.1"
    assert settings.embedding_model == "nvidia/nv-embedqa-e5-v5"
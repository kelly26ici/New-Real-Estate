"""Tests for the startup configuration check.

`settings` is the process's gate: every required value is read once, and a
missing or malformed one must stop the process here. The tests therefore assert
on failures, not only on the happy path — a `Settings` built from defaults would
start a server that cannot answer anything.

Each test clears the `lru_cache` first: `settings()` reads the environment once
per process, so without that the previous test's values would answer instead of
the environment this test built.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from pydantic import SecretStr

from ai.config import ConfigError, Settings, settings

VALID = {
    "NVIDIA_API_KEY": "nvapi-test-key",
    "NVIDIA_MODEL": "stepfun-ai/step-5-preview",
    "NVIDIA_BASE_URL": "https://integrate.api.nvidia.com/v1",
    "PORT": "8000",
    "REQUEST_TIMEOUT_SECONDS": "30",
    "AUTH_SIGNING_KEY": "a-signing-key-for-config-tests",
}

ALL_KEYS = [
    "NVIDIA_API_KEY",
    "NVIDIA_MODEL",
    "NVIDIA_BASE_URL",
    "PORT",
    "REQUEST_TIMEOUT_SECONDS",
    "AUTH_SIGNING_KEY",
    "AUTH_STORE_PATH",
    "NVIDIA_EMBEDDING_MODEL",
    "NVIDIA_RERANK_MODEL",
    "HOST",
    "CATALOGUE_PATH",
    "CONCIERGE_PROVIDER_URL",
    "WEBAUTHN_RP_ID",
    "WEBAUTHN_RP_NAME",
    "WEBAUTHN_ORIGINS",
]


@pytest.fixture(autouse=True)
def env(monkeypatch: pytest.MonkeyPatch) -> Iterator[dict[str, str]]:
    settings.cache_clear()
    # `Settings` reads `.env.local` as well as the environment, so without this a
    # deleted env var is still supplied from the file and a test asserting that a
    # missing value fails passes vacuously.
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    for key in ALL_KEYS:
        monkeypatch.delenv(key, raising=False)
    for key, value in VALID.items():
        monkeypatch.setenv(key, value)
    yield VALID
    settings.cache_clear()


def test_loads_the_required_values() -> None:
    settings_ = settings()

    assert settings_.nvidia_api_key == SecretStr(VALID["NVIDIA_API_KEY"])
    assert settings_.model == VALID["NVIDIA_MODEL"]
    assert str(settings_.base_url) == VALID["NVIDIA_BASE_URL"]
    assert settings_.port == 8000
    assert settings_.request_timeout == 30.0
    assert settings_.signing_key == SecretStr(VALID["AUTH_SIGNING_KEY"])


@pytest.mark.parametrize(
    "name", ["NVIDIA_API_KEY", "NVIDIA_MODEL", "NVIDIA_BASE_URL", "AUTH_SIGNING_KEY"]
)
def test_missing_required_value_fails_the_process(monkeypatch: pytest.MonkeyPatch, name: str) -> None:
    monkeypatch.delenv(name, raising=False)

    with pytest.raises(ConfigError) as raised:
        settings()

    assert name in str(raised.value)


def test_blank_required_value_fails_the_process(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NVIDIA_MODEL", "   ")

    with pytest.raises(ConfigError) as raised:
        settings()

    assert "NVIDIA_MODEL" in str(raised.value)


def test_base_url_must_be_a_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NVIDIA_BASE_URL", "integrate.api.nvidia.com/v1")

    with pytest.raises(ConfigError) as raised:
        settings()

    assert "must be an http(s) URL" in str(raised.value)


def test_concierge_vocabulary_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    """One `.env.local` boots both services. `CONCIERGE_PROVIDER_URL` is the full
    inference path the frontend posts to, so it is reduced to the root rather than
    passed through."""

    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    monkeypatch.delenv("NVIDIA_MODEL", raising=False)
    monkeypatch.delenv("NVIDIA_BASE_URL", raising=False)
    monkeypatch.setenv("CONCIERGE_API_KEY", "nvapi-concierge-key")
    monkeypatch.setenv("CONCIERGE_MODEL", "nvidia/concierge-model")
    monkeypatch.setenv("CONCIERGE_PROVIDER_URL", "https://integrate.api.nvidia.com/v1/chat/completions")

    loaded = settings()

    assert loaded.nvidia_api_key == SecretStr("nvapi-concierge-key")
    assert loaded.model == "nvidia/concierge-model"
    assert str(loaded.base_url) == "https://integrate.api.nvidia.com/v1"


def test_the_nvidia_vocabulary_wins_when_both_are_present(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CONCIERGE_MODEL", "nvidia/concierge-model")
    monkeypatch.setenv("CONCIERGE_PROVIDER_URL", "https://concierge.example.com/v1/chat/completions")

    loaded = settings()

    assert loaded.model == VALID["NVIDIA_MODEL"]
    assert str(loaded.base_url) == VALID["NVIDIA_BASE_URL"]


def test_the_key_is_never_stored_as_plain_text() -> None:
    """A `str` key is printed by every traceback and every `repr` of the settings
    object; `SecretStr` is what makes that habit stop being a leak."""

    assert isinstance(settings().nvidia_api_key, SecretStr)
    assert VALID["NVIDIA_API_KEY"] not in repr(settings())


def test_the_signing_key_is_never_stored_as_plain_text() -> None:
    """A signing key published anywhere forgeable is a signing key nobody signed:
    every session token is a signature made with it, so a leak in a traceback or a
    `repr` is a leak of the ability to mint sessions."""

    assert isinstance(settings().signing_key, SecretStr)
    assert VALID["AUTH_SIGNING_KEY"] not in repr(settings())


def test_the_account_store_defaults_to_the_data_directory() -> None:
    """Account records are data like the catalogue, so they live beside it. The
    default is stated rather than left implicit: a store path that silently
    changed would strand every account already registered."""

    assert settings().account_store_path == Path("data/users/users.json")


def test_the_account_store_path_is_configurable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUTH_STORE_PATH", "var/accounts.json")

    assert settings().account_store_path == Path("var/accounts.json")


def test_settings_is_read_once_per_process() -> None:
    assert settings() is settings()


@pytest.mark.parametrize("port", ["0", "-1", "65536", "abc", "80.5"])
def test_invalid_port_fails_the_process(monkeypatch: pytest.MonkeyPatch, port: str) -> None:
    monkeypatch.setenv("PORT", port)

    with pytest.raises(ConfigError) as raised:
        settings()

    assert ("port",) == raised.value.errors()[0]["loc"]


@pytest.mark.parametrize("seconds", ["0", "-5", "not-a-number"])
def test_non_positive_or_non_numeric_timeout_fails(monkeypatch: pytest.MonkeyPatch, seconds: str) -> None:
    monkeypatch.setenv("REQUEST_TIMEOUT_SECONDS", seconds)

    with pytest.raises(ConfigError) as raised:
        settings()

    # pydantic names the env var, which is the thing the operator edits.
    assert ("REQUEST_TIMEOUT_SECONDS",) == raised.value.errors()[0]["loc"]


def test_the_documented_env_name_is_the_one_that_is_read(monkeypatch: pytest.MonkeyPatch) -> None:
    """`.env.example` documents `REQUEST_TIMEOUT_SECONDS`, but `BaseSettings`
    derives `REQUEST_TIMEOUT` from the field name. Without the explicit alias the
    documented name is ignored and the timeout silently stays at its default."""

    monkeypatch.setenv("REQUEST_TIMEOUT_SECONDS", "45")

    assert settings().request_timeout == 45.0


def test_optional_values_have_defaults() -> None:
    loaded = settings()

    assert loaded.host == "127.0.0.1"
    assert loaded.embedding_model == "nvidia/nemotron-3.5-embed-1b"
    assert loaded.catalogue_path.name == "properties.json"


def test_blank_optional_values_fall_back_to_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HOST", "")
    monkeypatch.setenv("NVIDIA_EMBEDDING_MODEL", "  ")

    loaded = settings()

    assert loaded.host == "127.0.0.1"
    assert loaded.embedding_model == "nvidia/nemotron-3.5-embed-1b"


def test_the_embedding_model_env_var_is_read(monkeypatch: pytest.MonkeyPatch) -> None:
    """The name `.env.example` documents must reach the field.

    `embedding_model` was the one optional field without an explicit alias, so
    the documented `NVIDIA_EMBEDDING_MODEL` was accepted and dropped: a model set
    by hand was replaced by the default with no error. Asserting only the default
    below cannot see that, so this pins the value arriving at all.
    """

    monkeypatch.setenv("NVIDIA_EMBEDDING_MODEL", "nvidia/probe")

    assert settings().embedding_model == "nvidia/probe"


def test_the_embedding_default_is_not_a_retired_model() -> None:
    """The default must be a model the key can actually call. `nv-embedqa-e5-v5`
    was this default and returns 410 Gone from NVIDIA, so every deployment that
    relied on the default failed to build its index and said nothing about why."""

    assert settings().embedding_model == "nvidia/nemotron-3.5-embed-1b"


def test_the_rerank_model_env_var_is_read(monkeypatch: pytest.MonkeyPatch) -> None:
    """`rerank_model` is read by nothing yet, so a name that reached nothing would
    be invisible until the step that consumes it. The value is asserted distinct
    from the default for that reason: only a value the default does not equal
    distinguishes a variable that arrives from one that is accepted and dropped."""

    monkeypatch.setenv("NVIDIA_RERANK_MODEL", "nvidia/probe")

    assert settings().rerank_model == "nvidia/probe"


def test_the_rerank_model_defaults_to_the_nemotron_reranker() -> None:
    assert settings().rerank_model == "nvidia/nemotron-3.5-rerank-1b"


def test_the_passkey_deployment_defaults_to_localhost() -> None:
    loaded = settings()

    assert loaded.webauthn_rp_id == "localhost"
    assert loaded.webauthn_rp_name == "Atlas"
    assert loaded.webauthn_origins == ["http://localhost:3000"]


def test_the_passkey_deployment_is_configurable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("WEBAUTHN_RP_ID", "atlas.example")
    monkeypatch.setenv("WEBAUTHN_RP_NAME", "Atlas Real Estate")
    monkeypatch.setenv("WEBAUTHN_ORIGINS", "https://atlas.example, https://www.atlas.example")

    loaded = settings()

    assert loaded.webauthn_rp_id == "atlas.example"
    assert loaded.webauthn_rp_name == "Atlas Real Estate"
    assert loaded.webauthn_origins == ["https://atlas.example", "https://www.atlas.example"]


def test_a_blank_origin_is_not_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    """A trailing comma is how someone edits the line, and an empty origin in the
    list would be one the browser can never report."""

    monkeypatch.setenv("WEBAUTHN_ORIGINS", "https://atlas.example,")

    assert settings().webauthn_origins == ["https://atlas.example"]


def test_an_origin_that_is_not_a_url_fails_the_process(monkeypatch: pytest.MonkeyPatch) -> None:
    """An origin the browser will never send is a misconfiguration that would refuse
    every sign-in with an error naming a check rather than the cause."""

    monkeypatch.setenv("WEBAUTHN_ORIGINS", "localhost:3000")

    with pytest.raises(ConfigError) as raised:
        settings()

    assert "must be an http(s) origin" in str(raised.value)
"""Tests for the model the agent is built with.

`ChatNVIDIA` forwards any keyword its signature does not declare into
`model_kwargs`, where it is sent to the provider as an unknown body field and
warned about — so a typo or a removed parameter produces a model that
constructs without complaint and sends a request the caller did not intend.
The only way to see it is to construct with warnings escalated, which is what
these tests do: they assert the construction is silent, not merely that it
succeeds.

The streaming test exists because streaming on a LangChain chat model is a
call-time capability (`stream`, `astream`), not a constructor flag. Passing
`streaming=True` is exactly the kind of unknown keyword described above: it is
forwarded, warned about, and sets nothing.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from pydantic import AnyHttpUrl, SecretStr

from ai.config import Settings
from ai.models import create_model


@pytest.fixture
def settings() -> Settings:
    return Settings(
        nvidia_api_key=SecretStr("nvapi-test-key"),
        model="stepfun-ai/step-5-preview",
        embedding_model="nvidia/nemotron-3.5-embed-1b",
        base_url=AnyHttpUrl("https://integrate.api.nvidia.com/v1"),
        port=8000,
        host="127.0.0.1",
        catalogue_path=Path("data/properties.json"),
        request_timeout=30.0,
        # Nothing here touches the session tokens, but the field is required so a
        # process without a signing key fails at startup rather than signing with
        # a default. The model tests satisfy it and ignore it.
        signing_key=SecretStr("a-signing-key-for-model-tests"),
        account_store_path=Path("data/users/users.json"),
    )


def test_constructing_the_model_forwards_nothing_the_provider_did_not_declare(settings: Settings, recwarn: pytest.WarningsRecorder) -> None:
    """An unknown keyword is forwarded into `model_kwargs` and warned about, so a
    silent construction is the proof that only declared parameters were passed."""

    create_model(settings)

    forwarded = [w for w in recwarn.list if "was transferred to model_kwargs" in str(w.message)]
    assert not forwarded, f"a keyword was forwarded to the provider as an unknown field: {forwarded}"


def test_no_deprecated_keyword_is_passed(settings: Settings, recwarn: pytest.WarningsRecorder) -> None:
    """`max_tokens` still works but is deprecated in favour of
    `max_completion_tokens`; the warning is the only signal."""

    create_model(settings)

    deprecated = [w for w in recwarn.list if issubclass(w.category, DeprecationWarning)]
    assert not deprecated, f"a deprecated parameter was passed: {deprecated}"


def test_the_timeout_reaches_the_http_client(settings: Settings) -> None:
    """`timeout` is the one keyword popped from the extras and applied to the
    transport. A model that drops it can hold a request open forever, which the
    browser's composer cannot cancel."""

    model = create_model(settings)

    assert model._client.timeout == settings.request_timeout


def test_the_key_reaches_the_client(settings: Settings, recwarn: pytest.WarningsRecorder) -> None:
    """The loaded key must be given to the client, not found by it.

    `Settings` reads `.env.local`, and a value loaded from a file never reaches
    `os.environ`. The integration performs its own lookup there, finds nothing,
    and warns instead of failing — so a client built without the key starts
    unauthenticated while the service answers `/healthz` with 200. Asserting the
    warning is absent is the check that sees this, because the warning is the
    only signal the integration gives.
    """

    model = create_model(settings)
    key = model._client.api_key

    # `api_key` is `Optional`, and `None` is the exact state the warning above
    # describes, so the guard states the failure rather than reaching for a
    # `type: ignore` on the optional member access.
    assert key is not None, "the client holds no key and will call the provider unauthenticated"
    assert key.get_secret_value() == "nvapi-test-key"
    assert not [w for w in recwarn.list if "API key" in str(w.message)]


def test_the_model_streams_without_a_constructor_flag(settings: Settings) -> None:
    """Streaming is a call-time capability, so the graph's
    `astream_events(version="v3")` has a `.stream()` to delegate to even though
    no flag was set."""

    model = create_model(settings)

    assert model.max_tokens == 1024
    assert model.model == settings.model
    assert model.model_kwargs == {}
    assert callable(model.stream)
    assert callable(model.astream)
    assert callable(model.astream_events)
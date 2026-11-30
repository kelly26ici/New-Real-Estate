"""Tests for the token and password primitives.

These pin the properties an attacker would otherwise exploit, so they read as a
list of attacks: a token with the algorithm changed in its header, a token signed
with a different key, an expired token, an access token replayed at the refresh
endpoint.
"""

from __future__ import annotations

import time

import pytest

from ai.auth import (
    TokenError,
    hash_password,
    issue_access_token,
    issue_refresh_token,
    verify_access_token,
    verify_password,
    verify_refresh_token,
)
from ai.auth.tokens import _encode_segment, sign

KEY = "a-signing-key-for-tests"
OTHER_KEY = "a-different-signing-key"


def test_a_token_round_trips_to_its_claims() -> None:
    # `now` is passed so the assertion is about the claims rather than about the
    # wall clock the test happened to run at.
    token = issue_access_token("user-1", KEY, session_version=1, now=time.time())

    claims = verify_access_token(token, KEY)

    assert claims["sub"] == "user-1"
    assert claims["sv"] == 1
    assert claims["typ"] == "access"


def test_a_password_hashes_then_verifies() -> None:
    stored = hash_password("correct horse battery staple")

    assert verify_password("correct horse battery staple", stored)
    assert not verify_password("wrong", stored)


def test_the_password_is_not_in_the_stored_value() -> None:
    assert "correct horse battery staple" not in hash_password("correct horse battery staple")


def test_the_same_password_hashes_differently_each_time() -> None:
    assert hash_password("same password") != hash_password("same password")


def test_an_algorithm_swapped_for_none_is_rejected() -> None:
    """The downgrade attack: a caller rewrites the header to `alg: none` and
    drops the signature. The header must not be trusted to name the algorithm."""

    header = _encode_segment({"alg": "none", "typ": "JWT"})
    body = _encode_segment({"sub": "attacker", "sv": 1, "exp": time.time() + 60, "typ": "access"})

    with pytest.raises(TokenError, match="unsupported token algorithm"):
        verify_access_token(f"{header}.{body}.", KEY)


def test_a_token_from_another_key_is_rejected() -> None:
    token = issue_access_token("user-1", KEY, session_version=1)

    with pytest.raises(TokenError, match="bad signature"):
        verify_access_token(token, OTHER_KEY)


def test_an_expired_token_is_rejected() -> None:
    issued_at = time.time() - 10_000
    token = issue_access_token("user-1", KEY, session_version=1, now=issued_at)

    with pytest.raises(TokenError, match="token expired"):
        verify_access_token(token, KEY)


def test_an_access_token_is_not_accepted_as_a_refresh_token() -> None:
    token = issue_access_token("user-1", KEY, session_version=1)

    with pytest.raises(TokenError, match="not a refresh token"):
        verify_refresh_token(token, KEY)


def test_a_refresh_token_is_not_accepted_as_an_access_token() -> None:
    # The family is irrelevant here: this test is about the token's type.
    token = issue_refresh_token("user-1", KEY, session_version=1, family="a-family")

    with pytest.raises(TokenError, match="not an access token"):
        verify_access_token(token, KEY)


def test_a_token_with_no_session_version_is_rejected() -> None:
    """Without `sv` there is no way to revoke it, so it is not a session token."""

    token = sign({"sub": "user-1", "exp": time.time() + 60, "typ": "access"}, KEY)

    with pytest.raises(TokenError, match="no session version"):
        verify_access_token(token, KEY)


@pytest.mark.parametrize("garbage", ["", "not-a-token", "a.b", "a.b.c.d", "a.b.c"])
def test_malformed_tokens_are_rejected(garbage: str) -> None:
    with pytest.raises(TokenError):
        verify_access_token(garbage, KEY)


def test_an_unreadable_password_record_fails_loudly_rather_than_denying() -> None:
    """A corrupted record is our bug, not a wrong password. Answering "not
    verified" would tell the owner their password is wrong, for life."""

    with pytest.raises(ValueError, match="unreadable password record"):
        verify_password("any password", "not-a-record")


def test_a_password_hash_from_an_unknown_algorithm_fails_loudly() -> None:
    with pytest.raises(ValueError, match="unknown password algorithm"):
        verify_password("any password", "md5$1$2$3$c2FsdA==$ZGlnZXN0")
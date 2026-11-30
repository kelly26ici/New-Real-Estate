"""Tests for the account store.

The three behaviours that matter are the ones an attacker exercises: enumerating
which emails have accounts, replaying a rotated refresh token, and signing in with
the wrong password. Everything else is bookkeeping.
"""

from __future__ import annotations

import pytest

from ai.auth.store import AccountError, AccountStore, EmailInUse, InvalidCredentials, SessionRevoked

KEY = "a-signing-key-for-tests"
EMAIL = "buyer@example.com"
PASSWORD = "correct horse battery staple"


@pytest.fixture
def store(tmp_path):
    return AccountStore(tmp_path / "users.json", KEY)


def an_account(store: AccountStore):
    return store.register(EMAIL, PASSWORD)


def test_registration_returns_a_working_session(store: AccountStore) -> None:
    account, access, refresh = an_account(store)

    assert account.email == EMAIL
    assert store.session(access).id == account.id


def test_a_wrong_password_is_rejected(store: AccountStore) -> None:
    an_account(store)

    with pytest.raises(InvalidCredentials):
        store.authenticate(EMAIL, "the wrong password")


def test_an_unknown_email_is_the_same_error_as_a_wrong_password(store: AccountStore) -> None:
    """The difference between them is a list of who has an account."""

    an_account(store)

    with pytest.raises(InvalidCredentials) as wrong_password:
        store.authenticate(EMAIL, "the wrong password")
    with pytest.raises(InvalidCredentials) as unknown_email:
        store.authenticate("nobody@example.com", "any password at all")

    assert str(wrong_password.value) == str(unknown_email.value)


def test_email_is_case_insensitive_and_trimmed(store: AccountStore) -> None:
    an_account(store)

    account, access, _ = store.authenticate("  Buyer@Example.COM  ", PASSWORD)

    assert account.email == EMAIL
    assert store.session(access).email == EMAIL


def test_the_same_email_cannot_be_registered_twice(store: AccountStore) -> None:
    an_account(store)

    with pytest.raises(EmailInUse):
        an_account(store)


def test_no_password_is_stored_as_text(store: AccountStore, tmp_path) -> None:
    an_account(store)

    assert PASSWORD not in (tmp_path / "users.json").read_text(encoding="utf-8")


def test_a_refresh_token_rotates(store: AccountStore) -> None:
    _, access, refresh = an_account(store)

    new_access, new_refresh = store.refresh(refresh)

    assert new_refresh != refresh
    assert new_access != access
    assert store.session(new_access)


def test_replaying_a_rotated_refresh_token_revokes_the_session(store: AccountStore) -> None:
    """The token was stolen rather than replayed by a careless client, so the
    family ends and the outstanding access token stops working."""

    _, access, first_refresh = an_account(store)
    _, rotated = store.refresh(first_refresh)

    # Presenting the token the client already rotated is the replay. Presenting
    # `rotated` instead would be the client using its own current token, which
    # has never been seen before and must succeed.
    with pytest.raises(SessionRevoked):
        store.refresh(first_refresh)

    with pytest.raises(SessionRevoked):
        store.refresh(rotated)

    with pytest.raises(SessionRevoked):
        store.session(access)


def test_a_token_for_a_deleted_account_is_not_accepted(store: AccountStore) -> None:
    account, access, _ = an_account(store)
    store._write({"users": [], "refresh": []})

    with pytest.raises(AccountError, match="no longer exists"):
        store.session(access)


def test_revoking_a_family_ends_every_token_in_it(store: AccountStore) -> None:
    """Signing out must end the session on the server, not only clear the
    client's copy: a token the browser kept is a token that still works."""

    account, access, refresh = an_account(store)

    store.revoke(refresh)

    with pytest.raises(SessionRevoked):
        store.session(access)
    with pytest.raises(SessionRevoked):
        store.refresh(refresh)


def test_revoking_one_session_leaves_another_account_signed_in(store: AccountStore) -> None:
    """A session version is per account. Bumping one must not sign out everyone,
    and a token from another login must still verify."""

    _, access, first_refresh = an_account(store)
    _, other_access, _ = store.register("other@example.com", "another password entirely")

    store.revoke(first_refresh)

    with pytest.raises(SessionRevoked):
        store.session(access)
    assert store.session(other_access).id


def test_a_write_that_fails_leaves_the_previous_state(store: AccountStore, tmp_path, monkeypatch) -> None:
    """A half-written file would be a half-written account. The write goes to a
    temporary file and then replaces the real one, so a failure before the
    replace leaves the last complete state in place rather than a truncated
    file."""

    path = tmp_path / "users.json"
    _, _, refresh = an_account(store)
    before_rotation = path.read_text(encoding="utf-8")

    import os

    def dies_before_the_replace(*_: object) -> None:
        raise OSError("the process was killed before the replace")

    monkeypatch.setattr(os, "replace", dies_before_the_replace)

    with pytest.raises(OSError, match="the process was killed"):
        store.refresh(refresh)

    monkeypatch.undo()

    assert path.read_text(encoding="utf-8") == before_rotation
    assert store.authenticate(EMAIL, PASSWORD)[0].email == EMAIL
"""The one exception hierarchy for a sign-in attempt that did not succeed.

Both the tokens and the store raise from here, so a failed token is a failed
sign-in rather than an unrelated type the caller cannot catch: the store
documents its return as "the account an access token names, or `AccountError`
naming why not", and a token that fails verification is one of those reasons. A
second hierarchy standing beside it would leave `except AccountError` catching
nothing a `verify_*` call raises, and the error would travel out of the ASGI app
as an unhandled exception instead of the 401 the visitor should see.

The messages are safe to show a visitor: naming the reason a token was rejected
says nothing about whether any account exists, which is the disclosure the store
exists to prevent.
"""

from __future__ import annotations


class AccountError(Exception):
    """A sign-in attempt that did not succeed. The message is safe to show the
    visitor; it never says which of the two reasons it was."""


class InvalidCredentials(AccountError):
    """The email is unknown or the password is wrong. Both are the same error."""


class EmailInUse(AccountError):
    """The email already has an account."""


class SessionRevoked(AccountError):
    """The token family was revoked, so nothing issued under it is still valid."""


class TokenError(AccountError):
    """A token that is malformed, expired, signed with the wrong key, or issued
    under a superseded session version. Raised with the reason."""


class CredentialBusy(AccountError):
    """The passkey is already registered to an account.

    Separate from `InvalidCredentials` because it is not a failed sign-in at all:
    nothing was signed in to. Kept on `AccountError` because the route that can
    raise it already answers a failed request, and a hierarchy beside this one
    would leave `except AccountError` catching nothing it raises."""


class CredentialNotFound(AccountError):
    """The passkey is not registered to this account.

    Raised by a removal that names a credential the account does not hold, which
    is a refusal rather than a lookup failure: a caller that has proved who it is
    must be told it does not own the credential, and nothing about who does.

    A domain error rather than `KeyError`, because the message reaches a visitor.
    `str(KeyError("reason"))` is the reason wrapped in quotes, so an HTTP route
    reading one off it would hand a visitor a sentence inside quotation marks it
    never wrote — and the route would be rebuilding the message rather than
    passing it on, which is what every other refusal here avoids."""
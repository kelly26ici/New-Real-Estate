"""Account identity: passwords, sessions and tokens.

The simulation this replaces is `components/account/LoginView.tsx:52-53`, where a
sign-in reported `ok` after a `setTimeout` without contacting anything. Nothing
here falls back: an unconfigured signing key stops the process, and a token that
fails verification raises with the reason.
"""

from .passwords import hash_password, verify_password
from .tokens import (
    TokenError,
    issue_access_token,
    issue_refresh_token,
    verify_access_token,
    verify_refresh_token,
)

__all__ = [
    "TokenError",
    "hash_password",
    "issue_access_token",
    "issue_refresh_token",
    "verify_access_token",
    "verify_password",
    "verify_refresh_token",
]
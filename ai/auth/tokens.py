"""HS256 session tokens, signed with `hmac` from the standard library.

The scheme is HS256, not "unspecified" or `none`: an algorithm chosen per token by
its own header is the defect that lets a caller downgrade signing to nothing, so
the algorithm is pinned here and a token claiming anything else is rejected.

`sv` is a session version claim. One column bump revokes every token issued under
the old value, which is the only revocation that works without a token store.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from typing import Any

_ALGORITHM = "HS256"
ACCESS_TTL_SECONDS = 900
REFRESH_TTL_SECONDS = 60 * 60 * 24 * 14


class TokenError(Exception):
    """A token that is malformed, expired, signed with the wrong key, or issued
    under a superseded session version. Raised with the reason."""


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _b64url_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _encode_segment(payload: dict[str, Any]) -> str:
    return _b64url(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode())


def _sign(signing_input: str, key: str) -> str:
    return _b64url(hmac.new(key.encode(), signing_input.encode(), hashlib.sha256).digest())


def sign(payload: dict[str, Any], key: str) -> str:
    header = _encode_segment({"alg": _ALGORITHM, "typ": "JWT"})
    body = _encode_segment(payload)
    return f"{header}.{body}.{_sign(f'{header}.{body}', key)}"


def decode(token: str, key: str) -> dict[str, Any]:
    """Return a token's claims, or raise `TokenError` with the reason.

    Every rejection is named rather than folded into one message: an operator
    reading "expired" and an operator reading "bad signature" are debugging
    different things.
    """

    parts = token.split(".")
    if len(parts) != 3:
        raise TokenError("malformed token")

    header, body, signature = parts
    try:
        header_claims = json.loads(_b64url_decode(header))
    except (ValueError, UnicodeDecodeError) as exc:
        raise TokenError("malformed token header") from exc

    if header_claims.get("alg") != _ALGORITHM:
        raise TokenError(f"unsupported token algorithm: {header_claims.get('alg')!r}")

    if not hmac.compare_digest(_sign(f"{header}.{body}", key), signature):
        raise TokenError("bad signature")

    try:
        claims = json.loads(_b64url_decode(body))
    except (ValueError, UnicodeDecodeError) as exc:
        raise TokenError("malformed token claims") from exc

    if not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise TokenError("token has no subject")
    if not isinstance(claims.get("sv"), int):
        raise TokenError("token has no session version")

    now = time.time()
    expires = claims.get("exp")
    if not isinstance(expires, (int, float)) or now >= expires:
        raise TokenError("token expired")

    return claims


def issue_access_token(subject: str, key: str, session_version: int, now: float | None = None) -> str:
    issued = time.time() if now is None else now
    return sign(
        {
            "sub": subject,
            "sv": session_version,
            "iat": int(issued),
            "exp": int(issued + ACCESS_TTL_SECONDS),
            "jti": uuid.uuid4().hex,
            "typ": "access",
        },
        key,
    )


def issue_refresh_token(
    subject: str, key: str, session_version: int, family: str, now: float | None = None
) -> str:
    """Issue a refresh token. `family` names the login it came from: a token is
    single-use, and a second presentation of a rotated one is only detectable as
    a replay if the rotated tokens can be grouped."""

    issued = time.time() if now is None else now
    return sign(
        {
            "sub": subject,
            "sv": session_version,
            "exp": int(issued + REFRESH_TTL_SECONDS),
            "jti": secrets.token_hex(16),
            "family": family,
            "typ": "refresh",
        },
        key,
    )


def verify_access_token(token: str, key: str) -> dict[str, Any]:
    claims = decode(token, key)
    if claims.get("typ") != "access":
        raise TokenError("not an access token")
    return claims


def verify_refresh_token(token: str, key: str) -> dict[str, Any]:
    claims = decode(token, key)
    if claims.get("typ") != "refresh":
        raise TokenError("not a refresh token")
    return claims
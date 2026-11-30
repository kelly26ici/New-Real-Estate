"""Password hashing with `hashlib.scrypt` from the standard library.

The stored string carries its own cost parameters, so raising them later
invalidates old records when they are next used rather than silently verifying a
password with the wrong work factor.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets

N, R, P, DKLEN = 2**14, 8, 1, 32
# scrypt's memory is `128 * n * r` bytes, so these parameters need 16 MiB. It is
# stated rather than left to OpenSSL's build default: a default that differs
# between machines would reject a record this one accepted.
MAXMEM = 128 * N * R + 1024 * 1024


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P, dklen=DKLEN, maxmem=MAXMEM)
    return f"scrypt${N}${R}${P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    """Whether `password` produces the digest in `stored`.

    A record whose parameters cannot be read is our own corrupted data, so it
    raises rather than answering "not verified" — a wrong answer here is a login
    failure nobody can explain.
    """

    try:
        algorithm, n, r, p, salt, digest = stored.split("$")
        params = int(n), int(r), int(p)
    except ValueError as exc:
        raise ValueError(f"unreadable password record: {stored!r}") from exc

    if algorithm != "scrypt":
        raise ValueError(f"unknown password algorithm: {algorithm!r}")

    candidate = hashlib.scrypt(
        password.encode(),
        salt=base64.b64decode(salt),
        n=params[0],
        r=params[1],
        p=params[2],
        dklen=len(base64.b64decode(digest)),
        maxmem=128 * params[0] * params[1] + 1024 * 1024,
    )
    return hmac.compare_digest(candidate, base64.b64decode(digest))
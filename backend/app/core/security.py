from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl

from backend.app.core.config import settings
from backend.app.core.errors import UnauthorizedError


def verify_telegram_init_data(init_data: str, max_age_seconds: int = 86400) -> dict:
    if not init_data or not init_data.strip():
        raise UnauthorizedError("Missing Telegram initData")

    parsed = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = parsed.pop("hash", None)
    if not received_hash:
        raise UnauthorizedError("Missing hash in Telegram initData")

    auth_date_raw = parsed.get("auth_date")
    if not auth_date_raw:
        raise UnauthorizedError("Missing auth_date in Telegram initData")

    try:
        auth_date = int(auth_date_raw)
    except ValueError as exc:
        raise UnauthorizedError("Invalid auth_date in Telegram initData") from exc

    now_ts = int(time.time())
    if auth_date > now_ts + 60 or (now_ts - auth_date) > max_age_seconds:
        raise UnauthorizedError("Telegram initData expired")

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
    secret_key = hmac.new(
        key=b"WebAppData",
        msg=settings.bot_token.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).digest()
    computed_hash = hmac.new(
        key=secret_key,
        msg=data_check_string.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(computed_hash, received_hash):
        raise UnauthorizedError("Invalid Telegram initData signature")

    user_raw = parsed.get("user")
    user_data: dict = {}
    if user_raw:
        try:
            user_data = json.loads(user_raw)
        except json.JSONDecodeError as exc:
            raise UnauthorizedError("Invalid user payload in Telegram initData") from exc

    return {
        "auth_date": auth_date,
        "query_id": parsed.get("query_id"),
        "start_param": parsed.get("start_param"),
        "user": user_data,
    }


def verify_webhook_secret(secret_header: str | None) -> bool:
    if not secret_header:
        return False
    return hmac.compare_digest(
        secret_header.encode("utf-8"),
        settings.telegram_webhook_secret.encode("utf-8"),
    )


def issue_session_token(tg_user_id: int, ttl_seconds: int = 60 * 60 * 24 * 7) -> str:
    payload = {
        "sub": tg_user_id,
        "exp": int(time.time()) + ttl_seconds,
    }
    payload_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    ).decode("ascii").rstrip("=")
    sig = hmac.new(
        key=settings.session_secret.encode("utf-8"),
        msg=payload_b64.encode("ascii"),
        digestmod=hashlib.sha256,
    ).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{payload_b64}.{sig_b64}"


def verify_session_token(token: str) -> int:
    if not token or "." not in token:
        raise UnauthorizedError("Invalid session token")

    payload_b64, sig_b64 = token.split(".", 1)
    expected_sig = hmac.new(
        key=settings.session_secret.encode("utf-8"),
        msg=payload_b64.encode("ascii"),
        digestmod=hashlib.sha256,
    ).digest()

    padded_sig = sig_b64 + "=" * (-len(sig_b64) % 4)
    try:
        actual_sig = base64.urlsafe_b64decode(padded_sig.encode("ascii"))
    except Exception as exc:
        raise UnauthorizedError("Malformed session token signature") from exc

    if not hmac.compare_digest(expected_sig, actual_sig):
        raise UnauthorizedError("Invalid session token signature")

    padded_payload = payload_b64 + "=" * (-len(payload_b64) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(padded_payload.encode("ascii")).decode("utf-8"))
    except Exception as exc:
        raise UnauthorizedError("Malformed session token payload") from exc

    exp = payload.get("exp")
    sub = payload.get("sub")
    if not isinstance(exp, int) or not isinstance(sub, int):
        raise UnauthorizedError("Invalid session token claims")

    if int(time.time()) >= exp:
        raise UnauthorizedError("Session token expired")

    return sub
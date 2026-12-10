from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import logging
import time
from typing import Any
from urllib.parse import parse_qsl

from backend.app.core.config import settings
from backend.app.core.errors import UnauthorizedError

logger = logging.getLogger(__name__)

_CLOCK_SKEW_SECONDS = 60
_DEFAULT_INIT_DATA_MAX_AGE = 86400
_DEFAULT_SESSION_TTL = 60 * 60 * 24 * 7


def _normalize_secret(secret: str | None, *, name: str) -> bytes:
    cleaned = (secret or "").strip()
    if not cleaned:
        logger.error("Missing required cryptographic secret: %s", name)
        raise UnauthorizedError("Authentication configuration error")
    return cleaned.encode("utf-8")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _b64url_decode(value: str, *, error_message: str) -> bytes:
    cleaned = (value or "").strip()
    if not cleaned:
        raise UnauthorizedError(error_message)
    padded = cleaned + "=" * (-len(cleaned) % 4)
    try:
        return base64.urlsafe_b64decode(padded.encode("ascii"))
    except (binascii.Error, UnicodeEncodeError, ValueError) as exc:
        raise UnauthorizedError(error_message) from exc


def _parse_int_claim(raw_value: Any, *, field_name: str, error_message: str) -> int:
    if isinstance(raw_value, bool):
        raise UnauthorizedError(error_message)
    try:
        parsed = int(raw_value)
    except (TypeError, ValueError) as exc:
        raise UnauthorizedError(error_message) from exc
    if field_name == "sub" and parsed <= 0:
        raise UnauthorizedError("Invalid Telegram user id in token")
    return parsed


def verify_telegram_init_data(
    init_data: str,
    max_age_seconds: int = _DEFAULT_INIT_DATA_MAX_AGE,
) -> dict[str, Any]:
    if not isinstance(init_data, str) or not init_data.strip():
        raise UnauthorizedError("Missing Telegram initData")

    ttl = max(1, int(max_age_seconds))
    parsed = dict(parse_qsl(init_data.strip(), keep_blank_values=True))

    received_hash = (parsed.pop("hash", None) or "").strip().lower()
    if not received_hash:
        raise UnauthorizedError("Missing hash in Telegram initData")

    auth_date_raw = parsed.get("auth_date")
    if auth_date_raw is None or not str(auth_date_raw).strip():
        raise UnauthorizedError("Missing auth_date in Telegram initData")

    auth_date = _parse_int_claim(
        auth_date_raw,
        field_name="auth_date",
        error_message="Invalid auth_date in Telegram initData",
    )

    now_ts = int(time.time())
    if auth_date > now_ts + _CLOCK_SKEW_SECONDS or (now_ts - auth_date) > ttl:
        raise UnauthorizedError("Telegram initData expired")

    bot_secret = _normalize_secret(settings.bot_token, name="BOT_TOKEN")
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
    secret_key = hmac.new(
        key=b"WebAppData",
        msg=bot_secret,
        digestmod=hashlib.sha256,
    ).digest()
    computed_hash = hmac.new(
        key=secret_key,
        msg=data_check_string.encode("utf-8"),
        digestmod=hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(computed_hash, received_hash):
        raise UnauthorizedError("Invalid Telegram initData signature")

    user_data: dict[str, Any] = {}
    user_raw = parsed.get("user")
    if user_raw:
        try:
            loaded_user = json.loads(user_raw)
        except json.JSONDecodeError as exc:
            raise UnauthorizedError("Invalid user payload in Telegram initData") from exc
        if not isinstance(loaded_user, dict):
            raise UnauthorizedError("Invalid user payload structure in Telegram initData")
        user_data = loaded_user

    return {
        "auth_date": auth_date,
        "query_id": parsed.get("query_id"),
        "start_param": parsed.get("start_param"),
        "user": user_data,
    }


def verify_webhook_secret(secret_header: str | None) -> bool:
    if not secret_header or not secret_header.strip():
        return False
    expected_secret = (settings.telegram_webhook_secret or "").strip()
    if not expected_secret:
        logger.warning("TELEGRAM_WEBHOOK_SECRET is empty; rejecting webhook request")
        return False
    return hmac.compare_digest(
        secret_header.strip().encode("utf-8"),
        expected_secret.encode("utf-8"),
    )


def issue_session_token(
    tg_user_id: int,
    ttl_seconds: int = _DEFAULT_SESSION_TTL,
) -> str:
    user_id = _parse_int_claim(
        tg_user_id,
        field_name="sub",
        error_message="Invalid Telegram user id",
    )
    effective_ttl = max(1, int(ttl_seconds))
    signing_secret = _normalize_secret(settings.session_secret, name="SESSION_SECRET")

    payload = {
        "sub": user_id,
        "exp": int(time.time()) + effective_ttl,
    }
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    )
    sig = hmac.new(
        key=signing_secret,
        msg=payload_b64.encode("ascii"),
        digestmod=hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_session_token(token: str) -> int:
    if not isinstance(token, str) or "." not in token:
        raise UnauthorizedError("Invalid session token")

    parts = token.strip().split(".")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        raise UnauthorizedError("Invalid session token format")

    payload_b64, sig_b64 = parts
    signing_secret = _normalize_secret(settings.session_secret, name="SESSION_SECRET")

    expected_sig = hmac.new(
        key=signing_secret,
        msg=payload_b64.encode("ascii"),
        digestmod=hashlib.sha256,
    ).digest()
    actual_sig = _b64url_decode(sig_b64, error_message="Malformed session token signature")

    if not hmac.compare_digest(expected_sig, actual_sig):
        raise UnauthorizedError("Invalid session token signature")

    raw_payload = _b64url_decode(payload_b64, error_message="Malformed session token payload")
    try:
        payload = json.loads(raw_payload.decode("utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise UnauthorizedError("Malformed session token payload") from exc

    if not isinstance(payload, dict):
        raise UnauthorizedError("Invalid session token claims")

    exp = _parse_int_claim(
        payload.get("exp"),
        field_name="exp",
        error_message="Invalid session token expiration",
    )
    sub = _parse_int_claim(
        payload.get("sub"),
        field_name="sub",
        error_message="Invalid session token subject",
    )

    if int(time.time()) >= exp:
        raise UnauthorizedError("Session token expired")

    return sub

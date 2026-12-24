from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

import aiohttp

from backend.app.domains.scoreboard.config import (
    ScoreboardConfig,
    load_scoreboard_config,
    normalize_board_id,
)
from backend.app.domains.scoreboard.schemas import (
    BoardSettingsPayload,
    ScoreUpdatePayload,
    TimerControlPayload,
)

logger = logging.getLogger(__name__)


class ScoreboardApiError(RuntimeError):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(f"HTTP {status}: {message}")
        self.status = status
        self.message = message


class ScoreboardApiClient:
    def __init__(self, config: ScoreboardConfig | None = None) -> None:
        self._config = config or load_scoreboard_config()
        self._session: aiohttp.ClientSession | None = None
        self._lock = asyncio.Lock()

    async def _get_session(self) -> aiohttp.ClientSession:
        if self._session is not None and not self._session.closed:
            return self._session
        async with self._lock:
            if self._session is None or self._session.closed:
                timeout = aiohttp.ClientTimeout(total=self._config.timeout_sec)
                self._session = aiohttp.ClientSession(timeout=timeout)
        return self._session

    async def close(self) -> None:
        async with self._lock:
            if self._session is not None and not self._session.closed:
                await self._session.close()
            self._session = None

    async def _request_json(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        timeout_sec: float | None = None,
        retries: int = 1,
        retry_on_server_error: bool = True,
    ) -> dict[str, Any]:
        url = f"{self._config.api_base_url}{path}"
        timeout = aiohttp.ClientTimeout(total=timeout_sec or self._config.timeout_sec)

        last_exc: Exception | None = None
        for attempt in range(retries + 1):
            session = await self._get_session()
            try:
                async with session.request(method, url, json=json_body, timeout=timeout) as resp:
                    text = await resp.text()
                    if resp.status >= 400:
                        err = ScoreboardApiError(resp.status, text[:300])
                        should_retry = (
                            retry_on_server_error
                            and resp.status >= 500
                            and attempt < retries
                        )
                        if not should_retry:
                            raise err
                        last_exc = err
                    else:
                        if not text.strip():
                            return {}
                        try:
                            parsed = json.loads(text)
                        except json.JSONDecodeError:
                            return {"status": text.strip()}
                        return parsed if isinstance(parsed, dict) else {"data": parsed}
            except ScoreboardApiError:
                raise
            except (aiohttp.ClientError, TimeoutError) as exc:
                last_exc = exc
                await self.close()
                if attempt >= retries:
                    raise
            except Exception as exc:
                last_exc = exc
                raise

            logger.warning(
                "Scoreboard API %s %s failed (attempt %d/%d): %s",
                method,
                path,
                attempt + 1,
                retries + 1,
                last_exc,
            )
            await asyncio.sleep(0.25 * (attempt + 1))

        if last_exc is not None:
            raise last_exc
        raise RuntimeError(f"Scoreboard API {method} {path} failed without exception")

    async def health(self) -> dict[str, Any]:
        return await self._request_json(
            "GET",
            "/health",
            timeout_sec=self._config.health_timeout_sec,
            retries=1,
        )

    async def get_state(self, board_id: str | None = None) -> dict[str, Any]:
        bid = normalize_board_id(board_id, fallback=self._config.default_board_id)
        return await self._request_json("GET", f"/api/boards/{bid}/state", retries=2)

    async def set_score(
        self,
        board_id: str | None,
        payload: ScoreUpdatePayload,
    ) -> dict[str, Any]:
        bid = normalize_board_id(board_id, fallback=self._config.default_board_id)
        return await self._request_json(
            "POST",
            f"/api/boards/{bid}/score",
            json_body=payload.to_dict(),
            retries=1,
        )

    async def control_timer(
        self,
        board_id: str | None,
        payload: TimerControlPayload,
    ) -> dict[str, Any]:
        bid = normalize_board_id(board_id, fallback=self._config.default_board_id)
        return await self._request_json(
            "POST",
            f"/api/boards/{bid}/timer",
            json_body=payload.to_dict(),
            retries=0,
        )

    async def update_settings(
        self,
        board_id: str | None,
        payload: BoardSettingsPayload,
    ) -> dict[str, Any]:
        bid = normalize_board_id(board_id, fallback=self._config.default_board_id)
        return await self._request_json(
            "POST",
            f"/api/boards/{bid}/settings",
            json_body=payload.to_dict(),
            retries=0,
        )


_client: ScoreboardApiClient | None = None


def get_scoreboard_client() -> ScoreboardApiClient:
    global _client
    if _client is None:
        _client = ScoreboardApiClient()
    return _client


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.close()
        _client = None

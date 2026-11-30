from __future__ import annotations

import asyncio
import logging

logger = logging.getLogger(__name__)

_publish_lock = asyncio.Lock()


async def publish_scheduled_games() -> None:
    """Background task to check and publish scheduled games."""
    if _publish_lock.locked():
        logger.debug("Scheduled games publisher tick skipped: previous tick is still running")
        return

    async with _publish_lock:
        try:
            logger.debug("Scheduled games publisher tick executed (no-op)")
        except Exception:
            logger.exception("Error while executing scheduled games publisher tick")
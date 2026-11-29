import logging

logger = logging.getLogger(__name__)


async def publish_scheduled_games() -> None:
    """Background task to check and publish scheduled games."""
    logger.debug("Scheduled games publisher tick executed (no-op)")
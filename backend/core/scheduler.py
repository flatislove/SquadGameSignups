import logging
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from backend.core.config import settings

logger = logging.getLogger(__name__)


def _resolve_timezone() -> ZoneInfo | str:
    tz_name = (settings.TIMEZONE or "").strip() or "UTC"
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        logger.warning("Unknown TIMEZONE '%s', falling back to UTC", tz_name)
        return ZoneInfo("UTC")


scheduler = AsyncIOScheduler(timezone=_resolve_timezone())


def init_scheduler() -> None:
    if scheduler.running:
        return
    try:
        scheduler.start()
        logger.info("APScheduler started successfully (timezone=%s).", scheduler.timezone)
    except Exception as e:
        logger.error("Failed to start APScheduler: %s", e, exc_info=True)
        raise


def shutdown_scheduler(wait: bool = False) -> None:
    if not scheduler.running:
        return
    try:
        scheduler.shutdown(wait=wait)
        logger.info("APScheduler stopped.")
    except Exception as e:
        logger.warning("Error stopping APScheduler: %s", e)
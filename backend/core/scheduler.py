import logging
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from backend.core.config import settings
from backend.modules.publisher.tasks import (
    check_and_send_payment_reminders,
    publish_scheduled_games,
)

logger = logging.getLogger(__name__)

SCHEDULED_GAMES_JOB_ID = "publish_scheduled_games"
PAYMENT_REMINDERS_JOB_ID = "check_and_send_payment_reminders"


def _resolve_timezone() -> ZoneInfo | str:
    tz_name = (settings.TIMEZONE or "").strip() or "UTC"
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        logger.warning("Unknown TIMEZONE '%s', falling back to UTC", tz_name)
        return ZoneInfo("UTC")


scheduler = AsyncIOScheduler(timezone=_resolve_timezone())


def init_scheduler() -> None:
    if not scheduler.get_job(SCHEDULED_GAMES_JOB_ID):
        scheduler.add_job(
            publish_scheduled_games,
            trigger="interval",
            seconds=30,
            id=SCHEDULED_GAMES_JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )

    if not scheduler.get_job(PAYMENT_REMINDERS_JOB_ID):
        scheduler.add_job(
            check_and_send_payment_reminders,
            trigger="interval",
            seconds=30,
            id=PAYMENT_REMINDERS_JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )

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
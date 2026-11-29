import asyncio
import logging
from typing import Callable

logger = logging.getLogger(__name__)


class EventBus:
    def __init__(self) -> None:
        self._listeners: dict[str, list[Callable]] = {}

    def subscribe(self, event_name: str, callback: Callable) -> None:
        callbacks = self._listeners.setdefault(event_name, [])
        if callback not in callbacks:
            callbacks.append(callback)
            logger.debug("Subscribed callback to event: %s", event_name)

    async def emit(self, event_name: str, *args, **kwargs) -> None:
        callbacks = self._listeners.get(event_name)
        if not callbacks:
            return
        logger.debug("Emitting event: %s", event_name)
        for callback in list(callbacks):
            try:
                if asyncio.iscoroutinefunction(callback):
                    await callback(*args, **kwargs)
                else:
                    callback(*args, **kwargs)
            except Exception as e:
                logger.error("Error in event listener for %s: %s", event_name, e, exc_info=True)


event_bus = EventBus()
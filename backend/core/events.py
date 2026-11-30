import asyncio
import inspect
import logging
from typing import Callable

logger = logging.getLogger(__name__)


class EventBus:
    def __init__(self) -> None:
        self._listeners: dict[str, list[Callable]] = {}

    def subscribe(self, event_name: str, callback: Callable) -> None:
        if not callable(callback):
            raise TypeError("Event listener must be callable")
        callbacks = self._listeners.setdefault(event_name, [])
        if callback not in callbacks:
            callbacks.append(callback)
            logger.debug("Subscribed callback to event: %s", event_name)

    def unsubscribe(self, event_name: str, callback: Callable) -> None:
        callbacks = self._listeners.get(event_name)
        if not callbacks or callback not in callbacks:
            return
        callbacks.remove(callback)
        if not callbacks:
            self._listeners.pop(event_name, None)
        logger.debug("Unsubscribed callback from event: %s", event_name)

    def clear(self, event_name: str | None = None) -> None:
        if event_name is None:
            self._listeners.clear()
        else:
            self._listeners.pop(event_name, None)

    async def emit(self, event_name: str, *args, **kwargs) -> None:
        callbacks = self._listeners.get(event_name)
        if not callbacks:
            return
        logger.debug("Emitting event: %s", event_name)
        for callback in list(callbacks):
            try:
                result = callback(*args, **kwargs)
                if inspect.isawaitable(result):
                    await result
            except Exception as e:
                logger.error("Error in event listener for %s: %s", event_name, e, exc_info=True)


event_bus = EventBus()
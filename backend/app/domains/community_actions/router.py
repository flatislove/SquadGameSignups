from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.auth_deps import get_current_tg_user_id
from backend.app.db.session import get_db_session
from backend.app.domains.communities.service import CommunitiesService
from backend.app.domains.community_actions.schemas import (
    CommunityActionCreate,
    CommunityActionResponse,
    CommunityActionUpdate,
)
from backend.app.domains.community_actions.service import CommunityActionsService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["community-actions"])


def _get_bot(request: Request) -> Any | None:
    return getattr(request.app.state, "bot", None)


def _build_actions_service(
    session: AsyncSession,
    bot: Any | None = None,
) -> CommunityActionsService:
    return CommunityActionsService(session, bot=bot)


async def _ensure_community_access(
    session: AsyncSession,
    community_id: UUID,
    tg_user_id: int,
    bot: Any | None = None,
) -> None:
    communities_service = CommunitiesService(session, bot=bot)
    await communities_service.ensure_member(community_id, tg_user_id)


@router.get(
    "/community-actions",
    response_model=list[CommunityActionResponse],
)
async def list_community_actions(
    request: Request,
    community_id: UUID = Query(...),
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityActionResponse]:
    bot = _get_bot(request)
    await _ensure_community_access(session, community_id, tg_user_id, bot=bot)
    service = _build_actions_service(session, bot=bot)
    return await service.list_actions(community_id)


@router.get(
    "/communities/{community_id}/actions",
    response_model=list[CommunityActionResponse],
)
async def list_community_actions_by_community(
    community_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[CommunityActionResponse]:
    bot = _get_bot(request)
    await _ensure_community_access(session, community_id, tg_user_id, bot=bot)
    service = _build_actions_service(session, bot=bot)
    return await service.list_actions(community_id)


@router.post(
    "/community-actions",
    response_model=CommunityActionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_community_action(
    payload: CommunityActionCreate,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityActionResponse:
    bot = _get_bot(request)
    await _ensure_community_access(session, payload.community_id, tg_user_id, bot=bot)
    service = _build_actions_service(session, bot=bot)
    return await service.create_action(payload)


@router.patch(
    "/community-actions/{action_id}",
    response_model=CommunityActionResponse,
)
async def update_community_action(
    action_id: UUID,
    payload: CommunityActionUpdate,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> CommunityActionResponse:
    service = _build_actions_service(session, bot=_get_bot(request))
    return await service.update_action(
        action_id,
        payload,
        actor_tg_user_id=tg_user_id,
    )


@router.delete(
    "/community-actions/{action_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_community_action(
    action_id: UUID,
    request: Request,
    tg_user_id: int = Depends(get_current_tg_user_id),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    service = _build_actions_service(session, bot=_get_bot(request))
    await service.delete_action(
        action_id,
        actor_tg_user_id=tg_user_id,
    )

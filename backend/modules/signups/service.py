from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.permissions import resolve_access_context
from backend.modules.signups.repo import SignupsRepo
from backend.modules.signups.schemas import (
    GameSignupDetailsDTO,
    ParticipantDTO,
    SignupActionResponse,
    SignupRequest,
)

ACTIVE_SIGNUP_STATUSES = {"confirmed", "active", "signed_up"}
CLOSED_GAME_STATUSES = {"closed", "finished", "cancelled", "canceled", "archived"}
NON_MEMBER_STATUSES = {"left", "kicked", "banned", "nonmember"}
ADMIN_ROLES = {"owner", "admin", "administrator"}


class SignupError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class SignupsService:
    def __init__(
        self,
        repo: SignupsRepo | None = None,
        players_service: Any | None = None,
    ) -> None:
        self.repo = repo or SignupsRepo()
        self.players_service = players_service
        self._players_service_initialized = players_service is not None

    def _get_players_service(self) -> Any | None:
        if self._players_service_initialized:
            return self.players_service
        self._players_service_initialized = True
        try:
            from backend.modules.players.service import PlayersService

            self.players_service = PlayersService()
        except Exception:
            self.players_service = None
        return self.players_service

    @staticmethod
    def _is_active_signup(row: dict[str, Any]) -> bool:
        status = str(row.get("signup_status") or "confirmed").strip().lower()
        return status in ACTIVE_SIGNUP_STATUSES

    @staticmethod
    def _parse_int_id(value: Any) -> int | None:
        if value is None or isinstance(value, bool):
            return None
        text = str(value).strip()
        if not text:
            return None
        try:
            return int(text)
        except (TypeError, ValueError):
            return None

    @classmethod
    def _extract_row_telegram_id(cls, row: dict[str, Any]) -> int | None:
        player = row.get("players") if isinstance(row.get("players"), dict) else {}
        for candidate in (
            player.get("telegram_id"),
            player.get("tg_id"),
            row.get("telegram_id"),
            row.get("tg_id"),
        ):
            parsed = cls._parse_int_id(candidate)
            if parsed is not None:
                return parsed
        return None

    @classmethod
    def _extract_row_chat_id(
        cls,
        row: dict[str, Any],
        default_chat_id: int | None = None,
    ) -> int | None:
        player = row.get("players") if isinstance(row.get("players"), dict) else {}
        for candidate in (
            row.get("chat_id"),
            player.get("chat_id"),
            default_chat_id,
        ):
            parsed = cls._parse_int_id(candidate)
            if parsed is not None:
                return parsed
        return None

    @classmethod
    def _extract_participant_name(cls, row: dict[str, Any], pid: Any) -> str:
        player = row.get("players") if isinstance(row.get("players"), dict) else {}
        combined = " ".join(
            str(part).strip()
            for part in (player.get("first_name"), player.get("last_name"))
            if part and str(part).strip()
        ).strip()
        raw_username = (
            player.get("telegram_username")
            or player.get("username")
            or row.get("telegram_username")
        )
        username = str(raw_username).lstrip("@").strip() if raw_username else ""
        tg_id = cls._extract_row_telegram_id(row)

        for candidate in (
            player.get("name"),
            player.get("full_name"),
            combined,
            row.get("name"),
            row.get("full_name"),
            f"@{username}" if username else "",
            f"Игрок #{tg_id}" if tg_id is not None else "",
            f"Игрок #{pid}",
        ):
            text = str(candidate or "").strip()
            if text:
                return text
        return f"Игрок #{pid}"

    @classmethod
    def _build_participants(
        cls,
        signup_rows: list[dict[str, Any]],
        game_chat_id: int | None = None,
    ) -> list[ParticipantDTO]:
        participants: list[ParticipantDTO] = []
        supports_tg_id = "telegram_id" in getattr(ParticipantDTO, "model_fields", {})
        for row in signup_rows or []:
            if not cls._is_active_signup(row):
                continue
            pid = row.get("player_id")
            if not pid:
                continue

            row_chat = cls._extract_row_chat_id(row, default_chat_id=game_chat_id)
            if game_chat_id is not None and row_chat is not None and int(row_chat) != int(game_chat_id):
                continue

            player = row.get("players") if isinstance(row.get("players"), dict) else {}
            name = cls._extract_participant_name(row, pid)
            raw_username = player.get("telegram_username") or player.get("username")
            username = str(raw_username).lstrip("@").strip() if raw_username else None
            tg_id = cls._extract_row_telegram_id(row)

            kwargs: dict[str, Any] = {
                "player_id": str(pid),
                "full_name": name,
                "first_name": name,
                "username": username,
                "is_paid": False,
            }
            if supports_tg_id:
                kwargs["telegram_id"] = tg_id

            participants.append(ParticipantDTO(**kwargs))
        return participants

    @staticmethod
    def _ensure_game_open(game: dict[str, Any]) -> None:
        status_norm = str(game.get("status") or "").strip().lower()
        if bool(game.get("is_closed")) or status_norm in CLOSED_GAME_STATUSES:
            raise SignupError("Запись на эту игру закрыта", status_code=409)

    @classmethod
    def _extract_telegram_id(
        cls,
        user: CurrentUser | Any,
        request: SignupRequest | None = None,
        explicit_telegram_id: int | None = None,
    ) -> int | None:
        for raw_tg_id in (
            explicit_telegram_id,
            getattr(request, "telegram_id", None),
            getattr(user, "telegram_id", None),
            getattr(user, "tg_id", None),
            getattr(user, "id", None),
        ):
            parsed = cls._parse_int_id(raw_tg_id)
            if parsed is not None:
                return parsed
        return None

    @staticmethod
    def _extract_player_name(
        user: CurrentUser | Any,
        tg_id: int | None,
        request: SignupRequest | None = None,
    ) -> str:
        full_name = getattr(request, "full_name", None) or getattr(user, "full_name", None)
        first_name = getattr(request, "first_name", None) or getattr(user, "first_name", None)
        last_name = getattr(request, "last_name", None) or getattr(user, "last_name", None)
        username = getattr(request, "username", None) or getattr(user, "username", None)

        combined = " ".join(part for part in [first_name, last_name] if part).strip()
        name = str(
            full_name or combined or username or (f"Игрок #{tg_id}" if tg_id else "Игрок")
        ).strip()
        return name or "Игрок"

    @staticmethod
    def _extract_role(access_ctx: Any) -> str:
        if access_ctx is None:
            return ""
        if isinstance(access_ctx, dict):
            return str(
                access_ctx.get("role")
                or access_ctx.get("member_role")
                or access_ctx.get("group_role")
                or ""
            ).strip().lower()
        for attr in ("role", "member_role", "group_role"):
            val = getattr(access_ctx, attr, None)
            if val:
                return str(val).strip().lower()
        return ""

    @classmethod
    def _is_admin_of_group(cls, access_ctx: Any, user: CurrentUser) -> bool:
        if cls._extract_role(access_ctx) in ADMIN_ROLES:
            return True
        if isinstance(access_ctx, dict):
            if any(
                bool(access_ctx.get(k))
                for k in ("is_admin", "is_owner", "can_manage_group", "can_manage_signups")
            ):
                return True
        elif access_ctx is not None:
            if any(
                bool(getattr(access_ctx, k, False))
                for k in ("is_admin", "is_owner", "can_manage_group", "can_manage_signups")
            ):
                return True
        user_role = str(getattr(user, "role", None) or "").strip().lower()
        return user_role in ADMIN_ROLES

    @classmethod
    def _is_member_of_group(cls, access_ctx: Any, chat_id: int | None) -> bool:
        if chat_id is None:
            return True
        if access_ctx is None:
            return False

        if isinstance(access_ctx, dict):
            if "is_member" in access_ctx:
                return bool(access_ctx["is_member"])
            if "in_group" in access_ctx:
                return bool(access_ctx["in_group"])
            status = str(
                access_ctx.get("status") or access_ctx.get("member_status") or ""
            ).strip().lower()
            if status in NON_MEMBER_STATUSES:
                return False
            role = cls._extract_role(access_ctx)
            return bool(role or status or access_ctx.get("allowed") or access_ctx.get("can_view"))

        for attr in ("is_member", "in_group", "is_group_member"):
            if hasattr(access_ctx, attr):
                return bool(getattr(access_ctx, attr))

        status = str(
            getattr(access_ctx, "status", None)
            or getattr(access_ctx, "member_status", None)
            or ""
        ).strip().lower()
        if status in NON_MEMBER_STATUSES:
            return False

        role = cls._extract_role(access_ctx)
        return bool(role or status)

    async def _resolve_player(
        self,
        user: CurrentUser | Any,
        chat_id: int | None = None,
        request: SignupRequest | None = None,
        explicit_telegram_id: int | None = None,
        explicit_player_id: Any = None,
    ) -> dict[str, Any] | None:
        target_chat = self._parse_int_id(chat_id)
        raw_pid = explicit_player_id if explicit_player_id is not None else getattr(request, "player_id", None)

        if raw_pid is not None and str(raw_pid).strip() and hasattr(self.repo, "get_player_by_id"):
            try:
                by_id = await self.repo.get_player_by_id(str(raw_pid).strip())
                if isinstance(by_id, dict) and by_id.get("id"):
                    return by_id
            except Exception:
                pass

        tg_id = self._extract_telegram_id(
            user=user,
            request=request if explicit_telegram_id is None else None,
            explicit_telegram_id=explicit_telegram_id,
        )
        if tg_id is None:
            return None

        try:
            player = await self.repo.get_player_by_telegram_id(
                telegram_id=int(tg_id),
                chat_id=target_chat,
            )
            if player and player.get("id"):
                return player
        except TypeError:
            if target_chat is None:
                player = await self.repo.get_player_by_telegram_id(telegram_id=int(tg_id))
                if player and player.get("id"):
                    return player
        except (ValueError, Exception):
            pass

        return None

    async def _call_players_service_create(
        self,
        players_svc: Any,
        payload_obj: SimpleNamespace,
        user: CurrentUser | Any,
        chat_id: int | None,
    ) -> dict[str, Any] | None:
        create_fn = getattr(players_svc, "create_player", None)
        if not callable(create_fn):
            return None

        call_variants = [
            lambda: create_fn(payload_obj, user),
            lambda: create_fn(payload_obj, user=user),
            lambda: create_fn(user=user, payload=payload_obj),
            lambda: create_fn(payload=payload_obj, user=user, chat_id=chat_id),
            lambda: create_fn(payload_obj),
        ]

        last_exc: Exception | None = None
        for call in call_variants:
            try:
                created = await call()
                if isinstance(created, dict) and created.get("id"):
                    return created
            except TypeError as exc:
                last_exc = exc
                continue
            except Exception as exc:
                last_exc = exc
                break

        if last_exc is not None:
            raise SignupError(f"Ошибка создания игрока: {last_exc}", status_code=400) from last_exc
        return None

    async def _ensure_player_in_db(
        self,
        user: CurrentUser | Any,
        chat_id: int | None = None,
        request: SignupRequest | None = None,
        explicit_telegram_id: int | None = None,
        explicit_player_id: Any = None,
    ) -> dict[str, Any]:
        target_chat = self._parse_int_id(chat_id)
        existing = await self._resolve_player(
            user=user,
            chat_id=target_chat,
            request=request,
            explicit_telegram_id=explicit_telegram_id,
            explicit_player_id=explicit_player_id,
        )
        if existing and existing.get("id"):
            return existing

        tg_id = self._extract_telegram_id(
            user=user,
            request=request if explicit_telegram_id is None else None,
            explicit_telegram_id=explicit_telegram_id,
        )
        name = self._extract_player_name(user=user, tg_id=tg_id, request=request)
        raw_username = getattr(request, "username", None) or getattr(user, "username", None)
        username = str(raw_username).lstrip("@").strip() if raw_username else None
        gender = (
            str(getattr(request, "gender", None) or getattr(user, "gender", None) or "unknown")
            .strip()
            .lower()
            or "unknown"
        )

        payload_obj = SimpleNamespace(
            chat_id=target_chat,
            name=name,
            full_name=name,
            telegram_id=tg_id,
            telegram_username=username,
            username=username,
            gender=gender,
        )

        players_svc = self._get_players_service()
        if players_svc is not None:
            created = await self._call_players_service_create(
                players_svc=players_svc,
                payload_obj=payload_obj,
                user=user,
                chat_id=target_chat,
            )
            if created and created.get("id"):
                return created

        if hasattr(self.repo, "create_player"):
            try:
                created = await self.repo.create_player(
                    telegram_id=tg_id,
                    chat_id=target_chat,
                    name=name,
                    telegram_username=username,
                    gender=gender,
                )
                if isinstance(created, dict) and created.get("id"):
                    return created
            except Exception as exc:
                raise SignupError(f"Ошибка создания игрока: {exc}", status_code=400) from exc

        raise SignupError("Не удалось создать запись игрока в базе", status_code=400)

    @classmethod
    def _is_row_for_telegram_id_and_group(
        cls,
        row: dict[str, Any],
        current_telegram_id: int | None,
        target_chat_id: int | None,
        target_player_id: str | None = None,
    ) -> bool:
        if not cls._is_active_signup(row):
            return False

        if target_chat_id is not None:
            row_chat_id = cls._extract_row_chat_id(row, default_chat_id=target_chat_id)
            if row_chat_id is not None and int(row_chat_id) != int(target_chat_id):
                return False

        row_tg_id = cls._extract_row_telegram_id(row)
        if current_telegram_id is not None and row_tg_id is not None:
            return int(row_tg_id) == int(current_telegram_id)

        if target_player_id:
            row_pid = str(row.get("player_id") or "").strip()
            if row_pid and row_pid == str(target_player_id).strip():
                return True

        return False

    async def _build_details(
        self,
        game: dict[str, Any],
        current_telegram_id: int | None = None,
        effective_chat_id: int | None = None,
    ) -> GameSignupDetailsDTO:
        game_id = str(game.get("id"))
        game_chat_id = self._parse_int_id(
            effective_chat_id if effective_chat_id is not None else game.get("chat_id")
        )
        signup_rows = await self.repo.get_game_signups(game_id)
        participants = self._build_participants(signup_rows, game_chat_id=game_chat_id)
        is_signed_up = any(
            self._is_row_for_telegram_id_and_group(row, current_telegram_id, game_chat_id)
            for row in (signup_rows or [])
        )

        venue = game.get("venues") if isinstance(game.get("venues"), dict) else {}
        venue_name = game.get("venue_name") or venue.get("name")
        player_limit = int(game.get("player_limit") or game.get("spots_count") or 0)
        entry_fee = float(game.get("entry_fee") or game.get("price") or 0.0)
        date_val = game.get("date")
        title = str(
            game.get("title") or (f"Игра от {date_val}" if date_val else f"Игра #{game_id}")
        ).strip()

        return GameSignupDetailsDTO(
            id=game_id,
            chat_id=game_chat_id if game_chat_id is not None else game.get("chat_id"),
            title=title,
            date=str(date_val) if date_val is not None else None,
            start_time=str(game["start_time"]) if game.get("start_time") is not None else None,
            end_time=str(game["end_time"]) if game.get("end_time") is not None else None,
            venue_name=venue_name,
            status=str(game.get("status") or "open"),
            entry_fee=entry_fee,
            player_limit=player_limit,
            signed_up_count=len(participants),
            is_signed_up=is_signed_up,
            is_closed=bool(game.get("is_closed")),
            signups=participants,
        )

    async def get_game_details(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> GameSignupDetailsDTO:
        game = await self.repo.get_game_with_venue(str(game_id))
        if not game:
            raise SignupError("Игра не найдена", status_code=404)

        effective_chat_id = self._parse_int_id(
            chat_id if chat_id is not None else game.get("chat_id")
        )
        game_chat_id = self._parse_int_id(game.get("chat_id"))
        if (
            effective_chat_id is not None
            and game_chat_id is not None
            and effective_chat_id != game_chat_id
        ):
            raise SignupError("Игра принадлежит другой группе", status_code=404)

        await resolve_access_context(user=user, chat_id=effective_chat_id)

        current_tg_id = self._extract_telegram_id(user=user)
        player = await self._resolve_player(user=user, chat_id=effective_chat_id)
        resolved_tg_id = (
            self._parse_int_id(player.get("telegram_id")) if isinstance(player, dict) else None
        ) or current_tg_id

        return await self._build_details(
            game,
            current_telegram_id=resolved_tg_id,
            effective_chat_id=effective_chat_id,
        )

    async def signup(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
        request: SignupRequest | None = None,
    ) -> SignupActionResponse:
        game = await self.repo.get_game_with_venue(str(game_id))
        if not game:
            raise SignupError("Игра не найдена", status_code=404)

        req_chat_id = getattr(request, "chat_id", None) if request is not None else None
        effective_chat_id = self._parse_int_id(
            chat_id
            if chat_id is not None
            else (req_chat_id if req_chat_id is not None else game.get("chat_id"))
        )
        game_chat_id = self._parse_int_id(game.get("chat_id"))
        if (
            effective_chat_id is not None
            and game_chat_id is not None
            and effective_chat_id != game_chat_id
        ):
            raise SignupError("Игра принадлежит другой группе", status_code=404)

        access_ctx = await resolve_access_context(user=user, chat_id=effective_chat_id)

        if not self._is_member_of_group(access_ctx, effective_chat_id):
            raise SignupError("Игрок не состоит в группе", status_code=403)

        self._ensure_game_open(game)

        actor_tg_id = self._extract_telegram_id(user=user)
        requested_tg_id = self._parse_int_id(getattr(request, "telegram_id", None))
        requested_player_id = getattr(request, "player_id", None)

        has_explicit_target = requested_tg_id is not None or (
            requested_player_id is not None and str(requested_player_id).strip() != ""
        )
        is_adding_other = False

        if requested_tg_id is not None and actor_tg_id is not None:
            is_adding_other = int(requested_tg_id) != int(actor_tg_id)
        elif has_explicit_target and requested_tg_id is None and requested_player_id is not None:
            resolved_by_pid = await self._resolve_player(
                user=user,
                chat_id=effective_chat_id,
                request=request,
                explicit_player_id=requested_player_id,
            )
            pid_tg = (
                self._parse_int_id(resolved_by_pid.get("telegram_id"))
                if isinstance(resolved_by_pid, dict)
                else None
            )
            if pid_tg is not None and actor_tg_id is not None and int(pid_tg) != int(actor_tg_id):
                is_adding_other = True
            elif resolved_by_pid is not None and actor_tg_id is not None:
                actor_player = await self._resolve_player(user=user, chat_id=effective_chat_id)
                actor_pid = str(actor_player.get("id")) if isinstance(actor_player, dict) else None
                if actor_pid and str(resolved_by_pid.get("id")) != actor_pid:
                    is_adding_other = True

        if is_adding_other and not self._is_admin_of_group(access_ctx, user):
            raise SignupError(
                "Только администратор может записывать других игроков",
                status_code=403,
            )

        target_tg_id = requested_tg_id if is_adding_other else (requested_tg_id or actor_tg_id)
        target_player_id = requested_player_id if is_adding_other else None
        target_identity = (
            SimpleNamespace(
                id=requested_player_id or requested_tg_id,
                telegram_id=requested_tg_id,
                tg_id=requested_tg_id,
                full_name=getattr(request, "full_name", None),
                first_name=getattr(request, "first_name", None),
                last_name=getattr(request, "last_name", None),
                username=getattr(request, "username", None),
            )
            if is_adding_other
            else user
        )

        player = await self._ensure_player_in_db(
            user=target_identity,
            chat_id=effective_chat_id,
            request=request,
            explicit_telegram_id=target_tg_id,
            explicit_player_id=target_player_id,
        )
        pid = str(player["id"])
        resolved_tg_id = self._parse_int_id(player.get("telegram_id")) or target_tg_id

        current_rows = await self.repo.get_game_signups(str(game_id))
        already_in_game = any(
            self._is_row_for_telegram_id_and_group(
                row,
                resolved_tg_id,
                effective_chat_id,
                target_player_id=pid,
            )
            for row in (current_rows or [])
        )
        if already_in_game:
            msg = (
                "Этот игрок уже записан на эту игру"
                if is_adding_other
                else "Вы уже записаны на эту игру"
            )
            raise SignupError(msg, status_code=409)

        existing = await self.repo.get_signup_record(str(game_id), pid)
        if existing and self._is_active_signup(existing):
            msg = (
                "Этот игрок уже записан на эту игру"
                if is_adding_other
                else "Вы уже записаны на эту игру"
            )
            raise SignupError(msg, status_code=409)

        active_count = len(
            self._build_participants(current_rows, game_chat_id=effective_chat_id)
        )
        limit = int(game.get("player_limit") or game.get("spots_count") or 0)
        if limit > 0 and active_count >= limit:
            raise SignupError("Свободных мест на игру нет", status_code=409)

        if existing:
            await self.repo.delete_signup(str(existing["id"]))
        await self.repo.insert_signup(str(game_id), pid, signup_status="confirmed")

        actor_player = (
            await self._resolve_player(user=user, chat_id=effective_chat_id)
            if is_adding_other
            else player
        )
        actor_resolved_tg_id = (
            self._parse_int_id(actor_player.get("telegram_id"))
            if isinstance(actor_player, dict)
            else None
        ) or actor_tg_id

        details = await self._build_details(
            game,
            current_telegram_id=actor_resolved_tg_id,
            effective_chat_id=effective_chat_id,
        )
        balance_source = actor_player if isinstance(actor_player, dict) else player
        balance_val = balance_source.get("balance") if isinstance(balance_source, dict) else None
        return SignupActionResponse(
            ok=True,
            action="signup",
            game_id=str(game_id),
            is_signed_up=details.is_signed_up,
            signed_up_count=details.signed_up_count,
            player_limit=details.player_limit,
            balance=float(balance_val) if balance_val is not None else None,
            game=details,
        )

    async def cancel_signup(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
        telegram_id: int | None = None,
    ) -> SignupActionResponse:
        game = await self.repo.get_game_with_venue(str(game_id))
        if not game:
            raise SignupError("Игра не найдена", status_code=404)

        effective_chat_id = self._parse_int_id(
            chat_id if chat_id is not None else game.get("chat_id")
        )
        game_chat_id = self._parse_int_id(game.get("chat_id"))
        if (
            effective_chat_id is not None
            and game_chat_id is not None
            and effective_chat_id != game_chat_id
        ):
            raise SignupError("Игра принадлежит другой группе", status_code=404)

        await resolve_access_context(user=user, chat_id=effective_chat_id)

        self._ensure_game_open(game)

        resolved_tg_id = self._extract_telegram_id(
            user=user,
            explicit_telegram_id=telegram_id,
        )
        player = await self._resolve_player(
            user=user,
            chat_id=effective_chat_id,
            explicit_telegram_id=resolved_tg_id,
        )
        if resolved_tg_id is None and isinstance(player, dict):
            resolved_tg_id = self._parse_int_id(player.get("telegram_id"))

        if resolved_tg_id is None:
            raise SignupError("Не определён telegram_id игрока", status_code=400)

        current_rows = await self.repo.get_game_signups(str(game_id))
        matching_rows = [
            row
            for row in (current_rows or [])
            if self._is_row_for_telegram_id_and_group(row, resolved_tg_id, effective_chat_id)
        ]

        if not matching_rows:
            raise SignupError("Вы не записаны на эту игру", status_code=404)

        deleted_ids: set[str] = set()
        for row in matching_rows:
            signup_id = str(row.get("id") or "").strip()
            if signup_id and signup_id not in deleted_ids:
                await self.repo.delete_signup(signup_id)
                deleted_ids.add(signup_id)

        details = await self._build_details(
            game,
            current_telegram_id=resolved_tg_id,
            effective_chat_id=effective_chat_id,
        )
        balance_val = player.get("balance") if isinstance(player, dict) else None
        return SignupActionResponse(
            ok=True,
            action="cancel",
            game_id=str(game_id),
            is_signed_up=False,
            signed_up_count=details.signed_up_count,
            player_limit=details.player_limit,
            balance=float(balance_val) if balance_val is not None else None,
            game=details,
        )
def get_player_deposit_balance(chat_id: int | str, player_id: str) -> float:
    db = get_db()
    try:
        res = (
            db.table("player_group_deposits")
            .select("balance")
            .eq("chat_id", int(chat_id))
            .eq("player_id", str(player_id))
            .execute()
        )
        if res.data and len(res.data) > 0:
            return round(float(res.data[0].get("balance") or 0.0), 2)
    except Exception as exc:
        logger.warning(
            "Failed to get player deposit balance for chat=%s player=%s: %s",
            chat_id,
            player_id,
            exc,
        )
    return 0.0


def add_deposit_transaction(
    chat_id: int | str,
    player_id: str,
    amount: float,
    tx_type: str,
    game_id: str | None = None,
    signup_id: str | None = None,
    receipt_verification_id: str | None = None,
    notes: str | None = None,
) -> float:
    db = get_db()
    c_id = int(chat_id)
    pid = str(player_id)
    amt = round(float(amount), 2)

    existing = (
        db.table("player_group_deposits")
        .select("id, balance")
        .eq("chat_id", c_id)
        .eq("player_id", pid)
        .execute()
    )
    if existing.data and len(existing.data) > 0:
        row = existing.data[0]
        row_id = row["id"]
        prev_balance = float(row.get("balance") or 0.0)
        if amt < 0 and prev_balance + amt < -1e-9:
            raise ValueError("Insufficient deposit balance")
        new_balance = round(max(0.0, prev_balance + amt), 2)
        db.table("player_group_deposits").update({"balance": new_balance}).eq("id", row_id).execute()
    else:
        if amt < 0:
            raise ValueError("Insufficient deposit balance")
        new_balance = round(amt, 2)
        db.table("player_group_deposits").insert(
            {
                "chat_id": c_id,
                "player_id": pid,
                "balance": new_balance,
            }
        ).execute()

    tx_data: dict[str, Any] = {
        "chat_id": c_id,
        "player_id": pid,
        "amount": amt,
        "balance_after": new_balance,
        "type": tx_type,
        "notes": notes or "",
    }
    if game_id:
        tx_data["game_id"] = str(game_id)
    if signup_id:
        tx_data["signup_id"] = str(signup_id)
    if receipt_verification_id:
        tx_data["receipt_verification_id"] = str(receipt_verification_id)

    try:
        db.table("deposit_transactions").insert(tx_data).execute()
    except Exception as exc:
        logger.warning("Failed to insert deposit_transaction for chat=%s player=%s: %s", c_id, pid, exc)

    return new_balance


def process_player_deposit_charge(
    chat_id: int | str,
    player_id: str,
    game_id: str,
    signup_id: str,
    entry_fee: float,
) -> dict[str, Any]:
    fee = round(float(entry_fee or 0.0), 2)
    pid = str(player_id)
    gid = str(game_id)
    sid = str(signup_id)

    if fee <= 0.0:
        persist_player_paid(sid, "")
        bal = get_player_deposit_balance(chat_id, pid)
        return {"charged": True, "is_paid": True, "payment_status": "approved", "balance": bal}

    current_balance = get_player_deposit_balance(chat_id, pid)
    if current_balance + 1e-9 >= fee:
        new_bal = add_deposit_transaction(
            chat_id=chat_id,
            player_id=pid,
            amount=-fee,
            tx_type="game_charge",
            game_id=gid,
            signup_id=sid,
            notes=f"Автосписание за игру {gid}",
        )
        persist_player_paid(sid, "")
        return {"charged": True, "is_paid": True, "payment_status": "approved", "balance": new_bal}

    db = get_db()
    try:
        db.table("signups").update({"payment_status": "unpaid"}).eq("id", sid).execute()
    except Exception as exc:
        logger.warning("Failed to set signup %s payment_status to unpaid: %s", sid, exc)
    return {"charged": False, "is_paid": False, "payment_status": "unpaid", "balance": current_balance}


def process_receipt_auto_allocation(
    chat_id: int | str,
    player_id: str,
    amount: float,
    receipt_verification_id: str | None = None,
) -> tuple[float, list[dict[str, Any]]]:
    amt = round(float(amount or 0.0), 2)
    pid = str(player_id)
    if amt <= 0.0:
        return get_player_deposit_balance(chat_id, pid), []

    current_balance = add_deposit_transaction(
        chat_id=chat_id,
        player_id=pid,
        amount=amt,
        tx_type="deposit",
        receipt_verification_id=receipt_verification_id,
        notes="Пополнение депозита по чеку",
    )

    charged_signups: list[dict[str, Any]] = []
    db = get_db()

    try:
        games_res = (
            db.table("games")
            .select("id, entry_fee, price, status, date, start_time, created_at")
            .eq("chat_id", int(chat_id))
            .in_("status", ACTIVE_QUERY_STATUSES)
            .execute()
        )
        active_games = games_res.data or []
        if not active_games:
            return current_balance, []

        active_games.sort(
            key=lambda g: (
                str(g.get("date") or ""),
                str(g.get("start_time") or ""),
                str(g.get("created_at") or ""),
            )
        )

        game_map: dict[str, float] = {}
        ordered_game_ids: list[str] = []
        for g in active_games:
            gid = str(g["id"])
            ordered_game_ids.append(gid)
            ef = g.get("entry_fee")
            if ef is None or float(ef) <= 0:
                ef = g.get("price") or 0.0
            game_map[gid] = round(float(ef or 0.0), 2)

        signups_res = (
            db.table("signups")
            .select("*")
            .eq("player_id", pid)
            .in_("game_id", ordered_game_ids)
            .execute()
        )
        signups_by_game = {str(s.get("game_id")): s for s in (signups_res.data or []) if s.get("game_id")}

        for gid in ordered_game_ids:
            s = signups_by_game.get(gid)
            if not s:
                continue

            signup_status = str(s.get("signup_status") or "").strip().lower()
            if signup_status not in ("confirmed", "main"):
                continue

            if _is_signup_paid(s):
                continue

            fee = game_map.get(gid, 0.0)
            if fee <= 0.0:
                persist_player_paid(str(s["id"]), "")
                charged_signups.append({"signup_id": str(s["id"]), "game_id": gid, "fee": 0.0})
                continue

            bal = get_player_deposit_balance(chat_id, pid)
            if bal + 1e-9 >= fee:
                add_deposit_transaction(
                    chat_id=chat_id,
                    player_id=pid,
                    amount=-fee,
                    tx_type="game_charge",
                    game_id=gid,
                    signup_id=str(s["id"]),
                    notes=f"Автосписание за игру {gid} после пополнения депозита",
                )
                persist_player_paid(str(s["id"]), "")
                charged_signups.append({"signup_id": str(s["id"]), "game_id": gid, "fee": fee})

    except Exception as exc:
        logger.error(
            "Error in process_receipt_auto_allocation for chat=%s player=%s: %s",
            chat_id,
            pid,
            exc,
            exc_info=True,
        )

    final_balance = get_player_deposit_balance(chat_id, pid)
    return final_balance, charged_signups


def is_receipt_number_globally_used(chat_id: int | str, receipt_number: str) -> bool:
    clean_num = str(receipt_number or "").strip()
    if not clean_num:
        return False
    db = get_db()
    try:
        res = (
            db.table("receipt_verifications")
            .select("id")
            .eq("chat_id", int(chat_id))
            .eq("receipt_number", clean_num)
            .execute()
        )
        if res.data and len(res.data) > 0:
            return True
    except Exception as exc:
        logger.warning("Failed to check global receipt number uniqueness: %s", exc)
    return False
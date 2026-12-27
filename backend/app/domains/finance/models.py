from __future__ import annotations

from datetime import datetime
from decimal import Decimal
import enum
import uuid

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM as PG_ENUM
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.db.session import Base


class ReceiptStatus(str, enum.Enum):
    PENDING = "pending"
    VERIFIED = "verified"
    REJECTED = "rejected"


class DepositTxnType(str, enum.Enum):
    DEPOSIT = "deposit"
    GAME_CHARGE = "game_charge"
    REFUND_DEPOSIT = "refund_deposit"
    REFUND_CASH = "refund_cash"
    ADJUSTMENT = "adjustment"


class DepositTxnStatus(str, enum.Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


receipt_status_enum = PG_ENUM(
    ReceiptStatus.PENDING.value,
    ReceiptStatus.VERIFIED.value,
    ReceiptStatus.REJECTED.value,
    name="receipt_status",
    schema="public",
    create_type=False,
)

deposit_txn_type_enum = PG_ENUM(
    DepositTxnType.DEPOSIT.value,
    DepositTxnType.GAME_CHARGE.value,
    DepositTxnType.REFUND_DEPOSIT.value,
    DepositTxnType.REFUND_CASH.value,
    DepositTxnType.ADJUSTMENT.value,
    name="deposit_txn_type",
    schema="public",
    create_type=False,
)

deposit_txn_status_enum = PG_ENUM(
    DepositTxnStatus.PENDING.value,
    DepositTxnStatus.APPROVED.value,
    DepositTxnStatus.REJECTED.value,
    name="deposit_txn_status",
    schema="public",
    create_type=False,
)


def _utc_now_expr():
    return text("timezone('utc'::text, now())")


class PaymentReceipt(Base):
    __tablename__ = "payment_receipts"
    __table_args__ = (
        Index("ix_payment_receipts_game_status_created", "game_id", "status", "created_at"),
        Index("ix_payment_receipts_community_status", "community_id", "status", "created_at"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    game_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("games.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )

    receipt_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(128), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    file_sha256: Mapped[str] = mapped_column(String(64), index=True, nullable=False)

    expected_recipient: Mapped[str | None] = mapped_column(String(256), nullable=True)
    detected_recipient: Mapped[str | None] = mapped_column(String(256), nullable=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[str] = mapped_column(
        receipt_status_enum,
        default=ReceiptStatus.PENDING.value,
        server_default=text(f"'{ReceiptStatus.PENDING.value}'"),
        index=True,
        nullable=False,
    )
    rejection_reason: Mapped[str | None] = mapped_column(String(256), nullable=True)

    receipt_local_time: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        nullable=False,
    )


class PlayerGroupDeposit(Base):
    __tablename__ = "player_group_deposits"
    __table_args__ = (
        UniqueConstraint(
            "community_id",
            "player_id",
            name="uq_player_group_deposits_community_player",
        ),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    player_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("players.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    balance: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        default=Decimal("0.00"),
        server_default=text("0"),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        nullable=False,
    )


class DepositTransaction(Base):
    __tablename__ = "deposit_transactions"
    __table_args__ = (
        Index("ix_deposit_transactions_community_player", "community_id", "player_id"),
        Index("ix_deposit_transactions_community_status", "community_id", "status", "created_at"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("communities.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    player_id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("players.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    txn_type: Mapped[str] = mapped_column(
        deposit_txn_type_enum,
        default=DepositTxnType.DEPOSIT.value,
        server_default=text(f"'{DepositTxnType.DEPOSIT.value}'"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        deposit_txn_status_enum,
        default=DepositTxnStatus.PENDING.value,
        server_default=text(f"'{DepositTxnStatus.PENDING.value}'"),
        nullable=False,
    )
    game_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("games.id", ondelete="SET NULL"),
        nullable=True,
    )
    game_signup_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("game_signups.id", ondelete="SET NULL"),
        nullable=True,
    )
    receipt_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("payment_receipts.id", ondelete="SET NULL"),
        nullable=True,
    )
    receipt_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reviewed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", server_default=text("''"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=_utc_now_expr(),
        nullable=False,
    )


PlayerGroupDeposits = PlayerGroupDeposit
DepositTransactions = DepositTransaction

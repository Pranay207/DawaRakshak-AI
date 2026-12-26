from contextlib import contextmanager
from pathlib import Path
from threading import RLock

from sqlalchemy import JSON, Boolean, ForeignKey, Index, Integer, LargeBinary, String, UniqueConstraint, create_engine, event
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column


DB_LOCK = RLock()


class Base(DeclarativeBase):
    pass


class StockImport(Base):
    __tablename__ = "stock_imports"
    __table_args__ = (UniqueConstraint("workspace", "revision"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    workspace: Mapped[str] = mapped_column(String(12))
    revision: Mapped[int] = mapped_column(Integer)
    filename: Mapped[str] = mapped_column(String(160))
    mode: Mapped[str] = mapped_column(String(10))
    imported_at: Mapped[str] = mapped_column(String(35))
    items: Mapped[list] = mapped_column(JSON)
    summary: Mapped[dict] = mapped_column(JSON)


class Pair(Base):
    __tablename__ = "pairs"
    __table_args__ = (
        UniqueConstraint("workspace", "code_a", "code_b"),
        Index("ix_pairs_queue", "workspace", "active", "status", "priority"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    workspace: Mapped[str] = mapped_column(String(12))
    code_a: Mapped[str] = mapped_column(String(64))
    code_b: Mapped[str] = mapped_column(String(64))
    medicines: Mapped[list] = mapped_column(JSON)
    reasons: Mapped[list] = mapped_column(JSON)
    reference: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    priority: Mapped[int] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    stock_revision: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    keep_for_review: Mapped[bool] = mapped_column(Boolean, default=False)
    current_review: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    reopened: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[str] = mapped_column(String(35))


class Review(Base):
    __tablename__ = "reviews"

    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id"), index=True)
    entry: Mapped[dict] = mapped_column(JSON)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(300))
    role: Mapped[str] = mapped_column(String(12))
    active: Mapped[bool] = mapped_column(Boolean, default=True)

class LoginSession(Base):
    __tablename__ = "login_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    expires: Mapped[str] = mapped_column(String(35))

class MappingProfile(Base):
    __tablename__ = "mapping_profiles"
    __table_args__ = (UniqueConstraint("workspace", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    workspace: Mapped[str] = mapped_column(String(12))
    name: Mapped[str] = mapped_column(String(80))
    mapping: Mapped[dict] = mapped_column(JSON)

class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    workspace: Mapped[str] = mapped_column(String(12))
    kind: Mapped[str] = mapped_column(String(40))
    actor: Mapped[str] = mapped_column(String(100))
    at: Mapped[str] = mapped_column(String(35))
    details: Mapped[dict] = mapped_column(JSON)

class PairChange(Base):
    __tablename__ = "pair_changes"
    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id"), index=True)
    revision: Mapped[int] = mapped_column(Integer)
    at: Mapped[str] = mapped_column(String(35))
    changes: Mapped[list] = mapped_column(JSON)

class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id"), index=True)
    workspace: Mapped[str] = mapped_column(String(12))
    title: Mapped[str] = mapped_column(String(500))
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    due_date: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(12), default="open")
    version: Mapped[int] = mapped_column(Integer, default=1)
    pair_version: Mapped[int] = mapped_column(Integer)
    evidence: Mapped[str] = mapped_column(String(1000), default="")
    completed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    history: Mapped[list] = mapped_column(JSON)
    updated_at: Mapped[str] = mapped_column(String(35))

class PackagePhoto(Base):
    __tablename__ = "package_photos"
    id: Mapped[int] = mapped_column(primary_key=True)
    workspace: Mapped[str] = mapped_column(String(12))
    item_code: Mapped[str] = mapped_column(String(64), index=True)
    manufacturer: Mapped[str] = mapped_column(String(160))
    package_version: Mapped[str] = mapped_column(String(80))
    captured_on: Mapped[str] = mapped_column(String(10))
    note: Mapped[str] = mapped_column(String(1000))
    uploaded_by: Mapped[str] = mapped_column(String(100))
    uploaded_at: Mapped[str] = mapped_column(String(35))
    digest: Mapped[str] = mapped_column(String(64))
    image: Mapped[bytes] = mapped_column(LargeBinary)


def local_engine(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(URL.create("sqlite", database=str(path)), connect_args={"timeout": 10})

    @event.listens_for(engine, "connect")
    def configure(connection, _):
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys = ON")
        cursor.close()

    with engine.connect() as connection:
        connection.exec_driver_sql("PRAGMA journal_mode = WAL")
    Base.metadata.create_all(engine)
    return engine


@contextmanager
def read_session(engine):
    with DB_LOCK, Session(engine) as session:
        session.connection().exec_driver_sql("BEGIN")
        yield session


@contextmanager
def write_session(engine):
    with DB_LOCK, Session(engine, expire_on_commit=False) as session:
        # Acquire the write lock before reading the revision that will be updated.
        session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        try:
            yield session
            session.commit()
        except BaseException:
            session.rollback()
            raise

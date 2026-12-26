"""Consistent SQLite snapshots, including package images and history."""
import sqlite3
import json
import tempfile
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from fastapi import HTTPException
from sqlalchemy import delete
from .storage import Base, DB_LOCK, LoginSession

MAX_BACKUP = 128 * 1024 * 1024

def backup_folder(engine) -> Path:
    path = Path(engine.url.database)
    folder = path.parent / "backups" / path.stem
    folder.mkdir(parents=True, exist_ok=True)
    return folder

def snapshot(engine, label="manual") -> Path:
    with DB_LOCK:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
        target = backup_folder(engine) / f"{stamp}-{label}.sqlite3"
        with closing(sqlite3.connect(engine.url.database)) as source, closing(sqlite3.connect(target)) as dest:
            source.backup(dest)
        return target

def automatic_backup(engine):
    with DB_LOCK:
        with closing(sqlite3.connect(engine.url.database)) as source:
            if not source.execute("SELECT id FROM users WHERE active=1 AND role='admin' LIMIT 1").fetchone():
                return
        folder = backup_folder(engine)
        today = datetime.now(timezone.utc).strftime("%Y%m%d")
        if not list(folder.glob(today + "*-automatic.sqlite3")):
            snapshot(engine, "automatic")
            for old in sorted(folder.glob("*-automatic.sqlite3"))[:-7]:
                old.unlink()

def restore_snapshot(engine, content: bytes):
    if len(content) > MAX_BACKUP or not content.startswith(b"SQLite format 3\0"):
        raise HTTPException(422, "Choose a DawaRakshak SQLite backup under 128 MB.")
    with DB_LOCK, tempfile.TemporaryDirectory(prefix="dawa-restore-") as folder:
        path = Path(folder) / "restore.sqlite3"
        path.write_bytes(content)
        try:
            with closing(sqlite3.connect(path)) as source:
                source.execute("PRAGMA trusted_schema = OFF")
                source.execute("PRAGMA query_only = ON")
                if source.execute("PRAGMA quick_check").fetchone() != ("ok",):
                    raise ValueError("integrity")
                if source.execute("PRAGMA user_version").fetchone()[0] != 2:
                    raise ValueError("version")
                schema = source.execute("SELECT name, type FROM sqlite_master WHERE type IN ('table','trigger','view')").fetchall()
                if any(kind in ("trigger", "view") for _, kind in schema):
                    raise ValueError("schema")
                tables = {name for name, kind in schema if kind == "table"}
                if not set(Base.metadata.tables) <= tables:
                    raise ValueError("schema")
                for name, table in Base.metadata.tables.items():
                    columns = {row[1] for row in source.execute(f'PRAGMA table_info("{name}")')}
                    if columns != set(table.columns.keys()):
                        raise ValueError("schema")
                if source.execute("PRAGMA foreign_key_check").fetchone():
                    raise ValueError("references")
                if not source.execute("SELECT id FROM users WHERE role='admin' AND active=1 LIMIT 1").fetchone():
                    raise ValueError("admin")
                validate_backup_data(source)
                recovery = snapshot(engine, "before-restore")
                engine.dispose()
                with closing(sqlite3.connect(engine.url.database)) as destination:
                    source.backup(destination)
        except (sqlite3.Error, ValueError, TypeError) as error:
            raise HTTPException(422, "This is not a compatible, complete DawaRakshak backup. The current workspace has not been replaced.") from error
        with engine.begin() as connection:
            connection.execute(delete(LoginSession))
        return recovery.name


def validate_backup_data(source):
    """Check application JSON as well as SQLite's page and schema integrity."""
    shapes = {
        "stock_imports": {"items": list, "summary": dict},
        "pairs": {"medicines": list, "reasons": list, "reference": (dict, type(None)), "current_review": (dict, type(None))},
        "reviews": {"entry": dict},
        "mapping_profiles": {"mapping": dict},
        "audit_events": {"details": dict},
        "pair_changes": {"changes": list},
        "tasks": {"history": list},
    }
    for table, fields in shapes.items():
        for field, expected in fields.items():
            for (raw,) in source.execute(f'SELECT "{field}" FROM "{table}"'):
                value = json.loads(raw) if raw is not None else None
                if not isinstance(value, expected):
                    raise ValueError("Invalid application data")
    from .inventory import COLUMNS, FIELD_LIMITS, MAX_ITEMS, Medicine, name_key
    for (raw,) in source.execute("SELECT items FROM stock_imports"):
        items = json.loads(raw)
        if len(items) > MAX_ITEMS:
            raise ValueError("Inventory limit")
        codes = set()
        for row in items:
            if not isinstance(row, dict) or not {"item_code", "medicine_name"} <= row.keys() or row.keys() - COLUMNS.keys():
                raise ValueError("Invalid stock record")
            medicine = Medicine(**row)
            if not medicine.item_code or medicine.item_code in codes or not name_key(medicine.medicine_name):
                raise ValueError("Invalid stock identity")
            codes.add(medicine.item_code)
            if any(not isinstance(value, str) or len(value) > FIELD_LIMITS[field] for field,value in row.items()):
                raise ValueError("Invalid stock text")

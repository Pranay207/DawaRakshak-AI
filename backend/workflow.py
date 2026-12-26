from datetime import datetime, timezone

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from .inventory import InventoryChange, InventoryError, Medicine, field_changes
from .matching import IndexedMedicine, Match, compare
from .storage import Pair, Review, StockImport, PairChange, Task, AuditEvent

MAX_FLAGS = 10_000
OPEN_STATUSES = ("pending", "needs_info")


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def latest_import(session: Session, workspace: str) -> StockImport | None:
    return session.scalar(
        select(StockImport).where(StockImport.workspace == workspace)
        .order_by(StockImport.revision.desc()).limit(1)
    )


def current_medicines(stock: StockImport | None) -> dict[str, Medicine]:
    if stock is None:
        return {}
    return {row["item_code"]: Medicine(**row) for row in stock.items}


def import_details(stock: StockImport) -> dict:
    return {
        "revision": stock.revision, "filename": stock.filename, "mode": stock.mode,
        "imported_at": stock.imported_at, "summary": stock.summary,
    }


def workspace_state(session: Session, workspace: str) -> dict:
    latest = latest_import(session, workspace)
    by_status = session.execute(
        select(Pair.status, func.count()).where(Pair.workspace == workspace, Pair.active.is_(True))
        .group_by(Pair.status)
    ).all()
    counts = dict.fromkeys(("pending", "confirmed", "dismissed", "needs_info"), 0)
    counts.update(dict(by_status))
    counts["archived"] = session.scalar(
        select(func.count()).select_from(Pair).where(Pair.workspace == workspace, Pair.active.is_(False))
    )
    return {
        "workspace": workspace, "revision": latest.revision if latest else 0,
        "inventory_count": len(latest.items) if latest else 0, "counts": counts,
        "last_import": import_details(latest) if latest else None,
    }


def candidate_pairs(changed: set[str], inventory: dict[str, IndexedMedicine]):
    for code in sorted(changed):
        for other in inventory:
            if code == other or (other in changed and other < code):
                continue
            yield (code, other) if code < other else (other, code)


def screen_import(session: Session, workspace: str, plan: InventoryChange, revision: int) -> dict:
    indices = {code: IndexedMedicine(medicine) for code, medicine in plan.medicines.items()}
    existing = {
        (pair.code_a, pair.code_b): pair
        for pair in session.scalars(select(Pair).where(Pair.workspace == workspace))
    }
    changed = plan.changed_codes
    retired = set(plan.removed)
    unchanged_active = sum(
        pair.active and a not in changed and b not in changed and a not in retired and b not in retired
        for (a, b), pair in existing.items()
    )
    seen = set()
    changes = {"new_flags": 0, "reopened_flags": 0, "archived_flags": 0}
    timestamp = now()
    for a, b in candidate_pairs(changed, indices):
        pair = existing.get((a, b))
        finding = compare(indices[a], indices[b])
        if finding is None and pair is not None and pair.keep_for_review:
            finding = Match(
                ["A pharmacist previously confirmed this pair or asked for more information. Please review the updated stock records."],
                1,
                None,
            )
        if finding is None:
            continue
        seen.add((a, b))
        if unchanged_active + len(seen) > MAX_FLAGS:
            raise InventoryError(
                "This file produced more than 10,000 flags. Please check for duplicate stock records "
                "or start with a smaller dispensary export. Your inventory is unchanged."
            )

        if pair is None:
            pair = Pair(workspace=workspace, code_a=a, code_b=b, version=1, keep_for_review=False)
            session.add(pair)
            pair.reopened = False
            changes["new_flags"] += 1
        else:
            differences = []
            for previous in pair.medicines:
                code = previous["item_code"]
                if code in plan.medicines:
                    differences.extend(dict(change, item_code=code) for change in field_changes(Medicine(**previous), plan.medicines[code]))
            if differences:
                session.add(PairChange(pair_id=pair.id, revision=revision, at=timestamp, changes=differences))
            reopen_tasks(session, pair, "Stock records changed; check this action against the updated pair.", timestamp)
            pair.version += 1
            pair.reopened = True
            changes["reopened_flags"] += 1
        pair.medicines = [indices[a].medicine.details(), indices[b].medicine.details()]
        pair.reasons = finding.reasons
        pair.reference = (
            {"label": finding.reference[0], "url": finding.reference[1]} if finding.reference else None
        )
        pair.priority = finding.priority
        pair.active = True
        pair.status = "pending"
        pair.stock_revision = revision
        pair.current_review = None
        pair.updated_at = timestamp

    for key, pair in existing.items():
        a, b = key
        needs_refresh = a in changed or b in changed or a in retired or b in retired
        if pair.active and needs_refresh and key not in seen:
            reopen_tasks(session, pair, "An item was removed or this pair no longer matches; review the action.", timestamp)
            pair.active = False
            pair.version += 1
            pair.updated_at = timestamp
            changes["archived_flags"] += 1
    return changes


def get_pair(session: Session, workspace: str, pair_id: int) -> Pair | None:
    return session.scalar(select(Pair).where(Pair.id == pair_id, Pair.workspace == workspace))


def queue_filter(workspace: str, status: str, query: str):
    conditions = [Pair.workspace == workspace, Pair.active.is_(status != "archived")]
    if status == "open":
        conditions.append(Pair.status.in_(OPEN_STATUSES))
    elif status not in ("all", "archived"):
        conditions.append(Pair.status == status)
    if query:
        conditions.append(or_(
            Pair.code_a.icontains(query, autoescape=True),
            Pair.code_b.icontains(query, autoescape=True),
            *(
                cast(Pair.medicines[i][field].as_string(), String).icontains(query, autoescape=True)
                for i in (0, 1)
                for field in ("medicine_name", "ingredient")
            ),
        ))
    return conditions


def list_pairs(session: Session, workspace: str, status: str, query: str, offset: int, limit: int) -> dict:
    conditions = queue_filter(workspace, status, query)
    count = session.scalar(select(func.count()).select_from(Pair).where(*conditions))
    rows = session.scalars(
        select(Pair).where(*conditions)
        .order_by(Pair.priority.desc(), Pair.reopened.desc(), Pair.updated_at.desc(), Pair.id)
        .offset(offset).limit(limit)
    )
    return {"total": count, "items": [pair_details(pair) for pair in rows]}


def pair_details(pair: Pair, session: Session | None = None) -> dict:
    response = {
        "id": pair.id, "version": pair.version, "status": pair.status,
        "active": pair.active, "reopened": pair.reopened,
        "medicines": pair.medicines, "reasons": pair.reasons,
        "stock_revision": pair.stock_revision, "priority": pair.priority,
        "reference": pair.reference, "current_review": pair.current_review,
    }
    if session is not None:
        response["changes"] = [{"revision": item.revision, "at": item.at, "fields": item.changes} for item in session.scalars(select(PairChange).where(PairChange.pair_id == pair.id).order_by(PairChange.id.desc()).limit(50))]
        response["history"] = list(session.scalars(
            select(Review.entry).where(Review.pair_id == pair.id).order_by(Review.id.desc())
        ))
    return response


def save_review(session: Session, pair: Pair, decision: str, reviewer: str, note: str, action: str) -> None:
    timestamp = now()
    entry = {
        "decision": decision, "reviewer": reviewer, "note": note, "action": action,
        "reviewed_at": timestamp, "stock_revision": pair.stock_revision,
        "medicines": pair.medicines, "reasons": pair.reasons, "reference": pair.reference,
    }
    session.add(Review(pair_id=pair.id, entry=entry))
    if pair.status != "pending":
        reopen_tasks(session, pair, "A reviewer updated the pair decision; check the action again.", timestamp)
    for task in session.scalars(select(Task).where(Task.pair_id == pair.id, Task.status == "open")):
        task.pair_version = pair.version + 1
    pair.status = decision
    pair.current_review = entry
    pair.keep_for_review = decision != "dismissed"
    pair.reopened = False
    pair.version += 1
    pair.updated_at = timestamp


def reopen_tasks(session: Session, pair: Pair, reason: str, timestamp: str):
    for task in session.scalars(select(Task).where(Task.pair_id == pair.id)):
        task.status = "open"
        task.version += 1
        task.pair_version = pair.version + 1
        task.completed_by = None
        task.verified_by = None
        task.updated_at = timestamp
        task.history = [*task.history, {"at": timestamp, "actor": "System", "event": "reopened", "note": reason}]
        audit(session, pair.workspace, "action_reopened", "System", {"task_id": task.id, "reason": reason})


def audit(session: Session, workspace: str, kind: str, actor: str, details: dict):
    session.add(AuditEvent(workspace=workspace, kind=kind, actor=actor, at=now(), details=details))

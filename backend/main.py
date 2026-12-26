import hashlib
import json
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path, PureWindowsPath
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .inventory import COLUMNS, MAX_UPLOAD_BYTES, InventoryChange, InventoryError, Medicine, csv_bytes, plan_import, read_inventory
from .security import COOKIE, identify
from .maintenance import automatic_backup
from .operations import attach_operations
from .storage import Pair, StockImport, local_engine, read_session, write_session
from .workflow import (
    current_medicines, get_pair, import_details, latest_import, list_pairs, now,
    pair_details, save_review, screen_import, workspace_state, audit,
)

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples"
DIST = ROOT / "web" / "dist"
Workspace = Literal["practice", "pharmacy"]
ImportMode = Literal["merge", "replace"]
Decision = Literal["confirmed", "dismissed", "needs_info"]
QueueStatus = Literal["open", "all", "pending", "confirmed", "dismissed", "needs_info", "archived"]
Area = Literal["inventory", "review", "register", "actions", "photos", "evidence", "settings"]
Search = Annotated[str, Query(max_length=160)]
Offset = Annotated[int, Query(ge=0)]
Limit = Annotated[int, Query(ge=1, le=100)]
CsvFile = Annotated[UploadFile, File()]
ModeField = Annotated[ImportMode, Form()]
logger = logging.getLogger(__name__)


class ReviewInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    version: int = Field(ge=1)
    decision: Decision
    reviewer: str = Field(default="", max_length=100)
    note: str = Field(default="", max_length=1_000)
    action: str = Field(default="", max_length=500)


def preview_token(workspace: str, mode: str, revision: int, content: bytes, mapping: dict | None = None) -> str:
    context = f"{workspace}:{mode}:{revision}:".encode("utf-8")
    return hashlib.sha256(context + content + json.dumps(mapping, sort_keys=True).encode()).hexdigest()


def attach_csv(name: str, data: bytes) -> Response:
    return Response(
        data, media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


def unpack(file: UploadFile, parse=True, mapping=None):
    filename = PureWindowsPath(file.filename or "").name
    if not filename.lower().endswith(".csv"):
        raise InventoryError("Please choose a CSV file. In Excel, use Save As and select CSV UTF-8.")
    if any(ord(char) < 32 for char in filename) or len(filename) > 160:
        raise InventoryError("Please shorten the file name and remove line breaks.")
    try:
        content = file.file.read(MAX_UPLOAD_BYTES + 1)
    finally:
        file.file.close()
    if len(content) > MAX_UPLOAD_BYTES:
        raise InventoryError("Please choose a CSV file under 2 MB.")
    return (filename, content, read_inventory(content, mapping)) if parse else (filename, content)


def persist_import(
    session: Session, workspace: str, mode: str, filename: str, revision: int,
    inventory: dict[str, Medicine], changes: InventoryChange,
) -> StockImport:
    summary = changes.summary(inventory)
    summary.update(screen_import(session, workspace, changes, revision))
    stock = StockImport(
        workspace=workspace, mode=mode, filename=filename, revision=revision, imported_at=now(),
        items=[medicine.details() for medicine in changes.medicines.values()], summary=summary,
    )
    session.add(stock)
    return stock


def parse_mapping(raw: str):
    if not raw:
        return None
    try:
        value = json.loads(raw)
    except ValueError:
        raise InventoryError("Please check the column mapping.")
    if not isinstance(value, dict) or len(value) > 80 or any(not isinstance(k, str) or not isinstance(v, str) for k,v in value.items()):
        raise InventoryError("Please check the column mapping.")
    return value


def create_app(database_path: Path | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        configured_path = Path(os.environ.get("DAWARAKSHAK_DB", ROOT / "app_data" / "dawarakshak.sqlite3"))
        engine = local_engine(database_path or configured_path)
        try:
            with write_session(engine) as session:
                if latest_import(session, "practice") is None:
                    sample = read_inventory((EXAMPLES / "practice-inventory.csv").read_bytes())
                    plan = plan_import({}, sample, replace=True)
                    persist_import(session, "practice", "replace", "practice-inventory.csv", 1, {}, plan)
            with engine.begin() as connection:
                connection.exec_driver_sql("PRAGMA user_version = 2")
            app.state.engine = engine
            automatic_backup(engine)
            yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="DawaRakshak", lifespan=lifespan,
        docs_url=None, redoc_url=None, openapi_url=None,
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"], www_redirect=False)

    @app.middleware("http")
    async def local_requests(request: Request, call_next):
        if request.url.path.startswith("/api/") and request.method == "POST":
            if request.headers.get("x-dawarakshak-request") != "1":
                return JSONResponse({"detail": "Please use the local DawaRakshak app to make changes."}, status_code=403)
            size = request.headers.get("content-length")
            maximum = 129 * 1024 * 1024 if request.url.path == "/api/admin/restore" else 6 * 1024 * 1024 if request.url.path.endswith("/photos") else MAX_UPLOAD_BYTES + 64 * 1024
            if size and size.isdecimal() and int(size) > maximum:
                return JSONResponse({"detail": "This upload exceeds the allowed file size."}, status_code=413)
        path = request.url.path
        if path.startswith("/api/") and path != "/api/health":
            user = await run_in_threadpool(identify, app.state.engine, request.cookies.get(COOKIE))
            request.state.user = user
            public = path in ("/api/auth/status", "/api/auth/setup", "/api/auth/login", "/api/auth/register")
            if not public and user is None:
                return JSONResponse({"detail": "Please sign in to your local workspace."}, status_code=401)
            if user and path.startswith("/api/admin/") and user["role"] != "admin":
                return JSONResponse({"detail": "An administrator account is needed for this step."}, status_code=403)
            if user and request.method == "POST" and path.endswith("/reviews") and user["role"] == "staff":
                return JSONResponse({"detail": "A reviewer or administrator must record this decision."}, status_code=403)
            if user and request.method == "POST":
                await run_in_threadpool(automatic_backup, app.state.engine)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        if response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Content-Security-Policy"] = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
        if request.url.path.startswith("/api/") or response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(InventoryError)
    async def inventory_error(_request: Request, error: InventoryError):
        return JSONResponse({"detail": str(error)}, status_code=422)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, error: RequestValidationError):
        field = error.errors()[0]["loc"][-1] if error.errors() else ""
        messages = {
            "reviewer": "Please enter your name (2 to 100 characters).",
            "note": "Please keep the review note to 1,000 characters.",
            "action": "Please keep the follow-up to 500 characters.",
            "file": "Please choose a CSV inventory file.",
        }
        return JSONResponse({"detail": messages.get(field, "Please check the information and try again.")}, status_code=422)

    @app.exception_handler(OperationalError)
    async def database_error(_request: Request, error: OperationalError):
        if "locked" in str(error.orig).lower():
            return JSONResponse({"detail": "The workspace is busy. Please wait a moment and try again."}, status_code=503)
        logger.error("Local inventory database error", exc_info=error)
        return JSONResponse({"detail": "The local inventory database could not be opened or updated."}, status_code=500)

    @app.get("/api/health")
    def health():
        with read_session(app.state.engine) as session:
            session.execute(select(1))
        return {"status": "ok"}

    @app.get("/api/files/{name}")
    def download_example(name: Literal["template", "practice-stock-update", "practice-inventory"]):
        if name == "template":
            return attach_csv("dawarakshak-inventory-template.csv", csv_bytes(COLUMNS, []))
        return attach_csv(f"{name}.csv", (EXAMPLES / f"{name}.csv").read_bytes())

    @app.get("/api/{workspace}/summary")
    def summary(workspace: Workspace):
        with read_session(app.state.engine) as session:
            return workspace_state(session, workspace)

    @app.get("/api/{workspace}/inventory")
    def inventory(workspace: Workspace, q: Search = "", offset: Offset = 0, limit: Limit = 25):
        with read_session(app.state.engine) as session:
            current = latest_import(session, workspace)
            query = q.strip().casefold()
            rows = [Medicine(**row).details() for row in current.items] if current else []
            matching = sorted(
                (
                    row for row in rows
                    if not query or any(query in row[key].casefold() for key in ("item_code", "medicine_name", "ingredient", "shelf"))
                ),
                key=lambda row: (row["medicine_name"].casefold(), row["item_code"]),
            )
            recent = session.scalars(
                select(StockImport).where(StockImport.workspace == workspace)
                .order_by(StockImport.revision.desc()).limit(20)
            )
            return {
                "items": matching[offset:offset + limit], "total": len(matching),
                "history": [import_details(stock) for stock in recent],
            }

    @app.post("/api/{workspace}/imports/preview")
    def preview(workspace: Workspace, file: CsvFile, mode: ModeField, mapping: Annotated[str, Form()] = ""):
        columns = parse_mapping(mapping)
        filename, content, stock_file = unpack(file, mapping=columns)
        with read_session(app.state.engine) as session:
            latest = latest_import(session, workspace)
            current = current_medicines(latest)
            revision = latest.revision if latest else 0
            plan = plan_import(current, stock_file, replace=mode == "replace")
            return {
                "filename": filename, "mode": mode, "revision": revision,
                "token": preview_token(workspace, mode, revision, content, columns),
                "summary": plan.summary(current),
                "rows": [m.details() for m in list(stock_file.medicines.values())[:5]],
            }

    @app.post("/api/{workspace}/imports/apply")
    def apply_import(
        workspace: Workspace, file: CsvFile, mode: ModeField,
        revision: Annotated[int, Form(ge=0)],
        token: Annotated[str, Form(min_length=64, max_length=64)],
        request: Request,
        confirm_removals: Annotated[bool, Form()] = False,
        mapping: Annotated[str, Form()] = "",
    ):
        columns = parse_mapping(mapping)
        filename, content, stock_file = unpack(file, mapping=columns)
        with write_session(app.state.engine) as session:
            latest = latest_import(session, workspace)
            current_revision = latest.revision if latest else 0
            if revision != current_revision or token != preview_token(workspace, mode, revision, content, columns):
                raise HTTPException(409, "The file or inventory has changed. Please preview the import again.")
            current = current_medicines(latest)
            plan = plan_import(current, stock_file, replace=mode == "replace")
            if plan.removed and not confirm_removals:
                raise HTTPException(409, "Please confirm the removal count shown in the preview before applying.")
            if not plan.changed_codes and not plan.removed:
                return {"applied": False, "revision": current_revision, "summary": plan.summary(current)}
            entry = persist_import(session, workspace, mode, filename, revision + 1, current, plan)
            audit(session, workspace, "stock_imported", request.state.user["name"], {"revision": entry.revision, "filename": filename, "summary": entry.summary})
            return {"applied": True, "revision": entry.revision, "summary": entry.summary}

    @app.get("/api/{workspace}/pairs")
    def pairs(workspace: Workspace, status: QueueStatus = "open", q: Search = "", offset: Offset = 0, limit: Limit = 25):
        with read_session(app.state.engine) as session:
            return list_pairs(session, workspace, status, q.strip(), offset, limit)

    @app.get("/api/{workspace}/pairs/{pair_id}")
    def pair(workspace: Workspace, pair_id: int):
        with read_session(app.state.engine) as session:
            found = get_pair(session, workspace, pair_id)
            if found is None:
                raise HTTPException(404, "This pair is unavailable in the selected workspace.")
            return pair_details(found, session)

    @app.post("/api/{workspace}/pairs/{pair_id}/reviews")
    def review(workspace: Workspace, pair_id: int, details: ReviewInput, request: Request):
        if details.decision in ("dismissed", "needs_info") and not details.note:
            raise HTTPException(422, "Please add a short note so the next reviewer understands your decision.")
        with write_session(app.state.engine) as session:
            found = get_pair(session, workspace, pair_id)
            if found is None:
                raise HTTPException(404, "This pair is unavailable in the selected workspace.")
            if found.version != details.version or not found.active:
                raise HTTPException(409, "This pair has changed since you opened it. Please refresh it before saving a decision.")
            save_review(session, found, details.decision, request.state.user["name"], details.note, details.action)
            audit(session, workspace, "pair_reviewed", request.state.user["name"], {"pair_id": found.id, "decision": details.decision, "note": details.note})
            session.flush()
            return pair_details(found, session)

    @app.get("/api/{workspace}/register.csv")
    def register(workspace: Workspace):
        with read_session(app.state.engine) as session:
            headers = [
                "workspace", "pair_id",
                *(f"{field}_{side}" for side in ("a", "b") for field in COLUMNS),
                "decision", "reviewer", "reviewed_at_utc", "note", "follow_up", "stock_revision",
                "flag_reasons", "reference",
            ]

            def rows():
                confirmed = session.scalars(
                    select(Pair)
                    .where(Pair.workspace == workspace, Pair.active.is_(True), Pair.status == "confirmed")
                    .order_by(Pair.updated_at.desc(), Pair.id)
                    .execution_options(yield_per=100)
                )
                for pair in confirmed:
                    review_entry = pair.current_review
                    yield [
                        workspace, pair.id,
                        *(medicine.get(field, "") for medicine in pair.medicines for field in COLUMNS),
                        review_entry["decision"], review_entry["reviewer"], review_entry["reviewed_at"],
                        review_entry["note"], review_entry["action"], pair.stock_revision,
                        " | ".join(pair.reasons), pair.reference["url"] if pair.reference else "",
                    ]

            data = csv_bytes(headers, rows())
        return attach_csv(f"dawarakshak-{workspace}-lasa-register.csv", data)

    attach_operations(app, unpack, persist_import)

    if (DIST / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    def frontend():
        if (DIST / "index.html").is_file():
            return FileResponse(DIST / "index.html", media_type="text/html")
        return Response("Build the interface in the web folder with pnpm install and pnpm build.", status_code=503)

    @app.get("/", include_in_schema=False)
    @app.get("/login", include_in_schema=False)
    @app.get("/register", include_in_schema=False)
    @app.get("/setup", include_in_schema=False)
    def index():
        return frontend()

    @app.get("/{workspace}/{area}", include_in_schema=False)
    def page(workspace: Workspace, area: Area):
        return frontend()

    return app


app = create_app()

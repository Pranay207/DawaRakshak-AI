import hashlib
import io
import json
from datetime import date
from typing import Annotated, Literal
from fastapi import File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import delete, func, select
from sqlalchemy.orm import defer
from .inventory import InventoryChange, csv_bytes, inspect_inventory
from .maintenance import MAX_BACKUP, backup_folder, restore_snapshot, snapshot
from .references import LIBRARY_VERSION, REFERENCE_PAIRS
from .security import COOKIE, check_password, password_hash, sign_in, user_details, username_key
from .storage import AuditEvent, LoginSession, MappingProfile, PackagePhoto, Pair, PairChange, Task, User, read_session, write_session
from .workflow import audit, current_medicines, get_pair, latest_import, now

Workspace = Literal["practice", "pharmacy"]
Password = Annotated[str, StringConstraints(strip_whitespace=False)]

class Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

class Credentials(Input):
    username: str = Field(min_length=3, max_length=64)
    password: Password = Field(min_length=1, max_length=128)

class SignInInput(Credentials):
    portal: Literal["admin", "team"] | None = None

class RegistrationInput(Credentials):
    name: str = Field(min_length=2, max_length=100)
    password: Password = Field(min_length=12, max_length=128)
    confirm_password: Password = Field(min_length=12, max_length=128)

class NewUser(Credentials):
    name: str = Field(min_length=2, max_length=100)
    role: Literal["admin", "reviewer", "staff"] = "staff"

class UpdateUser(Input):
    role: Literal["admin", "reviewer", "staff"]
    active: bool
    password: Password = Field(default="", max_length=128)

class PasswordChange(Input):
    current_password: Password = Field(min_length=1, max_length=128)
    new_password: Password = Field(min_length=12, max_length=128)

class ProfileInput(Input):
    name: str = Field(min_length=1, max_length=80)
    mapping: dict[str, str]

class TaskInput(Input):
    pair_id: int = Field(gt=0)
    pair_version: int = Field(gt=0)
    title: str = Field(min_length=5, max_length=500)
    owner_id: int = Field(gt=0)
    due_date: date

class TaskUpdate(Input):
    version: int = Field(gt=0)
    event: Literal["complete", "verify", "reopen"]
    note: str = Field(min_length=5, max_length=1000)

def require_role(request, roles):
    if request.state.user["role"] not in roles:
        raise HTTPException(403, "This step needs a reviewer or administrator account.")

def task_details(session, task):
    owner = session.get(User, task.owner_id)
    pair = get_pair(session, task.workspace, task.pair_id)
    return {
        "id": task.id, "pair_id": task.pair_id, "pair_active": pair.active, "pair_status": pair.status,
        "medicines": pair.medicines, "title": task.title, "owner_id": task.owner_id,
        "owner": owner.name, "due_date": task.due_date, "status": task.status, "version": task.version,
        "evidence": task.evidence, "completed_by": task.completed_by, "verified_by": task.verified_by,
        "history": task.history, "updated_at": task.updated_at,
    }

def photo_details(photo):
    return {key: getattr(photo, key) for key in (
        "id", "item_code", "manufacturer", "package_version", "captured_on", "note", "uploaded_by", "uploaded_at"
    )}

def attach_operations(app, unpack, persist_import):
    engine = lambda: app.state.engine

    @app.get("/api/auth/status")
    def auth_status(request: Request):
        with read_session(engine()) as session:
            setup = session.scalar(select(func.count()).select_from(User)) == 0
        return {"setup_required": setup, "user": getattr(request.state, "user", None)}

    @app.post("/api/auth/setup")
    def setup(details: NewUser, response: Response):
        with write_session(engine()) as session:
            if session.scalar(select(func.count()).select_from(User)):
                raise HTTPException(409, "This installation already has an administrator. Please sign in.")
            user = User(username=username_key(details.username), name=details.name,
                        password_hash=password_hash(details.password), role="admin", active=True)
            session.add(user)
            session.flush()
            audit(session, "system", "installation_setup", user.name, {"user_id": user.id})
            result = sign_in(session, user, response)
        from .maintenance import automatic_backup
        automatic_backup(engine())
        return result

    @app.post("/api/auth/register", status_code=201)
    def register(details: RegistrationInput):
        import time
        if details.password != details.confirm_password:
            raise HTTPException(422, "The passwords do not match. Please enter them again.")
        username = username_key(details.username)
        with write_session(engine()) as session:
            administrator = session.scalar(select(User.id).where(User.role == "admin", User.active.is_(True)).limit(1))
            if administrator is None:
                raise HTTPException(409, "Please set up the workspace administrator before creating staff accounts.")
            attempts = [t for t in getattr(app.state, "registration_attempts", []) if t > time.monotonic() - 300]
            app.state.registration_attempts = attempts
            if len(attempts) >= 10:
                raise HTTPException(429, "Too many account requests. Please wait five minutes and try again.")
            attempts.append(time.monotonic())
            if session.scalar(select(User.id).where(User.username == username)):
                raise HTTPException(409, "That username is already in use. Please choose another username.")
            user = User(username=username, name=details.name, password_hash=password_hash(details.password),
                        role="pending", active=False)
            session.add(user)
            session.flush()
            audit(session, "system", "registration_requested", user.name, user_details(user))
            return {"created": True, "requires_approval": True, "username": user.username, "name": user.name}

    @app.post("/api/auth/login")
    def login(details: SignInInput, response: Response):
        import time
        with write_session(engine()) as session:
            attempts = getattr(app.state, "login_attempts", [])
            attempts = [timestamp for timestamp in attempts if timestamp > time.monotonic() - 300]
            app.state.login_attempts = attempts
            if len(attempts) >= 10:
                raise HTTPException(429, "Too many sign-in attempts. Please wait five minutes.")
            user = session.scalar(select(User).where(User.username == details.username.lower()))
            dummy = getattr(app.state, "dummy_password", None)
            if dummy is None:
                dummy = app.state.dummy_password = password_hash("invalid-local-password")
            valid = check_password(details.password, user.password_hash if user else dummy)
            if not user or not valid:
                attempts.append(time.monotonic())
                raise HTTPException(401, "The username or password is incorrect.")
            if user.role == "pending":
                raise HTTPException(403, "Your account is awaiting administrator approval. Please contact your workspace administrator.")
            if not user.active or user.role not in ("admin", "reviewer", "staff"):
                attempts.append(time.monotonic())
                raise HTTPException(401, "The username or password is incorrect.")
            if details.portal == "admin" and user.role != "admin":
                raise HTTPException(403, "This account does not have administrator access. Choose Pharmacy team to sign in.")
            if details.portal == "team" and user.role == "admin":
                raise HTTPException(403, "This is an administrator account. Choose Administrator to sign in.")
            app.state.login_attempts = []
            return sign_in(session, user, response)

    @app.post("/api/auth/logout")
    def logout(request: Request, response: Response):
        token = request.cookies.get(COOKIE, "")
        with write_session(engine()) as session:
            session.execute(delete(LoginSession).where(LoginSession.token_hash == hashlib.sha256(token.encode()).hexdigest()))
        response.delete_cookie(COOKIE, path="/")
        return {"signed_out": True}

    @app.post("/api/auth/password")
    def change_password(request: Request, details: PasswordChange):
        with write_session(engine()) as session:
            user = session.get(User, request.state.user["id"])
            if not check_password(details.current_password, user.password_hash):
                raise HTTPException(422, "The current password is incorrect.")
            user.password_hash = password_hash(details.new_password)
            session.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
            audit(session, "system", "password_changed", user.name, {"user_id": user.id})
        return {"sign_in_required": True}

    @app.get("/api/users")
    def users():
        with read_session(engine()) as session:
            return [user_details(user) for user in session.scalars(select(User).order_by(User.name))]

    @app.post("/api/admin/users")
    def new_user(request: Request, details: NewUser):
        with write_session(engine()) as session:
            username = username_key(details.username)
            if session.scalar(select(User).where(User.username == username)):
                raise HTTPException(409, "That username is already in use.")
            user = User(username=username, name=details.name, role=details.role, active=True,
                        password_hash=password_hash(details.password))
            session.add(user)
            session.flush()
            audit(session, "system", "user_created", request.state.user["name"], user_details(user))
            return user_details(user)

    @app.post("/api/admin/users/{user_id}")
    def update_user(request: Request, user_id: int, details: UpdateUser):
        with write_session(engine()) as session:
            user = session.get(User, user_id)
            if not user:
                raise HTTPException(404, "This account could not be found.")
            admins = session.scalar(select(func.count()).select_from(User).where(User.role == "admin", User.active.is_(True)))
            if user.role == "admin" and user.active and admins == 1 and (not details.active or details.role != "admin"):
                raise HTTPException(409, "Keep at least one active administrator account.")
            if user.id == request.state.user["id"] and (not details.active or details.role != "admin"):
                raise HTTPException(409, "Use another administrator account to change your own access.")
            user.role, user.active = details.role, details.active
            if details.password:
                user.password_hash = password_hash(details.password)
            session.execute(delete(LoginSession).where(LoginSession.user_id == user_id))
            audit(session, "system", "user_updated", request.state.user["name"], user_details(user))
            return user_details(user)

    @app.post("/api/{workspace}/imports/inspect")
    def inspect(workspace: Workspace, file: Annotated[UploadFile, File()]):
        _, content = unpack(file, parse=False)
        return inspect_inventory(content)

    @app.get("/api/{workspace}/mapping-profiles")
    def profiles(workspace: Workspace):
        with read_session(engine()) as session:
            return [{"id": p.id, "name": p.name, "mapping": p.mapping}
                    for p in session.scalars(select(MappingProfile).where(MappingProfile.workspace == workspace).order_by(MappingProfile.name))]

    @app.post("/api/{workspace}/mapping-profiles")
    def save_profile(workspace: Workspace, details: ProfileInput, request: Request):
        from .inventory import COLUMNS
        selected = [value for value in details.mapping.values() if value]
        if len(details.mapping) > 80 or any(len(key) > 160 for key in details.mapping) or any(value not in COLUMNS for value in selected):
            raise HTTPException(422, "Please use the stock fields shown in the column mapping.")
        if len(set(selected)) != len(selected) or not {"item_code", "medicine_name"} <= set(selected):
            raise HTTPException(422, "Map an item code and medicine name, with each field used only once.")
        with write_session(engine()) as session:
            profile = session.scalar(select(MappingProfile).where(MappingProfile.workspace == workspace, MappingProfile.name == details.name))
            if not profile:
                profile = MappingProfile(workspace=workspace, name=details.name)
                session.add(profile)
            profile.mapping = details.mapping
            audit(session, workspace, "mapping_saved", request.state.user["name"], {"name": details.name})
        return {"saved": True}

    @app.get("/api/{workspace}/tasks")
    def tasks(workspace: Workspace, status: str = "all", pair_id: int | None = None):
        with read_session(engine()) as session:
            query = select(Task).where(Task.workspace == workspace)
            if status in ("open", "completed", "verified"):
                query = query.where(Task.status == status)
            if pair_id is not None:
                query = query.where(Task.pair_id == pair_id)
            return [task_details(session, task) for task in session.scalars(query.order_by(Task.due_date, Task.id).limit(2000))]

    @app.post("/api/{workspace}/tasks")
    def create_task(workspace: Workspace, details: TaskInput, request: Request):
        require_role(request, ("admin", "reviewer"))
        with write_session(engine()) as session:
            pair = get_pair(session, workspace, details.pair_id)
            owner = session.get(User, details.owner_id)
            if not pair or not pair.active or pair.status != "confirmed" or pair.version != details.pair_version:
                raise HTTPException(409, "Please confirm the current pair before assigning an action.")
            if not owner or not owner.active:
                raise HTTPException(422, "Please choose an active staff member.")
            if details.due_date < date.today():
                raise HTTPException(422, "Choose today or a future due date.")
            timestamp = now()
            task = Task(pair_id=pair.id, workspace=workspace, title=details.title, owner_id=owner.id,
                        due_date=details.due_date.isoformat(), status="open", version=1, pair_version=pair.version,
                        evidence="", history=[{"at": timestamp, "actor": request.state.user["name"], "event": "assigned", "note": details.title}],
                        updated_at=timestamp)
            session.add(task)
            session.flush()
            audit(session, workspace, "action_assigned", request.state.user["name"], {"task_id": task.id, "pair_id": pair.id, "owner_id": owner.id})
            return task_details(session, task)

    @app.post("/api/{workspace}/tasks/{task_id}")
    def update_task(workspace: Workspace, task_id: int, details: TaskUpdate, request: Request):
        with write_session(engine()) as session:
            task = session.scalar(select(Task).where(Task.id == task_id, Task.workspace == workspace))
            if not task:
                raise HTTPException(404, "This action could not be found.")
            if task.version != details.version:
                raise HTTPException(409, "This action changed. Please refresh the list before continuing.")
            user = request.state.user
            pair = get_pair(session, workspace, task.pair_id)
            if details.event in ("complete", "verify"):
                if not pair.active or pair.status != "confirmed" or task.pair_version != pair.version:
                    raise HTTPException(409, "Please ask a reviewer to confirm the latest stock pair before completing this action.")
            if details.event == "complete":
                if task.status != "open":
                    raise HTTPException(409, "Only an open action can be marked complete.")
                if user["id"] != task.owner_id and user["role"] != "admin":
                    raise HTTPException(403, "Only the assigned owner or administrator can complete this action.")
                task.status, task.evidence, task.completed_by = "completed", details.note, user["id"]
            elif details.event == "verify":
                require_role(request, ("admin", "reviewer"))
                if task.status != "completed":
                    raise HTTPException(409, "The owner must complete the action before verification.")
                if task.completed_by == user["id"]:
                    raise HTTPException(409, "A different reviewer must verify the completed action.")
                task.status, task.verified_by = "verified", user["id"]
            else:
                require_role(request, ("admin", "reviewer"))
                task.status, task.completed_by, task.verified_by = "open", None, None
                task.pair_version = pair.version
            task.version += 1
            task.updated_at = now()
            task.history = [*task.history, {"at": task.updated_at, "actor": user["name"], "event": details.event, "note": details.note}]
            audit(session, workspace, f"action_{details.event}", user["name"], {"task_id": task.id, "note": details.note})
            return task_details(session, task)

    @app.get("/api/{workspace}/tasks.csv")
    def tasks_csv(workspace: Workspace):
        with read_session(engine()) as session:
            rows = [task_details(session, t) for t in session.scalars(select(Task).where(Task.workspace == workspace))]
            data = csv_bytes(["action_id", "pair_id", "action", "owner", "due_date", "status", "evidence", "history"],
                             [[t["id"], t["pair_id"], t["title"], t["owner"], t["due_date"], t["status"], t["evidence"], json.dumps(t["history"], ensure_ascii=False)] for t in rows])
        return Response(data, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="dawarakshak-{workspace}-actions.csv"'})

    @app.get("/api/{workspace}/photos")
    def photos(workspace: Workspace, item_code: str):
        with read_session(engine()) as session:
            return [photo_details(p) for p in session.scalars(select(PackagePhoto).options(defer(PackagePhoto.image)).where(PackagePhoto.workspace == workspace, PackagePhoto.item_code == item_code).order_by(PackagePhoto.id.desc()))]

    @app.get("/api/{workspace}/photos/{photo_id}/image")
    def image(workspace: Workspace, photo_id: int):
        with read_session(engine()) as session:
            photo = session.scalar(select(PackagePhoto).where(PackagePhoto.id == photo_id, PackagePhoto.workspace == workspace))
            if not photo:
                raise HTTPException(404, "This package photo could not be found.")
            return Response(photo.image, media_type="image/jpeg")

    @app.post("/api/{workspace}/photos")
    def upload_photo(workspace: Workspace, request: Request, file: Annotated[UploadFile, File()],
                     item_code: Annotated[str, Form(max_length=64)], revision: Annotated[int, Form(ge=0)],
                     captured_on: Annotated[date, Form()], manufacturer: Annotated[str, Form(min_length=1, max_length=160)],
                     package_version: Annotated[str, Form(min_length=1, max_length=80)],
                     note: Annotated[str, Form(max_length=1000)] = ""):
        try:
            content = file.file.read(5*1024*1024+1)
        finally:
            file.file.close()
        if len(content) > 5*1024*1024:
            raise HTTPException(422, "Please choose a JPEG or PNG package photo under 5 MB.")
        try:
            with Image.open(io.BytesIO(content)) as source:
                if source.format not in ("JPEG", "PNG") or source.width * source.height > 20_000_000:
                    raise ValueError()
                source.load()
                output = io.BytesIO()
                picture = ImageOps.exif_transpose(source).convert("RGB")
                picture.thumbnail((2000, 2000))
                picture.save(output, "JPEG", quality=88)
                image_data = output.getvalue()
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as error:
            raise HTTPException(422, "This image could not be read. Use a JPEG or PNG under 20 megapixels.") from error
        if captured_on > date.today():
            raise HTTPException(422, "The photo date cannot be in the future.")
        manufacturer, package_version, note = manufacturer.strip(), package_version.strip(), note.strip()
        if not manufacturer or not package_version:
            raise HTTPException(422, "Please enter the manufacturer and package version.")
        with write_session(engine()) as session:
            latest = latest_import(session, workspace)
            if not latest or latest.revision != revision:
                raise HTTPException(409, "The stock changed. Please refresh the page before adding a photo.")
            current = current_medicines(latest)
            code = item_code.upper()
            if code not in current:
                raise HTTPException(404, "Please import this item before adding a package photo.")
            digest = hashlib.sha256(image_data).hexdigest()
            latest_photo = session.scalar(select(PackagePhoto).where(PackagePhoto.workspace == workspace, PackagePhoto.item_code == code).order_by(PackagePhoto.id.desc()).limit(1))
            if latest_photo and latest_photo.digest == digest and latest_photo.package_version == package_version and latest_photo.manufacturer == manufacturer:
                raise HTTPException(409, "This package photo and version are already recorded.")
            photo = PackagePhoto(workspace=workspace, item_code=code, manufacturer=manufacturer, package_version=package_version,
                                 captured_on=captured_on.isoformat(), note=note, uploaded_by=request.state.user["name"], uploaded_at=now(),
                                 digest=digest, image=image_data)
            session.add(photo)
            session.flush()
            from dataclasses import replace
            after = current.copy()
            after[code] = replace(current[code], manufacturer=manufacturer, package_version=package_version)
            change = InventoryChange(after, [], [code], [], sorted(set(current) - {code}))
            persist_import(session, workspace, "photo", f"Package photo: {code}", revision+1, current, change)
            for pair in session.scalars(select(Pair).where(Pair.workspace == workspace, Pair.active.is_(True))):
                if code in (pair.code_a, pair.code_b):
                    session.add(PairChange(pair_id=pair.id, revision=revision+1, at=now(), changes=[
                        {"item_code": code, "field": "package_photo", "before": f"Photo {latest_photo.id}" if latest_photo else "No photo",
                         "after": f"Photo {photo.id} ({package_version})"}]))
            audit(session, workspace, "package_photo_added", request.state.user["name"], {"photo_id": photo.id, "item_code": code, "note": note})
            return photo_details(photo)

    @app.get("/api/{workspace}/evidence")
    def evidence(workspace: Workspace):
        with read_session(engine()) as session:
            confirmed = session.scalar(select(func.count()).select_from(Pair).where(Pair.workspace == workspace, Pair.active.is_(True), Pair.status == "confirmed"))
            dismissed = session.scalar(select(func.count()).select_from(Pair).where(Pair.workspace == workspace, Pair.active.is_(True), Pair.status == "dismissed"))
            return {"version": LIBRARY_VERSION, "references": [{"a": a, "b": b, "label": label, "url": url} for a,b,label,url in REFERENCE_PAIRS],
                    "metrics": {"confirmed_current_pairs": confirmed, "dismissed_current_pairs": dismissed,
                                "verified_actions": session.scalar(select(func.count()).select_from(Task).where(Task.workspace == workspace, Task.status == "verified"))},
                    "validation": "Reference coverage and review decisions are recorded. Clinical sensitivity, specificity and harm reduction have not been established."}


    @app.post("/api/{workspace}/benchmark")
    def benchmark(workspace: Workspace, file: Annotated[UploadFile, File()]):
        import csv
        from .inventory import Medicine
        from .matching import IndexedMedicine, compare
        _, content = unpack(file, parse=False)
        try:
            reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")), strict=True)
            if not {"name_a", "name_b", "expected"} <= set(reader.fieldnames or []):
                raise ValueError()
            rows = []
            for row in reader:
                if len(rows) >= 2000 or row["expected"] not in ("0", "1") or not all(row.get(key, "").strip() for key in ("name_a", "name_b")):
                    raise ValueError()
                if any(not isinstance(v, str) or len(v) > 240 for v in row.values()):
                    raise ValueError()
                medicines = [Medicine(side, row["name_"+side], **{f: row.get(f+"_"+side, "") for f in ("ingredient", "strength", "dosage_form", "shelf", "route")}) for side in ("a","b")]
                flagged = compare(*(IndexedMedicine(m) for m in medicines)) is not None
                rows.append({"name_a": medicines[0].medicine_name, "name_b": medicines[1].medicine_name, "expected": row["expected"]=="1", "flagged": flagged})
            if not rows:
                raise ValueError()
        except (ValueError, UnicodeDecodeError, csv.Error, KeyError, AttributeError, TypeError):
            raise HTTPException(422, "Use a UTF-8 CSV with name_a, name_b and expected (0 or 1), containing 1 to 2,000 labelled pairs.")
        tp = sum(r["expected"] and r["flagged"] for r in rows)
        fp = sum(not r["expected"] and r["flagged"] for r in rows)
        fn = sum(r["expected"] and not r["flagged"] for r in rows)
        return {"total": len(rows), "true_positive": tp, "false_positive": fp, "false_negative": fn,
                "true_negative": len(rows)-tp-fp-fn, "precision": tp/(tp+fp) if tp+fp else None,
                "recall": tp/(tp+fn) if tp+fn else None, "rows": rows}

    @app.get("/api/admin/audit")
    def audit_log():
        with read_session(engine()) as session:
            return [{"id": a.id, "workspace": a.workspace, "kind": a.kind, "actor": a.actor, "at": a.at, "details": a.details}
                    for a in session.scalars(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(300))]

    @app.get("/api/admin/backups")
    def backups():
        return [{"name": p.name, "bytes": p.stat().st_size} for p in sorted(backup_folder(engine()).glob("*.sqlite3"), reverse=True)]

    @app.post("/api/admin/backups")
    def make_backup(request: Request):
        with write_session(engine()) as session:
            audit(session, "system", "backup_created", request.state.user["name"], {})
        path = snapshot(engine())
        return {"name": path.name}

    @app.get("/api/admin/backups/{name}")
    def download_backup(name: str):
        from fastapi.responses import FileResponse
        if "/" in name or "\\" in name or not name.endswith(".sqlite3"):
            raise HTTPException(404, "This backup could not be found.")
        path = backup_folder(engine()) / name
        if not path.is_file():
            raise HTTPException(404, "This backup could not be found.")
        return FileResponse(path, media_type="application/vnd.sqlite3", filename=path.name)

    @app.post("/api/admin/restore")
    def restore(request: Request, file: Annotated[UploadFile, File()], confirm: Annotated[str, Form()], password: Annotated[str, Form()]):
        if confirm != "RESTORE":
            raise HTTPException(422, "Type RESTORE to confirm replacement of the current workspace.")
        with read_session(engine()) as session:
            user = session.get(User, request.state.user["id"])
            if not check_password(password, user.password_hash):
                raise HTTPException(403, "Please enter your current administrator password.")
        try:
            content = file.file.read(MAX_BACKUP + 1)
        finally:
            file.file.close()
        recovery = restore_snapshot(engine(), content)
        with write_session(engine()) as session:
            audit(session, "system", "backup_restored", request.state.user["name"], {"recovery_snapshot": recovery})
        return {"restored": True, "recovery_snapshot": recovery, "sign_in_required": True}

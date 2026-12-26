import csv
import io
import json
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.inventory import Medicine, plan_import, read_inventory
from backend.main import create_app
from backend.matching import IndexedMedicine, compare
from backend.strengths import strength_key

HEADERS = {"X-DawaRakshak-Request": "1"}
ROOT = Path(__file__).resolve().parents[1]
STOCK = (ROOT / "examples/practice-inventory.csv").read_bytes()
PASSWORD = "Local-Testing-Password-2026"

def post(c, route, body):
    return c.post(route, json=body, headers=HEADERS)

def setup(c):
    r = post(c, "/api/auth/setup", {"username":"admin","password":PASSWORD,"name":"Test Administrator","role":"admin"})
    assert r.status_code == 200, r.text
    return r.json()

def login(c, username="admin"):
    r = post(c, "/api/auth/login", {"username":username,"password":PASSWORD})
    assert r.status_code == 200, r.text

@pytest.fixture
def app_client(tmp_path):
    with TestClient(create_app(tmp_path/"operations.sqlite3"), base_url="http://localhost") as client:
        setup(client)
        yield client

def upload_stock(c, content=STOCK, mapping=None):
    data = {"mode":"merge"}
    if mapping is not None:
        data["mapping"] = json.dumps(mapping)
    preview = c.post("/api/pharmacy/imports/preview", files={"file":("stock.csv",content)}, data=data, headers=HEADERS)
    assert preview.status_code == 200, preview.text
    p = preview.json()
    applied = c.post("/api/pharmacy/imports/apply", files={"file":("stock.csv",content)},
                     data={**data,"revision":p["revision"],"token":p["token"]}, headers=HEADERS)
    assert applied.status_code == 200, applied.text
    return p, applied.json()

def pair(c):
    items=c.get("/api/pharmacy/pairs?q=Olvance&status=all").json()["items"]
    assert items
    return items[0]

def confirm(c, record):
    result=post(c, f"/api/pharmacy/pairs/{record['id']}/reviews",
                {"version":record["version"],"decision":"confirmed","note":"Checked original stock records.","reviewer":"FORGED REVIEWER"})
    assert result.status_code == 200, result.text
    return result.json()

def account(c, username, role):
    r=post(c, "/api/admin/users", {"username":username,"password":PASSWORD,"name":username.title()+" Tester","role":role})
    assert r.status_code == 200, r.text
    return r.json()

def action(c, record, owner):
    r=post(c, "/api/pharmacy/tasks",{"pair_id":record["id"],"pair_version":record["version"],"owner_id":owner["id"],
           "title":"Check separate shelf labels against the original stock.","due_date":date.today().isoformat()})
    assert r.status_code == 200, r.text
    return r.json()

def change_task(c, task, event, note="Checked shelf labels with the original package."):
    return post(c, f"/api/pharmacy/tasks/{task['id']}",{"version":task["version"],"event":event,"note":note})

def photo(c, code="DR-001", color="green", version="carton-v1"):
    data=io.BytesIO()
    Image.new("RGB",(80,80),color).save(data,"PNG")
    revision=c.get("/api/pharmacy/summary").json()["revision"]
    return c.post("/api/pharmacy/photos",files={"file":("test.png",data.getvalue(),"image/png")},
                  data={"revision":revision,"item_code":code,"captured_on":date.today().isoformat(),"manufacturer":"Test Manufacturer",
                        "package_version":version,"note":"Synthetic image used only in an automated software test."},headers=HEADERS)

def test_auth_roles_identity_sessions_and_last_admin(app_client):
    c=app_client
    staff=account(c,"staff","staff")
    upload_stock(c)
    original=pair(c)
    confirmed=confirm(c,original)
    assert confirmed["current_review"]["reviewer"] == "Test Administrator"
    assert post(c,"/api/admin/users/1",{"role":"staff","active":True}).status_code == 409
    login(c,"staff")
    assert c.get("/api/admin/backups").status_code == 403
    assert post(c,f"/api/pharmacy/pairs/{original['id']}/reviews",{"version":confirmed["version"],"decision":"confirmed"}).status_code == 403
    assert post(c,"/api/pharmacy/tasks",{}).status_code == 422
    login(c)
    assert post(c,f"/api/admin/users/{staff['id']}",{"role":"staff","active":False}).status_code == 200
    assert post(c,"/api/auth/login",{"username":"staff","password":PASSWORD}).status_code == 401
    assert post(c,"/api/auth/logout",{}).status_code == 200
    assert c.get("/api/pharmacy/summary").status_code == 401
    assert post(c,"/api/auth/setup",{"username":"other","password":PASSWORD,"name":"Other Admin"}).status_code == 409

def test_mapping_preview_binding_profiles_and_ignored_metadata(app_client):
    c=app_client
    stock=b"Product ID,Brand,Company,Shelf,Retail price\nA1,Olvance,Acme,Bin1,99\nA2,Oleanz,Acme,Bin1,99\n"
    inspected=c.post("/api/pharmacy/imports/inspect",files={"file":("erp.csv",stock)},headers=HEADERS)
    assert inspected.status_code==200
    assert inspected.json()["row_count"]==2
    mapping={"Product ID":"item_code","Brand":"medicine_name","Company":"manufacturer","Shelf":"shelf","Retail price":""}
    profile=post(c,"/api/pharmacy/mapping-profiles",{"name":"Local ERP","mapping":mapping})
    assert profile.status_code==200
    assert c.get("/api/pharmacy/mapping-profiles").json()[0]["mapping"]==mapping
    p,a=upload_stock(c,stock,mapping)
    assert p["rows"][0]["manufacturer"]=="Acme"
    items=c.get("/api/pharmacy/inventory").json()["items"]
    assert all("Retail price" not in row and "99" not in str(row) for row in items)
    # A preview cannot be applied with a different mapping.
    changed={**mapping,"Company":""}
    r=c.post("/api/pharmacy/imports/preview",files={"file":("erp.csv",stock)},data={"mode":"merge","mapping":json.dumps(mapping)},headers=HEADERS).json()
    bad=c.post("/api/pharmacy/imports/apply",files={"file":("erp.csv",stock)},
               data={"mode":"merge","mapping":json.dumps(changed),"revision":r["revision"],"token":r["token"]},headers=HEADERS)
    assert bad.status_code==409
    dup={**mapping,"Company":"medicine_name"}
    assert c.post("/api/pharmacy/imports/preview",files={"file":("erp.csv",stock)},data={"mode":"merge","mapping":json.dumps(dup)},headers=HEADERS).status_code==422

@pytest.mark.parametrize("a,b", [("500 mg","0.5 g"),("1000 micrograms","1 mg"),("5 mg/5 ml","1mg/ml"),("10.0mg","10 mg")])
def test_strength_normalisation(a,b):
    assert strength_key(a)==strength_key(b)

def test_missing_or_ambiguous_strength_is_not_assumed_equivalent():
    assert strength_key("5")!=strength_key("5 mg")
    assert strength_key("1%")!=strength_key("10mg/ml")
    assert strength_key("5mg/0ml")!=strength_key("5mg/ml")
    old=Medicine("A","Medicine","Ingredient","500 mg","Tablet","A")
    imported=read_inventory(b"item_code,medicine_name,ingredient,strength,dosage_form,shelf\nA,Medicine,Ingredient,0.5 g,Tablet, A \n")
    plan=plan_import({"A":old},imported,False)
    assert plan.updated==[] and plan.unchanged==["A"]
    assert plan.medicines["A"]==old

def test_action_completion_independent_verification_and_stock_reopening(app_client):
    c=app_client
    owner=account(c,"owner","staff")
    account(c,"reviewer","reviewer")
    upload_stock(c)
    record=confirm(c,pair(c))
    task=action(c,record,owner)
    login(c,"owner")
    completed=change_task(c,task,"complete")
    assert completed.status_code==200,completed.text
    completed=completed.json()
    assert change_task(c,task,"complete").status_code==409
    assert change_task(c,completed,"verify").status_code==403
    login(c,"reviewer")
    verified=change_task(c,completed,"verify")
    assert verified.status_code==200,verified.text
    assert verified.json()["status"]=="verified"
    # Relevant stock changes reopen the review and action, retaining the old evidence.
    p,a=upload_stock(c,b"item_code,medicine_name,shelf,manufacturer\nDR-001,Olvance,Z9,New Manufacturer\n")
    assert p["summary"]["changes"][0]["fields"]
    reopened=c.get("/api/pharmacy/tasks").json()[0]
    assert reopened["status"]=="open" and reopened["completed_by"] is None
    detail=c.get(f"/api/pharmacy/pairs/{record['id']}").json()
    assert detail["status"]=="pending"
    assert {"shelf","manufacturer"} <= {f["field"] for f in detail["changes"][0]["fields"]}
    assert change_task(c,reopened,"complete").status_code==409
    confirm(c,detail)
    login(c,"owner")
    reopened=c.get("/api/pharmacy/tasks").json()[0]
    assert change_task(c,reopened,"complete").status_code==200

def test_same_person_cannot_verify_own_completion(app_client):
    c=app_client
    upload_stock(c)
    me=c.get("/api/auth/status").json()["user"]
    task=action(c,confirm(c,pair(c)),me)
    completed=change_task(c,task,"complete").json()
    assert change_task(c,completed,"verify").status_code==409

def test_photo_validation_history_reopening_and_backup_restore(app_client):
    c=app_client
    upload_stock(c)
    record=confirm(c,pair(c))
    before=c.get("/api/pharmacy/summary").json()["revision"]
    result=photo(c)
    assert result.status_code==200,result.text
    p=result.json()
    assert c.get("/api/pharmacy/summary").json()["revision"]==before+1
    assert c.get(f"/api/pharmacy/photos/{p['id']}/image").headers["Content-Type"]=="image/jpeg"
    assert photo(c).status_code==409
    assert photo(c,color="blue",version="carton-v2").status_code==200
    assert len(c.get("/api/pharmacy/photos?item_code=DR-001").json())==2
    assert c.get(f"/api/practice/photos/{p['id']}/image").status_code==404
    changed=c.get(f"/api/pharmacy/pairs/{record['id']}").json()
    assert changed["status"]=="pending" and changed["reopened"]
    assert any(f["field"]=="package_photo" for change in changed["changes"] for f in change["fields"])
    backup=post(c,"/api/admin/backups",{}).json()["name"]
    data=c.get("/api/admin/backups/"+backup).content
    assert data.startswith(b"SQLite format 3")
    upload_stock(c,b"item_code,medicine_name\nNEW,New Item\n")
    saved_revision=c.get("/api/pharmacy/summary").json()["revision"]
    # Corrupt backup must leave live data unchanged.
    assert c.post("/api/admin/restore",files={"file":("bad.sqlite3",b"invalid")},data={"confirm":"RESTORE","password":PASSWORD},headers=HEADERS).status_code==422
    assert c.get("/api/pharmacy/summary").json()["revision"]==saved_revision
    restored=c.post("/api/admin/restore",files={"file":("copy.sqlite3",data)},data={"confirm":"RESTORE","password":PASSWORD},headers=HEADERS)
    assert restored.status_code==200,restored.text
    assert c.get("/api/pharmacy/summary").status_code==401
    login(c)
    assert c.get("/api/pharmacy/summary").json()["revision"]==before+2
    assert len(c.get("/api/pharmacy/photos?item_code=DR-001").json())==2
    assert c.get(f"/api/pharmacy/photos/{p['id']}/image").status_code==200
    assert any("before-restore" in b["name"] for b in c.get("/api/admin/backups").json())

def test_evidence_benchmark_is_non_mutating_and_reference_documented(app_client):
    c=app_client
    evidence=c.get("/api/pharmacy/evidence").json()
    assert len(evidence["references"])==23
    assert any(r["a"]=="Olvance" and "PMC11127203" in r["url"] for r in evidence["references"])
    response=c.post("/api/pharmacy/benchmark",files={"file":("labelled.csv",b"name_a,name_b,expected\nCisplatin,Carboplatin,1\nAspirin,Metformin,0\n")},headers=HEADERS)
    assert response.status_code==200,response.text
    data=response.json()
    assert data["true_positive"]==1 and data["true_negative"]==1
    assert c.get("/api/pharmacy/summary").json()["revision"]==0
    left=IndexedMedicine(Medicine("a","Hydralazine"))
    right=IndexedMedicine(Medicine("b","Hydroxyzine"))
    assert compare(left,right).reference


def test_route_difference_is_not_suppressed_as_a_duplicate():
    left = IndexedMedicine(Medicine("A", "Example medicine", "Example ingredient", "10mg", "Injection", route="IV"))
    right = IndexedMedicine(Medicine("B", "Example medicine", "Example ingredient", "10 mg", "Injection", route="IM"))
    finding = compare(left, right)
    assert finding is not None
    assert any("administration routes" in reason for reason in finding.reasons)
    identical = IndexedMedicine(Medicine("C", "Example medicine", "Example ingredient", "10 mg", "Injection", route="IV"))
    assert compare(left, identical) is None


def test_password_change_preserves_spaces_and_revokes_existing_sessions(app_client):
    c = app_client
    new_password = "  New Exact Password 2026  "
    changed = post(c, "/api/auth/password", {"current_password": PASSWORD, "new_password": new_password})
    assert changed.status_code == 200
    assert c.get("/api/pharmacy/summary").status_code == 401
    assert post(c, "/api/auth/login", {"username": "admin", "password": PASSWORD}).status_code == 401
    assert post(c, "/api/auth/login", {"username": "admin", "password": new_password.strip()}).status_code == 401
    assert post(c, "/api/auth/login", {"username": "admin", "password": new_password}).status_code == 200
    assert c.get("/api/pharmacy/summary").status_code == 200


def test_reset_password_disable_and_role_change_revoke_staff_session(app_client):
    c = app_client
    staff = account(c, "revoked", "staff")
    login(c, "revoked")
    prior = list(c.cookies.jar)
    login(c)
    reset_password = "  Replacement Password 2026  "
    response = post(c, f"/api/admin/users/{staff['id']}", {"role":"reviewer","active":True,"password":reset_password})
    assert response.status_code == 200
    admin_cookie = list(c.cookies.jar)
    c.cookies.clear()
    for cookie in prior:
        c.cookies.jar.set_cookie(cookie)
    assert c.get("/api/users").status_code == 401
    assert post(c, "/api/auth/login", {"username":"revoked","password":PASSWORD}).status_code == 401
    assert post(c, "/api/auth/login", {"username":"revoked","password":reset_password}).status_code == 200
    assert c.get("/api/auth/status").json()["user"]["role"] == "reviewer"
    new_session = list(c.cookies.jar)
    c.cookies.clear()
    for cookie in admin_cookie:
        c.cookies.jar.set_cookie(cookie)
    assert post(c, f"/api/admin/users/{staff['id']}", {"role":"reviewer","active":False}).status_code == 200
    c.cookies.clear()
    for cookie in new_session:
        c.cookies.jar.set_cookie(cookie)
    assert c.get("/api/users").status_code == 401


def test_expired_session_requires_login(app_client):
    from backend.storage import LoginSession, write_session
    c = app_client
    with write_session(c.app.state.engine) as session:
        for entry in session.query(LoginSession).all():
            entry.expires = "2000-01-01T00:00:00+00:00"
    assert c.get("/api/pharmacy/inventory").status_code == 401


@pytest.mark.parametrize("content", [
    b"name_a,name_b,expected\nA\n",
    b"name_a,name_b,expected\nA,B,2\n",
    b"name_a,name_b,expected\nA,B,1,unexpected\n",
    b"name_a,name_b,expected\n",
])
def test_malformed_benchmark_is_rejected_without_changing_stock(app_client, content):
    c = app_client
    revision = c.get("/api/pharmacy/summary").json()["revision"]
    result = c.post("/api/pharmacy/benchmark", files={"file":("bad.csv",content)}, headers=HEADERS)
    assert result.status_code == 422, result.text
    assert c.get("/api/pharmacy/summary").json()["revision"] == revision


@pytest.mark.parametrize("content,filename", [(b"not an image","image.png"), (b"<svg xmlns='http://www.w3.org/2000/svg'/>","image.svg")])
def test_non_photo_upload_leaves_stock_unchanged(app_client, content, filename):
    c = app_client
    upload_stock(c)
    before = c.get("/api/pharmacy/summary").json()["revision"]
    result = c.post("/api/pharmacy/photos",files={"file":(filename,content)},
                    data={"revision":before,"item_code":"DR-001","captured_on":date.today().isoformat(),
                          "manufacturer":"Test","package_version":"test"},headers=HEADERS)
    assert result.status_code == 422
    assert c.get("/api/pharmacy/summary").json()["revision"] == before
    assert c.get("/api/pharmacy/photos?item_code=DR-001").json() == []


def test_restore_rejects_invalid_application_json_before_replacing_live_data(app_client, tmp_path):
    import sqlite3
    c = app_client
    upload_stock(c)
    name = post(c, "/api/admin/backups", {}).json()["name"]
    data = c.get("/api/admin/backups/"+name).content
    path = tmp_path/"corrupt-data.sqlite3"
    path.write_bytes(data)
    with sqlite3.connect(path) as snapshot:
        snapshot.execute("UPDATE stock_imports SET items='not valid JSON'")
    snapshot.close()
    before = c.get("/api/pharmacy/summary").json()
    result = c.post("/api/admin/restore",files={"file":("corrupt.sqlite3",path.read_bytes())},
                    data={"confirm":"RESTORE","password":PASSWORD},headers=HEADERS)
    assert result.status_code == 422
    assert c.get("/api/pharmacy/summary").json() == before


def test_task_owner_permissions_manual_reopen_and_export(app_client):
    c = app_client
    owner = account(c, "taskowner", "staff")
    account(c, "otherstaff", "staff")
    upload_stock(c)
    record = confirm(c, pair(c))
    task = action(c, record, owner)
    login(c, "otherstaff")
    assert change_task(c, task, "complete").status_code == 403
    login(c, "taskowner")
    completed = change_task(c, task, "complete").json()
    login(c)
    verified = change_task(c, completed, "verify").json()
    reopened = change_task(c, verified, "reopen", "The reviewer requested another documented check.")
    assert reopened.status_code == 200
    assert reopened.json()["status"] == "open"
    assert reopened.json()["completed_by"] is None
    assert reopened.json()["verified_by"] is None
    response = c.get("/api/pharmacy/tasks.csv")
    [exported] = list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
    assert exported["status"] == "open"
    assert "reopen" in exported["history"]
    login(c, "taskowner")
    new_completion = change_task(c, reopened.json(), "complete")
    assert new_completion.status_code == 200
    login(c)
    assert change_task(c, new_completion.json(), "verify").status_code == 200


@pytest.mark.parametrize("route", ["/", "/login", "/setup", "/register"])
def test_auth_pages_are_directly_accessible_without_a_session(tmp_path, monkeypatch, route):
    import backend.main as application
    build = tmp_path / "frontend"
    (build / "assets").mkdir(parents=True)
    (build / "index.html").write_text("<!doctype html><title>DawaRakshak</title>", encoding="utf-8")
    monkeypatch.setattr(application, "DIST", build)
    with TestClient(create_app(tmp_path / "public-pages.sqlite3"), base_url="http://localhost") as c:
        response = c.get(route)
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/html")
        assert "DawaRakshak" in response.text
        assert response.headers["cache-control"] == "no-store"
        assert c.get("/api/pharmacy/inventory").status_code == 401
        assert c.get("/api/auth/status").json()["setup_required"] is True


def registration_details(**changes):
    details = {"name":"Personal Account Tester","username":"personal.user","password":"  Personal-Password-2026  ",
               "confirm_password":"  Personal-Password-2026  "}
    return {**details, **changes}


def test_personal_registration_approval_and_login_use_own_credentials(app_client):
    c = app_client
    post(c, "/api/auth/logout", {})
    details = registration_details(username="Personal.User")
    created = post(c, "/api/auth/register", details)
    assert created.status_code == 201, created.text
    assert created.json() == {"created":True,"requires_approval":True,"username":"personal.user","name":details["name"]}
    assert "set-cookie" not in created.headers
    assert c.get("/api/auth/status").json()["user"] is None
    assert c.get("/api/pharmacy/inventory").status_code == 401
    bad = post(c, "/api/auth/login", {"username":"personal.user","password":"Wrong-Password-2026"})
    assert bad.status_code == 401
    pending = post(c, "/api/auth/login", {"username":"personal.user","password":details["password"]})
    assert pending.status_code == 403
    assert "awaiting administrator approval" in pending.json()["detail"]
    assert c.get("/api/admin/users").status_code == 401
    login(c)
    requested = next(u for u in c.get("/api/users").json() if u["username"] == "personal.user")
    assert requested["role"] == "pending" and requested["active"] is False
    approval = post(c, f"/api/admin/users/{requested['id']}", {"role":"staff","active":True})
    assert approval.status_code == 200
    audit = c.get("/api/admin/audit").json()
    assert any(a["kind"] == "registration_requested" and a["details"]["id"] == requested["id"] for a in audit)
    post(c, "/api/auth/logout", {})
    signed_in = post(c, "/api/auth/login", {"username":"personal.user","password":details["password"]})
    assert signed_in.status_code == 200, signed_in.text
    assert signed_in.json()["name"] == details["name"]
    assert signed_in.json()["role"] == "staff"
    assert c.get("/api/pharmacy/inventory").status_code == 200
    assert c.get("/api/admin/backups").status_code == 403
    assert post(c, "/api/practice/pairs/1/reviews", {"version":1,"decision":"confirmed"}).status_code == 403


@pytest.mark.parametrize("extra", [{"role":"admin"},{"role":"reviewer"},{"role":"staff"},{"active":True}])
def test_registration_cannot_choose_a_role_or_grant_access(app_client, extra):
    c = app_client
    result = post(c, "/api/auth/register", registration_details(**extra))
    assert result.status_code == 422
    assert len(c.get("/api/users").json()) == 1


@pytest.mark.parametrize("changes", [
    {"confirm_password":"Different-Password-2026"},
    {"password":"short","confirm_password":"short"},
    {"name":"  "},
    {"username":"invalid username"},
    {"username":"..invalid"},
])
def test_invalid_registration_creates_no_account(app_client, changes):
    c = app_client
    result = post(c, "/api/auth/register", registration_details(**changes))
    assert result.status_code == 422, result.text
    assert len(c.get("/api/users").json()) == 1


def test_registration_rejects_existing_username_without_changing_account(app_client):
    c = app_client
    before = c.get("/api/users").json()
    result = post(c, "/api/auth/register", registration_details(username="ADMIN"))
    assert result.status_code == 409
    assert "already in use" in result.json()["detail"]
    assert c.get("/api/users").json() == before
    post(c, "/api/auth/logout", {})
    login(c)


def test_registration_preserves_first_administrator_setup(tmp_path):
    with TestClient(create_app(tmp_path/"first-setup.sqlite3"),base_url="http://localhost") as c:
        result = post(c, "/api/auth/register", registration_details())
        assert result.status_code == 409
        assert c.get("/api/auth/status").json()["setup_required"] is True
        assert setup(c)["role"] == "admin"


def test_registration_uses_local_write_protection_and_attempt_limit(app_client):
    import time
    c = app_client
    denied = c.post("/api/auth/register",json=registration_details())
    assert denied.status_code == 403
    c.app.state.registration_attempts = [time.monotonic()] * 10
    limited = post(c, "/api/auth/register", registration_details())
    assert limited.status_code == 429
    assert len(c.get("/api/users").json()) == 1


def test_pending_registration_survives_restart_and_needs_approval(tmp_path):
    database = tmp_path/"registered-account.sqlite3"
    details = registration_details()
    with TestClient(create_app(database),base_url="http://localhost") as c:
        setup(c)
        assert post(c, "/api/auth/register",details).status_code == 201
    with TestClient(create_app(database),base_url="http://localhost") as c:
        assert post(c, "/api/auth/login",{"username":details["username"],"password":details["password"]}).status_code == 403
        login(c)
        user = next(u for u in c.get("/api/users").json() if u["username"] == details["username"])
        assert post(c, f"/api/admin/users/{user['id']}",{"role":"staff","active":True}).status_code == 200
        post(c, "/api/auth/logout",{})
        assert post(c, "/api/auth/login",{"username":details["username"],"password":details["password"]}).status_code == 200


@pytest.mark.parametrize("role,portal", [("admin","admin"),("staff","team"),("reviewer","team")])
def test_sign_in_portal_preserves_assigned_permissions(app_client, role, portal):
    c = app_client
    username = "admin" if role == "admin" else "portal." + role
    if role != "admin":
        account(c, username, role)
    post(c, "/api/auth/logout", {})
    result = post(c, "/api/auth/login", {"username":username,"password":PASSWORD,"portal":portal})
    assert result.status_code == 200, result.text
    assert result.json()["role"] == role
    assert c.get("/api/auth/status").json()["user"]["username"] == username
    assert c.get("/api/admin/backups").status_code == (200 if role == "admin" else 403)


@pytest.mark.parametrize("role,portal", [("admin","team"),("staff","admin"),("reviewer","admin")])
def test_wrong_sign_in_portal_does_not_create_a_session(app_client, role, portal):
    c = app_client
    username = "admin" if role == "admin" else "portal." + role
    if role != "admin":
        account(c, username, role)
    post(c, "/api/auth/logout", {})
    result = post(c, "/api/auth/login", {"username":username,"password":PASSWORD,"portal":portal})
    assert result.status_code == 403
    guidance = "Choose Administrator" if role == "admin" else "Choose Pharmacy team"
    assert guidance in result.json()["detail"]
    assert "set-cookie" not in result.headers
    assert c.get("/api/auth/status").json()["user"] is None
    assert c.get("/api/admin/backups").status_code == 401


@pytest.mark.parametrize("portal", ["admin","team"])
def test_wrong_password_is_generic_in_both_sign_in_portals(app_client, portal):
    c = app_client
    post(c, "/api/auth/logout", {})
    result = post(c, "/api/auth/login", {"username":"admin","password":"Incorrect-Password-2026","portal":portal})
    assert result.status_code == 401
    assert result.json()["detail"] == "The username or password is incorrect."
    assert c.get("/api/auth/status").json()["user"] is None


@pytest.mark.parametrize("portal", ["admin","team"])
def test_pending_account_cannot_bypass_approval_by_selecting_a_portal(app_client, portal):
    c = app_client
    details = registration_details()
    post(c, "/api/auth/logout", {})
    assert post(c, "/api/auth/register", details).status_code == 201
    result = post(c, "/api/auth/login", {"username":details["username"],"password":details["password"],"portal":portal})
    assert result.status_code == 403
    assert "awaiting administrator approval" in result.json()["detail"]
    assert "set-cookie" not in result.headers
    assert c.get("/api/auth/status").json()["user"] is None

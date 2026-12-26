import csv
import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.inventory import Medicine
from backend.main import create_app
from backend.matching import IndexedMedicine, compare

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
BASE = (EXAMPLES / "practice-inventory.csv").read_bytes()
UPDATE = (EXAMPLES / "practice-stock-update.csv").read_bytes()
CSRF = {"X-DawaRakshak-Request": "1"}


def authenticate(client):
    state = client.get("/api/auth/status").json()
    route = "setup" if state["setup_required"] else "login"
    details = {"username": "tester", "password": "Local-Test-Password-2026"}
    if route == "setup":
        details.update(name="Review Tester", role="admin")
    response = client.post("/api/auth/" + route, json=details, headers=CSRF)
    assert response.status_code == 200, response.text


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "dawa.sqlite3"), base_url="http://localhost") as api:
        authenticate(api)
        yield api


def preview(client, content=BASE, mode="merge", workspace="pharmacy", filename="stock.csv"):
    return client.post(
        f"/api/{workspace}/imports/preview",
        files={"file": (filename, content)}, data={"mode": mode}, headers=CSRF,
    )


def apply(client, plan, content=BASE, confirm=False, workspace="pharmacy"):
    return client.post(
        f"/api/{workspace}/imports/apply",
        files={"file": (plan["filename"], content)},
        data={
            "mode": plan["mode"], "revision": plan["revision"], "token": plan["token"],
            "confirm_removals": str(confirm).lower(),
        },
        headers=CSRF,
    )


def post_review(client, pair, decision, note="", workspace="pharmacy", reviewer="Review Tester"):
    return client.post(
        f"/api/{workspace}/pairs/{pair['id']}/reviews",
        json={
            "version": pair["version"], "decision": decision, "reviewer": reviewer,
            "note": note, "action": "Verify shelf locations in the stock room",
        },
        headers=CSRF,
    )


def find_pair(client, name, status="all", workspace="pharmacy"):
    records = client.get(f"/api/{workspace}/pairs", params={"q": name, "status": status}).json()["items"]
    assert records, f"No pair for {name} in {status}"
    return records[0]


def register(client, workspace="pharmacy"):
    response = client.get(f"/api/{workspace}/register.csv")
    assert response.status_code == 200
    assert "attachment" in response.headers["Content-Disposition"]
    return list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))


def test_complete_audit_persists_after_restart(tmp_path):
    database = tmp_path / "dawa.sqlite3"
    with TestClient(create_app(database), base_url="http://localhost") as client:
        authenticate(client)
        assert client.get("/api/health").json() == {"status": "ok"}
        assert client.get("/api/practice/summary").json()["inventory_count"] == 12
        assert client.get("/api/pharmacy/summary").json()["inventory_count"] == 0
        plan = preview(client).json()
        assert plan["summary"]["added"] == 12
        assert client.get("/api/pharmacy/summary").json()["inventory_count"] == 0
        result = apply(client, plan).json()
        assert result["applied"] and result["summary"]["new_flags"] >= 3
        ola = find_pair(client, "Olvance")
        assert any("same shelf" in reason for reason in ola["reasons"])
        assert any("different active ingredients" in reason for reason in ola["reasons"])
        assert post_review(client, ola, "confirmed", reviewer="=1+1").status_code == 200

        dopa = find_pair(client, "Dobutamine")
        assert post_review(client, dopa, "dismissed").status_code == 422
        assert post_review(client, dopa, "dismissed", note="Reviewed in this practice test.").status_code == 200

        glime = find_pair(client, "Glimepiride")
        assert post_review(client, glime, "needs_info", note="Please check the bin label.").status_code == 200
        assert find_pair(client, "Glimepiride", status="open")["status"] == "needs_info"

        [confirmed] = register(client)
        assert confirmed["decision"] == "confirmed"
        assert confirmed["reviewer"] == "Review Tester"
        assert confirmed["follow_up"] == "Verify shelf locations in the stock room"
        assert register(client, "practice") == []

    with TestClient(create_app(database), base_url="http://localhost") as client:
        authenticate(client)
        assert len(register(client)) == 1
        plan = preview(client, UPDATE).json()
        assert (plan["summary"]["added"], plan["summary"]["updated"], plan["summary"]["removed"]) == (1, 1, 0)
        response = apply(client, plan, UPDATE)
        assert response.status_code == 200
        assert response.json()["summary"]["new_flags"] >= 1
        ola_changed = find_pair(client, "Olvance", status="open")
        assert ola_changed["id"] == ola["id"] and ola_changed["reopened"]
        assert ola_changed["medicines"][0]["shelf"] == "A-05"
        assert find_pair(client, "Vincristine", status="open")
        assert register(client) == []
        assert post_review(client, ola, "confirmed").status_code == 409

        detail = client.get(f"/api/pharmacy/pairs/{ola['id']}").json()
        assert detail["history"][0]["medicines"][0]["shelf"] == "A-02"
        assert detail["current_review"] is None
        assert post_review(client, detail, "confirmed").status_code == 200

    with TestClient(create_app(database), base_url="http://localhost") as client:
        authenticate(client)
        [confirmed] = register(client)
        assert confirmed["shelf_a"] == "A-05"
        assert client.get("/api/pharmacy/summary").json()["inventory_count"] == 13
        assert client.get("/api/practice/summary").json()["inventory_count"] == 12


def test_full_replace_requires_confirmation_and_keeps_review_history(client):
    assert apply(client, preview(client).json()).status_code == 200
    old_pair = find_pair(client, "Olvance")
    assert post_review(client, old_pair, "confirmed").status_code == 200

    contents = b"item_code,medicine_name\nDR-001,Olvance\n"
    plan = preview(client, contents, "replace").json()
    assert plan["summary"]["removed"] == 11
    assert apply(client, plan, contents).status_code == 409
    assert client.get("/api/pharmacy/summary").json()["inventory_count"] == 12
    assert apply(client, plan, contents, confirm=True).status_code == 200

    archived = find_pair(client, "Olvance", status="archived")
    assert not archived["active"]
    info = client.get(f"/api/pharmacy/pairs/{archived['id']}").json()
    assert info["history"][0]["decision"] == "confirmed"
    assert post_review(client, archived, "confirmed").status_code == 409
    [item] = client.get("/api/pharmacy/inventory").json()["items"]
    assert item["ingredient"] == "Olmesartan"
    assert item["shelf"] == "A-02"
    assert register(client) == []


def test_preview_binds_file_mode_and_stock_revision(client):
    plan = preview(client).json()
    assert apply(client, plan, UPDATE).status_code == 409
    assert apply(client, {**plan, "mode": "replace"}).status_code == 409
    assert apply(client, plan, workspace="practice").status_code == 409
    assert apply(client, plan).status_code == 200
    assert apply(client, plan).status_code == 409
    repeated = preview(client).json()
    response = apply(client, repeated)
    assert response.status_code == 200
    assert response.json()["applied"] is False
    assert response.json()["revision"] == 1


@pytest.mark.parametrize("bad", [
    b"item_code,medicine_name\n",
    b"item_code,medicine_name\nA,Sample\nA,Duplicate\n",
    b"item_code,medicine_name,patient_name\nA,Sample,Test\n",
    b"item_code\nA\n",
    b"item_code,medicine_name\nA,\n",
    b"item_code,medicine_name\nA,\"Wrong\n",
    b"item_code,medicine_name\nA,\xff\n",
])
def test_invalid_file_leaves_inventory_unchanged(client, bad):
    response = preview(client, bad)
    assert response.status_code == 422
    assert response.json()["detail"]
    assert client.get("/api/pharmacy/summary").json()["revision"] == 0


def test_only_local_app_can_write(client):
    response = client.post(
        "/api/pharmacy/imports/preview",
        files={"file": ("stock.csv", BASE)}, data={"mode": "merge"},
    )
    assert response.status_code == 403
    assert client.get("/api/health", headers={"Host": "example.test"}).status_code == 400


def test_matching_uses_uploaded_names_and_independent_context():
    left = IndexedMedicine(Medicine("A", "Cetirizine XR", "Cetirizine", "10.0 mg", "Tablet", "A1"))
    right = IndexedMedicine(Medicine("B", "Cetirizine XL", "Cetirizine", "100 mg", "Tablet", "A1"))
    result = compare(left, right)
    assert result is not None
    assert result.reference is None
    assert any("similar spelling" in reason for reason in result.reasons)
    assert any("strength entries differ" in reason for reason in result.reasons)
    assert any("same shelf" in reason for reason in result.reasons)
    assert compare(left, IndexedMedicine(Medicine("C", "Amoxicillin"))) is None

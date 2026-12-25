"""Account changes use disposable loopback DB fixtures only, never production."""
import unittest
import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from sqlalchemy import select, text
import test_full_stack as fixture
from login_controls import LOCK_SECONDS, MAX_FAILURES
from recover_logins import recover_login

models, SessionLocal, engine = fixture.models, fixture.SessionLocal, fixture.engine


class LoginControlTests(unittest.TestCase):
    setUp = fixture.FullStackTests.setUp
    tearDown = fixture.FullStackTests.tearDown
    login = fixture.FullStackTests.login

    def payload(self, **changes):
        return {"current_password": "QA admin password", "username": "", "password": "QA Replacement Password 2026!", "confirm_password": "QA Replacement Password 2026!", "expected_version": 0, **changes}

    def settings(self):
        with SessionLocal() as db:
            row = db.query(models.Settings).one()
            return {column.name: getattr(row, column.name) for column in models.Settings.__table__.columns}

    def assert_secret_free(self, response, payload):
        for key in ("current_password", "password", "confirm_password"):
            self.assertNotIn(payload[key], response.text)
        self.assertNotIn("$2b$", response.text)

    def test_metadata_owner_only_and_hashes_absent(self):
        response = self.client.get("/auth/logins")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["role"] for row in response.json()["logins"]], ["admin", "staff"])
        self.assertNotIn("$2", response.text)
        self.assertEqual(self.client.get("/auth/logins", headers={"Authorization": f"Bearer {self.staff}"}).status_code, 403)
        self.assertEqual(self.client.get("/auth/logins", headers={"Authorization":""}).status_code, 401)

    def test_wrong_current_owner_password_and_staff_password_do_not_modify_logins(self):
        before = self.settings()
        for value in ["Wrong current Owner password", "QA staff password"]:
            body = self.payload(current_password=value)
            response = self.client.post("/auth/change-staff", json=body)
            self.assertEqual(response.status_code, 400)
            self.assert_secret_free(response, body)
        self.assertEqual(before, self.settings())

    def test_collision_and_validation_leave_every_setting_unchanged(self):
        before = self.settings()
        cases = [({"username":"STAFF"},400), ({"username":"invalid login"},422), ({"username":"ab"},422),
            ({"password":"short", "confirm_password":"short"},422),
            ({"password":"a"*20,"confirm_password":"a"*20},422),
            ({"password":"QA Password mismatch 2026!"},422),
            ({"password":"QA long password " + "x"*73,"confirm_password":"QA long password " + "x"*73},422),
            ({"password":"QA admin password","confirm_password":"QA admin password"},422)]
        for changes, status in cases:
            body = self.payload(**changes)
            response = self.client.post("/auth/change", json=body)
            self.assertEqual(response.status_code, status)
            self.assert_secret_free(response, body)
            self.assertEqual(before, self.settings())

    def test_both_legacy_routes_fail_closed_and_redact_validation_input(self):
        before = self.settings()
        for route in ("/auth/change", "/auth/change-staff"):
            response = self.client.post(route, json={"username":"replacement", "password":"QA Plaintext Must Not Echo"})
            self.assertEqual(response.status_code, 422)
            self.assertNotIn("QA Plaintext Must Not Echo", response.text)
            response = self.client.post(route, json=self.payload(), headers={"Authorization": f"Bearer {self.staff}"})
            self.assertEqual(response.status_code, 403)
        self.assertEqual(before, self.settings())

    def test_malformed_secret_fields_are_redacted_and_empty_legacy_id_is_rejected(self):
        before = self.settings()
        response = self.client.post("/auth/change", json=self.payload(password={"private": "QA nested secret must not echo"}))
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("QA nested secret", response.text)
        self.assertEqual(before, self.settings())
        with SessionLocal() as db:
            db.query(models.Settings).one().staff_username = ""
            db.commit()
        empty_before = self.settings()
        response = self.client.post("/auth/change-staff", json=self.payload())
        self.assertEqual(response.status_code, 422)
        self.assertEqual(empty_before, self.settings())

    def test_owner_rotation_reissues_caller_and_invalidates_other_owner_sessions(self):
        other_owner = self.login("admin", "QA admin password")
        body = self.payload(username="qa.owner.updated")
        response = self.client.post("/auth/change", json=body)
        self.assertEqual(response.status_code, 200, response.text)
        self.assert_secret_free(response, body)
        new = response.json()["session"]["token"]
        for token in (self.admin, other_owner):
            self.assertEqual(self.client.get("/auth/me", headers={"Authorization":f"Bearer {token}"}).status_code,401)
        self.assertEqual(self.client.get("/auth/me", headers={"Authorization":f"Bearer {new}"}).status_code,200)
        self.assertEqual(self.client.get("/auth/me", headers={"Authorization":f"Bearer {self.staff}"}).status_code,200)
        self.login("qa.owner.updated",body["password"])
        self.assertEqual(self.client.post("/auth/login",json={"username":"admin","password":"QA admin password"}).status_code,401)
        self.assertTrue(self.settings()["password"].startswith("$2"))

    def test_staff_rotation_keeps_owner_and_preserves_optional_login_id(self):
        response = self.client.post("/auth/change-staff",json=self.payload())
        self.assertEqual(response.status_code,200,response.text)
        self.assertIsNone(response.json()["session"])
        self.assertEqual(response.json()["login"]["username"],"staff")
        self.assertEqual(self.client.get("/auth/me").status_code,200)
        self.assertEqual(self.client.get("/auth/me",headers={"Authorization":f"Bearer {self.staff}"}).status_code,401)
        self.login("staff",self.payload()["password"])

    def test_simple_password_rotations_preserve_usernames_and_business_records(self):
        before = self.settings()
        excluded = {"settings", "audit_logs", "login_change_guard"}

        def business_snapshot():
            with engine.connect() as connection:
                return {
                    table.name: [dict(row) for row in connection.execute(select(table).order_by(*table.primary_key.columns)).mappings()]
                    for table in models.Base.metadata.sorted_tables if table.name not in excluded
                }

        business_before = business_snapshot()
        with patch.dict(fixture.os.environ, {"APP_ENV": "production"}):
            staff = self.client.post("/auth/change-staff", json=self.payload(password="staff123", confirm_password="staff123"))
            self.assertEqual(staff.status_code, 200, staff.text)
            self.assertEqual(self.client.get("/auth/me").status_code, 200)
            owner = self.client.post("/auth/change", json=self.payload(password="admin123", confirm_password="admin123"))
            self.assertEqual(owner.status_code, 200, owner.text)
            self.login("admin", "admin123")
            self.login("staff", "staff123")
            for name, password in [("admin", "QA admin password"), ("staff", "QA staff password")]:
                self.assertEqual(self.client.post("/auth/login", json={"username": name, "password": password}).status_code, 401)
        after = self.settings()
        auth_fields = {"password", "staff_password", "auth_version", "staff_auth_version"}
        self.assertEqual({k: v for k, v in before.items() if k not in auth_fields}, {k: v for k, v in after.items() if k not in auth_fields})
        self.assertEqual(after["auth_version"], before["auth_version"] + 1)
        self.assertEqual(after["staff_auth_version"], before["staff_auth_version"] + 1)
        self.assertEqual(business_before, business_snapshot())

    def test_durable_lockout_survives_new_client_and_audit_pruning_then_expires(self):
        body = self.payload(current_password="QA wrong confirmation")
        now = time.time()
        with patch("login_controls.time.time",return_value=now):
            statuses = [self.client.post("/auth/change-staff",json=body).status_code for _ in range(MAX_FAILURES)]
            self.assertEqual(statuses,[400]*4+[429])
            with SessionLocal() as db:
                db.query(models.AuditLog).delete();db.commit()
            with fixture.TestClient(fixture.app) as client:
                response = client.post("/auth/change",json=self.payload(),headers={"Authorization":f"Bearer {self.admin}"})
            self.assertEqual(response.status_code,429)
            self.assertGreater(int(response.headers["retry-after"]),0)
        with patch("login_controls.time.time",return_value=now+LOCK_SECONDS+1):
            self.assertEqual(self.client.post("/auth/change-staff",json=self.payload()).status_code,200)

    def test_duplicate_staff_submit_changes_version_once(self):
        body = self.payload()
        self.assertEqual(self.client.post("/auth/change-staff",json=body).status_code,200)
        self.assertEqual(self.client.post("/auth/change-staff",json=body).status_code,409)
        self.assertEqual(self.settings()["staff_auth_version"],1)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.AuditLog).filter_by(action="credential_change_succeeded").count(),1)

    def test_failed_commit_and_token_creation_preserve_old_credentials(self):
        before = self.settings()
        for target in ("sqlalchemy.orm.Session.commit", "login_controls.create_token"):
            with patch(target,side_effect=RuntimeError("QA sensitive diagnostic must stay private")):
                with self.assertLogs("hsr-bms",level="INFO") as logs:
                    response = self.client.post("/auth/change",json=self.payload())
            self.assertEqual(response.status_code,503)
            self.assertNotIn("sensitive diagnostic",response.text+str(logs.output))
            self.assertEqual(before,self.settings())
            self.assertEqual(self.client.get("/auth/me").status_code,200)
            self.login("admin","QA admin password")

    def test_business_rows_and_non_auth_settings_are_unchanged(self):
        before_settings = self.settings()
        with SessionLocal() as db:
            before = {table.name:[dict(row) for row in db.execute(select(table)).mappings()] for table in fixture.Base.metadata.sorted_tables if table.name not in {"settings","audit_logs","login_change_guard"}}
        self.assertEqual(self.client.post("/auth/change-staff",json=self.payload()).status_code,200)
        after_settings = self.settings()
        for key in before_settings:
            if key not in {"staff_password","staff_auth_version"}:
                self.assertEqual(before_settings[key],after_settings[key],key)
        with SessionLocal() as db:
            self.assertEqual(before,{table.name:[dict(row) for row in db.execute(select(table)).mappings()] for table in fixture.Base.metadata.sorted_tables if table.name in before})

    def test_trusted_recovery_is_atomic_and_changes_only_selected_login(self):
        before = self.settings()
        with SessionLocal() as db:
            result = recover_login(db,"staff","QA Recovery Passphrase 2026!")
        self.assertTrue(result["business_settings_unchanged"])
        after = self.settings()
        for key in before:
            if key not in {"staff_password","staff_auth_version"}: self.assertEqual(before[key],after[key],key)
        self.login("staff","QA Recovery Passphrase 2026!")
        with SessionLocal() as db:
            with patch.object(db,"commit",side_effect=RuntimeError("QA commit failure")):
                with self.assertRaises(RuntimeError): recover_login(db,"admin","QA Recovery Owner 2026!")
                db.rollback()
        self.assertEqual(after,self.settings())

    @unittest.skipUnless(engine.dialect.name=="postgresql","Concurrent row/venue locking and RLS require PostgreSQL")
    def test_postgres_concurrent_submit_and_guard_rls(self):
        body = self.payload()
        def submit(_):
            with fixture.TestClient(fixture.app) as client:
                return client.post("/auth/change-staff",json=body,headers={"Authorization":f"Bearer {self.admin}"}).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(submit,range(2))),[200,409])
        self.assertEqual(self.settings()["staff_auth_version"],1)
        with SessionLocal() as db:
            self.assertTrue(db.scalar(text("SELECT relrowsecurity FROM pg_class WHERE oid='login_change_guard'::regclass")))


if __name__ == "__main__":
    unittest.main()

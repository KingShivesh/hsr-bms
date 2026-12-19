"""Menu media regressions; the shared fixture refuses non-loopback databases."""
import base64
import io
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from PIL import Image
from sqlalchemy import text
import test_session_engine as fixture
from deps import create_token

models, SessionLocal = fixture.models, fixture.SessionLocal


def image_url(color="red", size=(640, 480), image_format="PNG"):
    output = io.BytesIO()
    Image.new("RGB", size, color).save(output, format=image_format)
    return f"data:image/{image_format.lower()};base64," + base64.b64encode(output.getvalue()).decode()


class MenuPhotoTests(unittest.TestCase):
    setUp = fixture.SessionEngineTests.setUp
    tearDown = fixture.SessionEngineTests.tearDown
    call = fixture.SessionEngineTests.call

    def item(self):
        return self.call("GET", "/settings/menu")["QA Engine Tea"]

    def save(self, expected=None, **body):
        return self.call("PUT", f"/settings/menu/{self.item()['id']}/photo", json={"expected_photo_id": expected, **body})

    def test_upload_resize_metadata_and_small_authenticated_response(self):
        before = self.item()
        result = self.save(image=image_url())
        menu = self.item()
        self.assertEqual(menu["photo_id"], result["photo_id"])
        self.assertNotIn("base64", str(menu))
        self.assertEqual((before["price"], before["available"]), (menu["price"], menu["available"]))
        response = self.client.get(f"/settings/photos/{result['photo_id']}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "image/webp")
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertLessEqual(len(response.content), 64 * 1024)
        with Image.open(io.BytesIO(response.content)) as photo:
            self.assertEqual(photo.size, (320, 240))
            self.assertFalse(photo.getexif())
        with SessionLocal() as db:
            self.assertEqual(db.query(models.ActiveSession).count(), 0)
            self.assertEqual(db.query(models.Transaction).count(), 0)
            self.assertEqual(db.query(models.Settings).one().auth_version, 0)

    def test_replacement_cas_and_remove_undo(self):
        first = self.save(image=image_url())["photo_id"]
        path = f"/settings/menu/{self.item()['id']}/photo"
        self.call("PUT", path, expected=409, json={"expected_photo_id": None, "image": image_url("blue")})
        second = self.save(first, image=image_url("blue"))["photo_id"]
        self.assertNotEqual(first, second)
        self.assertEqual(self.item()["photo_id"], second)
        self.save(second, image=None)
        self.assertIsNone(self.item()["photo_id"])
        self.save(restore_photo_id=second)
        self.assertEqual(self.item()["photo_id"], second)

    def test_bad_file_never_erases_existing_photo(self):
        photo = self.save(image=image_url())["photo_id"]
        path = f"/settings/menu/{self.item()['id']}/photo"
        for invalid in ["data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,bad", image_url(size=(1025, 20)), "data:image/png;base64," + base64.b64encode(b"x" * 131073).decode()]:
            self.call("PUT", path, expected=422, json={"expected_photo_id": photo, "image": invalid})
            self.assertEqual(self.item()["photo_id"], photo)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.MenuPhoto).count(), 1)

    def test_permissions_and_no_public_images(self):
        photo = self.save(image=image_url())["photo_id"]
        path = f"/settings/menu/{self.item()['id']}/photo"
        self.client.headers["Authorization"] = f"Bearer {create_token('qa-staff', 'staff')}"
        self.assertEqual(self.client.get(f"/settings/photos/{photo}").status_code, 200)
        self.call("PUT", path, expected=403, json={"expected_photo_id": photo, "image": None})
        self.client.headers.clear()
        self.assertEqual(self.client.get(f"/settings/photos/{photo}").status_code, 401)

    def test_failed_commit_rolls_back_photo_replacement(self):
        photo = self.save(image=image_url())["photo_id"]
        path = f"/settings/menu/{self.item()['id']}/photo"
        with patch("sqlalchemy.orm.Session.commit", side_effect=RuntimeError("QA failed write")):
            response = self.client.put(path, json={"expected_photo_id": photo, "image": image_url("blue")})
            self.assertEqual(response.status_code, 500)
        self.assertEqual(self.item()["photo_id"], photo)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.MenuPhoto).count(), 1)

    def test_photo_follows_id_on_rename_and_delete_undo(self):
        photo = self.save(image=image_url())["photo_id"]
        self.call("POST", "/settings/menu/update", json={"old_name": "QA Engine Tea", "new_name": "QA Renamed Tea", "price": 20, "category": "Beverages"})
        self.assertEqual(self.call("GET", "/settings/menu")["QA Renamed Tea"]["photo_id"], photo)
        self.call("DELETE", "/settings/menu/QA Renamed Tea")
        self.call("POST", "/settings/menu", json={"name": "QA Other", "price": 10})
        self.assertIsNone(self.call("GET", "/settings/menu")["QA Other"]["photo_id"])
        self.call("POST", "/settings/menu/restore", json={"name": "QA Renamed Tea", "price": 20, "category": "Beverages", "photo_id": photo})
        self.assertEqual(self.call("GET", "/settings/menu")["QA Renamed Tea"]["photo_id"], photo)

    def test_concurrent_upload_only_one_wins(self):
        path = f"/settings/menu/{self.item()['id']}/photo"
        def upload(color):
            return self.client.put(path, json={"expected_photo_id": None, "image": image_url(color)}).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(upload, ["red", "blue"])), [200, 409])

    def test_expired_orphans_pruned_but_never_attached_photos(self):
        first = self.save(image=image_url())["photo_id"]
        with patch("routers.menu_photos.MAX_STORED_PHOTOS", 1):
            self.call("PUT", f"/settings/menu/{self.item()['id']}/photo", expected=409, json={"expected_photo_id": first, "image": image_url("blue")})
        self.save(first, image=None)
        with SessionLocal() as db:
            db.get(models.MenuPhoto, first).detached_at = time.time() - 86401
            db.commit()
        second = self.save(image=image_url("blue"))["photo_id"]
        with SessionLocal() as db:
            self.assertIsNone(db.get(models.MenuPhoto, first))
            self.assertIsNotNone(db.get(models.MenuPhoto, second).menu_item_id)

    def test_invalid_action_fields_and_unknown_resources(self):
        path = f"/settings/menu/{self.item()['id']}/photo"
        self.call("PUT", path, expected=422, json={"image": image_url()})
        self.call("PUT", path, expected=422, json={"expected_photo_id": None, "image": image_url(), "restore_photo_id": "a" * 32})
        self.call("PUT", path, expected=422, json={"expected_photo_id": None, "url": "https://example.com/image"})
        self.call("PUT", "/settings/menu/999999/photo", expected=404, json={"expected_photo_id": None})
        self.assertEqual(self.client.get("/settings/photos/" + "a" * 32).status_code, 404)

    def test_postgres_table_has_rls(self):
        if fixture.engine.dialect.name != "postgresql":
            self.skipTest("Postgres-specific RLS verification")
        with fixture.engine.connect() as db:
            self.assertTrue(db.scalar(text("SELECT relrowsecurity FROM pg_class WHERE oid='menu_photos'::regclass")))


if __name__ == "__main__":
    unittest.main(verbosity=2)

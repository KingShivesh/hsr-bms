"""Bounded, authenticated menu thumbnails in the existing durable database."""
import base64
import io
import time
import warnings

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError

import models

MAX_PHOTO_BYTES = 64 * 1024
MAX_STORED_PHOTOS = 400
RETAIN_SECONDS = 24 * 60 * 60


def thumbnail(data_url):
    try:
        prefix, encoded = data_url.split(",", 1)
        if prefix not in {"data:image/jpeg;base64", "data:image/png;base64", "data:image/webp;base64"}:
            raise ValueError()
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > 128 * 1024:
            raise ValueError()
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw), formats=("JPEG", "PNG", "WEBP")) as source:
                if max(source.size) > 1024 or source.n_frames != 1:
                    raise ValueError()
                source.load()
                image = ImageOps.exif_transpose(source).convert("RGBA")
                image.thumbnail((320, 320), Image.Resampling.LANCZOS)
                for quality in (82, 65, 45):
                    output = io.BytesIO()
                    image.save(output, format="WEBP", quality=quality, method=4)
                    result = output.getvalue()
                    if len(result) <= MAX_PHOTO_BYTES:
                        return result
    except (ValueError, OSError, UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        pass
    raise HTTPException(422, "Choose a valid JPEG, PNG or WebP photo. Re-select it to resize before uploading.")


def attached_photo(db, item_id):
    return db.query(models.MenuPhoto).filter_by(menu_item_id=item_id).one_or_none()


def detach_photo(db, item_id):
    photo = attached_photo(db, item_id)
    if photo:
        photo.menu_item_id = None
        photo.detached_at = time.time()
        db.flush()


def restore_photo(db, item_id, photo_id):
    photo = db.get(models.MenuPhoto, photo_id)
    if not photo or photo.menu_item_id not in (None, item_id):
        raise HTTPException(409, "This photo can no longer be restored. Refresh menu details.")
    current = attached_photo(db, item_id)
    if current and current.id != photo_id:
        raise HTTPException(409, "The item has another photo. Refresh before restoring.")
    photo.menu_item_id = item_id
    photo.detached_at = None


def prune_photos(db):
    db.query(models.MenuPhoto).filter(
        models.MenuPhoto.menu_item_id.is_(None),
        models.MenuPhoto.detached_at < time.time() - RETAIN_SECONDS,
    ).delete(synchronize_session=False)

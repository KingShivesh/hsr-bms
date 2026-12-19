import uuid

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

import models
from audit import log_action
from database import get_db, get_mutation_db
from deps import require_admin
from menu_photos import attached_photo, detach_photo, prune_photos, restore_photo, thumbnail, MAX_STORED_PHOTOS

router = APIRouter()


class PhotoInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_photo_id: str | None = Field(pattern=r"^[a-f0-9]{32}$")
    image: str | None = Field(default=None, max_length=180000)
    restore_photo_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")


@router.get("/photos/{photo_id}")
def read_photo(photo_id: str, db: Session = Depends(get_db)):
    photo = db.get(models.MenuPhoto, photo_id)
    if not photo:
        raise HTTPException(404, "Photo unavailable")
    return Response(content=photo.image, media_type="image/webp", headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.put("/menu/{item_id}/photo")
def change_photo(item_id: int, body: PhotoInput, db: Session = Depends(get_mutation_db), user: dict = Depends(require_admin)):
    item = db.get(models.MenuItem, item_id)
    if not item:
        raise HTTPException(404, "Menu item not found. Refresh the menu.")
    current = attached_photo(db, item_id)
    if (current.id if current else None) != body.expected_photo_id:
        raise HTTPException(409, "The photo changed in another tab. Refresh and try again.")
    if body.image and body.restore_photo_id:
        raise HTTPException(422, "Choose one photo action.")
    image = thumbnail(body.image) if body.image is not None else None
    prune_photos(db)
    if image is not None and db.query(models.MenuPhoto).count() >= MAX_STORED_PHOTOS:
        raise HTTPException(409, "Menu photo storage is full. Older unused photos expire after 24 hours.")
    detach_photo(db, item_id)
    if body.restore_photo_id:
        restore_photo(db, item_id, body.restore_photo_id)
        photo_id = body.restore_photo_id
    elif image is not None:
        photo_id = uuid.uuid4().hex
        db.add(models.MenuPhoto(id=photo_id, menu_item_id=item_id, image=image))
    else:
        photo_id = None
    log_action(db, "menu_photo_updated", f"Menu photo {'saved' if photo_id else 'removed'}: {item.name}", staff=user["username"])
    db.commit()
    return {"ok": True, "photo_id": photo_id}

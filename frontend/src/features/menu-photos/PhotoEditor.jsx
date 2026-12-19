import { useEffect, useRef, useState } from "react";
import { ImagePlus, RefreshCw, Trash2 } from "lucide-react";
import { Alert, Button, Input, Modal } from "../../components/ui/index.js";
import { changeMenuPhoto } from "../../api/index.js";
import { useToast } from "../../components/toastContext.js";
import { preparePhoto } from "./photoModel.js";
import MenuPhoto from "./MenuPhoto.jsx";

export default function PhotoEditor({ item, onChanged, onClose }) {
  const [photoId, setPhotoId] = useState(item.photo_id || null);
  const [prepared, setPrepared] = useState(null), [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  const { showToast } = useToast();
  useEffect(() => { setPhotoId(item.photo_id || null); }, [item.photo_id]);
  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || pending.current) return;
    pending.current = true; setBusy("prepare"); setError(""); setPrepared(null);
    try { setPrepared(await preparePhoto(file)); }
    catch (err) { setError(err.message || "Photo could not be opened. Choose another file."); }
    finally { pending.current = false; setBusy(""); }
  }
  async function save(remove = false) {
    if (pending.current) return;
    pending.current = true; setBusy(remove ? "remove" : "save"); setError("");
    const old = photoId;
    try {
      const result = await changeMenuPhoto(item.id, { expected_photo_id: photoId, image: remove ? null : prepared.image });
      setPhotoId(result.data.photo_id); setPrepared(null);
      await onChanged();
      showToast(remove ? "Photo removed" : "Photo saved", "success", remove && old ? {
        actionLabel: "Undo", duration: 5000,
        onAction: async () => {
          try { const restored = await changeMenuPhoto(item.id, { expected_photo_id: null, restore_photo_id: old }); setPhotoId(restored.data.photo_id); await onChanged(); }
          catch (err) { showToast(err.userMessage || "Photo could not be restored. Refresh the menu.", "error"); }
        },
      } : undefined);
    } catch (err) { setError(err.userMessage || "Photo could not be saved. Refresh before retrying."); }
    finally { pending.current = false; setBusy(""); }
  }
  return <Modal open portal title={`Photo · ${item.name}`} onClose={onClose} closeDisabled={!!busy} dismissOnBackdrop={!prepared} footer={<>
    <Button disabled={!!busy} onClick={onClose}>Close</Button>
    <Button variant="primary" disabled={!prepared || !!busy} loading={busy === "save"} onClick={() => save()}><ImagePlus size={18} />Save photo</Button>
  </>}>
    <div className="menu-photo-editor">
      <MenuPhoto photoId={photoId} name={item.name} preview={prepared?.image} />
      <label className="menu-photo-picker"><span>{photoId ? "Choose replacement photo" : "Choose item photo"}</span><Input type="file" accept="image/jpeg,image/png,image/webp" aria-label={`Choose photo for ${item.name}`} disabled={!!busy} onChange={choose} /></label>
      <small>{busy === "prepare" ? "Resizing photo…" : prepared ? `${Math.ceil(prepared.bytes / 1024)} KB · ready to save` : "JPEG, PNG or WebP · up to 8 MB"}</small>
      <div className="menu-photo-actions">
        {prepared && <Button disabled={!!busy} onClick={() => setPrepared(null)}><RefreshCw size={18} />Discard selection</Button>}
        {photoId && <Button variant="danger" disabled={!!busy} loading={busy === "remove"} onClick={() => save(true)}><Trash2 size={18} />Remove photo</Button>}
      </div>
      {error && <Alert tone="danger">{error}<Button disabled={!!busy} onClick={onChanged}>Refresh menu</Button></Alert>}
    </div>
  </Modal>;
}

import { useEffect, useRef, useState } from "react";
import { ImageOff, Utensils } from "lucide-react";
import { getMenuPhoto } from "../../api/index.js";
import { createPhotoCache, validPhotoId } from "./photoModel.js";
import "./menu-photos.css";

const cache = createPhotoCache(id => getMenuPhoto(id).then(response => response.data));

export default function MenuPhoto({ photoId, name, preview = "" }) {
  const root = useRef(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(null);
  const [failed, setFailed] = useState("");
  const key = preview || photoId || "";
  const url = preview || (loaded?.id === photoId ? loaded.url : "");
  const hasPhoto = !!preview || validPhotoId(photoId);
  const broken = hasPhoto && failed === key;
  useEffect(() => {
    if (!root.current) return undefined;
    if (!window.IntersectionObserver) { setVisible(true); return undefined; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "160px" });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || preview || !validPhotoId(photoId)) return undefined;
    let active = true, objectUrl;
    cache.load(photoId).then(blob => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setLoaded({ id: photoId, url: objectUrl });
    }).catch(() => { if (active) setFailed(photoId); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [visible, photoId, preview]);
  return <span ref={root} className="menu-photo" role="img" aria-label={broken ? `${name}: photo unavailable` : !hasPhoto ? `${name}: no photo` : `${name} photo`} data-photo-state={broken ? "failed" : !hasPhoto ? "missing" : url ? "ready" : "loading"}>
    {hasPhoto && url && !broken ? <img src={url} alt="" loading="lazy" decoding="async" width="320" height="320" onError={() => setFailed(key)} /> : <span className="menu-photo-fallback">{broken ? <ImageOff size={24} /> : <Utensils size={24} />}<small>{broken ? "Photo unavailable" : hasPhoto ? "Loading photo" : "No photo"}</small></span>}
  </span>;
}

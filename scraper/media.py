"""每日優惠圖片壓縮、DM 海報 AI 座標單品裁切與 GitHub Pages HTTPS 本機託管模組"""

from __future__ import annotations

import io
import logging
import os
import shutil
from typing import Any, Dict, Sequence

LOGGER = logging.getLogger(__name__)

MEDIA_REL_ROOT = "data/daily-media"


def reset_daily_media_dir(project_root: str) -> str:
    """每日覆蓋清空舊期媒體資料夾，確保 GitHub 倉庫容量精簡不膨脹"""
    media_root = os.path.join(project_root, MEDIA_REL_ROOT)
    if os.path.isdir(media_root):
        shutil.rmtree(media_root)
    os.makedirs(os.path.join(media_root, "posters"), exist_ok=True)
    os.makedirs(os.path.join(media_root, "items"), exist_ok=True)
    return media_root


def _open_rgb_image(raw_bytes: bytes):
    from PIL import Image

    img = Image.open(io.BytesIO(raw_bytes))
    if img.mode in ("RGBA", "LA", "P"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        converted = img.convert("RGBA")
        bg.paste(converted, mask=converted.split()[-1])
        return bg
    return img.convert("RGB")


def save_poster_image(
    raw_bytes: bytes,
    poster_id: str,
    project_root: str,
    max_width: int = 1400,
    quality: int = 82,
) -> Dict[str, Any] | None:
    """壓縮並儲存原版高畫質 DM 海報圖供 iPhone PWA 畫廊全螢幕瀏覽"""
    try:
        from PIL import Image

        img = _open_rgb_image(raw_bytes)
        w, h = img.size
        if w < 220 or h < 180:
            return None

        if w > max_width:
            new_h = int(round(h * (max_width / w)))
            img = img.resize((max_width, new_h), Image.Resampling.LANCZOS)
            w, h = img.size

        posters_dir = os.path.join(project_root, MEDIA_REL_ROOT, "posters")
        os.makedirs(posters_dir, exist_ok=True)
        filename = f"{poster_id}.jpg"
        abs_path = os.path.join(posters_dir, filename)
        img.save(abs_path, format="JPEG", quality=quality, optimize=True)

        return {
            "abs_path": abs_path,
            "rel_url": f"./{MEDIA_REL_ROOT}/posters/{filename}",
            "width": w,
            "height": h,
            "size_kb": round(os.path.getsize(abs_path) / 1024, 1),
        }
    except Exception as exc:
        LOGGER.warning("Failed to save poster %s: %s", poster_id, exc)
        return None


def crop_item_from_poster(
    poster_abs_path: str,
    bbox_1000: Sequence[float] | None,
    item_slug: str,
    project_root: str,
    max_dim: int = 440,
    quality: int = 82,
) -> str:
    """
    依據 Gemini 回傳的正規化座標 [ymin, xmin, ymax, xmax] (0..1000)
    從原版 DM 海報自動裁切單品縮圖並存至 data/daily-media/items/。
    若座標無效則回傳空字串，由上層回退使用所屬海報縮圖。
    """
    if not poster_abs_path or not os.path.isfile(poster_abs_path):
        return ""
    if not isinstance(bbox_1000, (list, tuple)) or len(bbox_1000) != 4:
        return ""

    try:
        ymin, xmin, ymax, xmax = [float(v) for v in bbox_1000]
    except (TypeError, ValueError):
        return ""

    # 合理性防呆校驗：避免過小噪點或整張海報重複裁切
    if not (0 <= ymin < ymax <= 1000 and 0 <= xmin < xmax <= 1000):
        return ""
    box_h = ymax - ymin
    box_w = xmax - xmin
    if box_h < 45 or box_w < 45:
        return ""
    if box_h > 920 and box_w > 920:
        return ""

    try:
        from PIL import Image

        with Image.open(poster_abs_path) as img:
            w, h = img.size
            pad_y = box_h * 0.04
            pad_x = box_w * 0.04
            left = max(0, int(round(((xmin - pad_x) / 1000.0) * w)))
            top = max(0, int(round(((ymin - pad_y) / 1000.0) * h)))
            right = min(w, int(round(((xmax + pad_x) / 1000.0) * w)))
            bottom = min(h, int(round(((ymax + pad_y) / 1000.0) * h)))

            if right - left < 40 or bottom - top < 40:
                return ""

            cropped = img.crop((left, top, right, bottom)).convert("RGB")
            cropped.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

            items_dir = os.path.join(project_root, MEDIA_REL_ROOT, "items")
            os.makedirs(items_dir, exist_ok=True)
            filename = f"{item_slug}.jpg"
            out_path = os.path.join(items_dir, filename)
            cropped.save(out_path, format="JPEG", quality=quality, optimize=True)
            return f"./{MEDIA_REL_ROOT}/items/{filename}"
    except Exception as exc:
        LOGGER.warning("Failed to crop item %s from %s: %s", item_slug, poster_abs_path, exc)
        return ""


def save_product_thumbnail(
    raw_bytes: bytes,
    item_slug: str,
    project_root: str,
    max_dim: int = 440,
    quality: int = 80,
) -> str:
    """壓縮並儲存單一商品圖片（百佳、萬寧、屈臣氏等），100% HTTPS 不破圖"""
    try:
        from PIL import Image

        img = _open_rgb_image(raw_bytes)
        w, h = img.size
        if w < 60 or h < 60:
            return ""
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

        items_dir = os.path.join(project_root, MEDIA_REL_ROOT, "items")
        os.makedirs(items_dir, exist_ok=True)
        filename = f"{item_slug}.jpg"
        out_path = os.path.join(items_dir, filename)
        img.save(out_path, format="JPEG", quality=quality, optimize=True)
        return f"./{MEDIA_REL_ROOT}/items/{filename}"
    except Exception as exc:
        LOGGER.warning("Failed to save product thumbnail %s: %s", item_slug, exc)
        return ""

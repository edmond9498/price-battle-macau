#!/usr/bin/env python3
"""
澳門超市格價王 - 每日精確特價數據抓取、DM 單品裁切與總本核對主腳本
供 GitHub Actions 每日澳門時間 08:00 定時執行，亦支援 `--dry-run` 本地離線測試。
"""

from __future__ import annotations

import argparse
import io
import json
import logging
import os
import sys
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(CURRENT_DIR)
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from scraper.analyzer import analyze_promos_with_gemini, audit_and_build_daily_report
from scraper.media import crop_item_from_poster, reset_daily_media_dir, save_poster_image
from scraper.sources import collect_all_sources

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
LOGGER = logging.getLogger(__name__)
MACAU_TZ = timezone(timedelta(hours=8))


def _call_gas(gas_url: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    import requests

    resp = requests.post(
        gas_url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "text/plain;charset=utf-8"},
        allow_redirects=True,
        timeout=90,
    )
    resp.raise_for_status()
    result = resp.json()
    if not result.get("ok"):
        raise RuntimeError(f"GAS API Error ({result.get('code')}): {result.get('error')}")
    return result.get("data") or {}


def run_dry_run() -> Dict[str, Any]:
    """純離線模擬測試：驗證 Pillow 海報壓縮／座標裁切、精確過濾與總本破底價數學核對"""
    from PIL import Image

    today = datetime.now(MACAU_TZ).strftime("%Y-%m-%d")
    # 在暫存記憶體建立一張模擬 DM 海報驗證壓縮與裁切邏輯（不弄髒專案正式資料夾）
    buf = io.BytesIO()
    Image.new("RGB", (800, 1000), (240, 253, 244)).save(buf, format="JPEG")
    dummy_bytes = buf.getvalue()

    import tempfile

    with tempfile.TemporaryDirectory() as tmp_root:
        reset_daily_media_dir(tmp_root)
        saved_poster = save_poster_image(dummy_bytes, "poster-01", tmp_root)
        assert saved_poster is not None
        cropped_url = crop_item_from_poster(saved_poster["abs_path"], [100, 50, 450, 480], "crop-001", tmp_root)
        assert cropped_url.endswith("crop-001.jpg")

        sample_master: List[Dict[str, Any]] = [
            {
                "itemId": "ITEM-0001",
                "category": "飲品乳製",
                "name": "維他檸檬茶（原味）",
                "spec": "250ml x 6包",
                "lowestPrice": 16.5,
                "lowestStore": "來來",
            },
            {
                "itemId": "ITEM-0002",
                "category": "糧油麵食",
                "name": "出前一丁麻油味即食麵",
                "spec": "100g x 5包裝",
                "lowestPrice": 19.5,
                "lowestStore": "新苗",
            },
        ]

        simulated_items = [
            {
                "store": "來來",
                "category": "糧油麵食",
                "name": "出前一丁麻油味即食麵",
                "spec": "100g x 5包裝",
                "effectivePrice": 17.9,
                "originalPrice": 21.5,
                "promoCondition": "雙週DM特價",
                "validUntil": today,
                "matchedItemId": "ITEM-0002",
                "posterId": "poster-01",
                "posterImageUrl": saved_poster["rel_url"],
                "imageUrl": cropped_url,
            },
            {
                "store": "百佳/TASTE",
                "category": "飲品乳製",
                "name": "維他檸檬茶（原味）",
                "spec": "250ml x 6包",
                "effectivePrice": 18.0,
                "promoCondition": "單件價",
                "matchedItemId": "ITEM-0001",
            },
            {
                # 故意塞入無價格的模糊標題，必須被嚴格過濾掉
                "store": "來來",
                "name": "每月筍貨派對優惠推廣",
                "effectivePrice": 0,
            },
        ]

        verified = audit_and_build_daily_report(
            raw_items=simulated_items,
            posters_meta=[
                {
                    "posterId": "poster-01",
                    "store": "來來",
                    "title": "來來雙週特價 DM",
                    "imageUrl": saved_poster["rel_url"],
                }
            ],
            store_wide_offers=[{"store": "來來", "title": "MPay 週末滿 $200 即減 $10", "validUntil": today}],
            master_items=sample_master,
            report_date=today,
        )

    print(json.dumps(verified, ensure_ascii=False, indent=2))
    return verified


def run_live() -> None:
    gas_url = os.environ.get("GAS_WEBAPP_URL", "").strip()
    automation_secret = os.environ.get("AUTOMATION_SECRET", "").strip()
    gemini_api_key = os.environ.get("GEMINI_API_KEY", "").strip()

    missing = [
        name
        for name, val in [
            ("GAS_WEBAPP_URL", gas_url),
            ("AUTOMATION_SECRET", automation_secret),
            ("GEMINI_API_KEY", gemini_api_key),
        ]
        if not val
    ]
    if missing:
        raise SystemExit(f"缺少必要環境變數（GitHub Secrets）：{', '.join(missing)}")

    LOGGER.info("1/5 正在從 Google Sheets 拉取物品總本...")
    master_resp = _call_gas(
        gas_url,
        {"action": "automation_get_items", "automationSecret": automation_secret},
    )
    master_items = master_resp.get("items") or []
    LOGGER.info("已載入 %d 項總本貨品", len(master_items))

    LOGGER.info("2/5 清空上期日報圖片資料夾 (data/daily-media/)...")
    reset_daily_media_dir(PROJECT_ROOT)

    LOGGER.info("3/5 正在深度抓取澳門超市、本地連鎖、藥房與消委會促銷頁面及 DM 原版海報...")
    scraped_bundle = collect_all_sources(max_posters=10)
    LOGGER.info(
        "抓取完成：%d 個文字頁、%d 張高畫質 DM 海報、%d 張商品卡片、%d 個來源略過",
        len(scraped_bundle["pages"]),
        len(scraped_bundle["posters"]),
        len(scraped_bundle["product_cards"]),
        len(scraped_bundle["errors"]),
    )

    LOGGER.info("4/5 正在逐張以 Gemini 3.8 Flash 解析精確標價、裁切單品縮圖並核對總本...")
    report = analyze_promos_with_gemini(scraped_bundle, master_items, gemini_api_key, PROJECT_ROOT)
    LOGGER.info(
        "解析完成：收錄 %d 件精確特價品、%d 件破底價提醒、%d 張原版海報、%d 則全店滿減小貼士",
        len(report["promoItems"]),
        len(report["lowerPriceAlerts"]),
        len(report["posters"]),
        len(report["storeWideOffers"]),
    )

    LOGGER.info("5/5 正在將「每日特價明細」覆蓋寫入 Google Sheets 並同步雙軌提示...")
    pub_resp = _call_gas(
        gas_url,
        {
            "action": "automation_publish_report",
            "automationSecret": automation_secret,
            "report": report,
        },
    )
    LOGGER.info("發布成功：%s", json.dumps(pub_resp, ensure_ascii=False))


def main() -> None:
    parser = argparse.ArgumentParser(description="澳門超市格價王每日精確特價與海報裁切爬蟲")
    parser.add_argument("--dry-run", action="store_true", help="離線模擬執行並驗證壓縮裁切與輸出 JSON")
    args = parser.parse_args()

    if args.dry_run:
        run_dry_run()
    else:
        run_live()


if __name__ == "__main__":
    main()

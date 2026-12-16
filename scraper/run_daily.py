#!/usr/bin/env python3
"""
澳門超市格價王 - 每日澳門零售優惠搜尋與總本核對主腳本
供 GitHub Actions 每日澳門時間 08:00 定時執行，亦支援 `--dry-run` 本地離線測試。
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

# 允許以 `python scraper/run_daily.py` 直接執行
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(CURRENT_DIR)
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from scraper.analyzer import analyze_promos_with_gemini, validate_and_enrich_alerts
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
        timeout=60,
    )
    resp.raise_for_status()
    result = resp.json()
    if not result.get("ok"):
        raise RuntimeError(f"GAS API Error ({result.get('code')}): {result.get('error')}")
    return result.get("data") or {}


def run_dry_run() -> Dict[str, Any]:
    """純離線模擬測試：驗證資料結構契約與確定性破底價數學核對邏輯"""
    today = datetime.now(MACAU_TZ).strftime("%Y-%m-%d")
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

    simulated_ai_raw = {
        "date": today,
        "lowerPriceAlerts": [
            {
                "itemId": "ITEM-0002",
                "itemName": "出前一丁麻油味即食麵",
                "spec": "100g x 5包裝",
                "onlinePrice": 17.9,
                "onlineStore": "來來",
                "promoCondition": "雙週DM特價",
                "validUntil": today,
            },
            {
                # 故意塞入沒有更便宜的價格，驗證校驗層會過濾掉
                "itemId": "ITEM-0001",
                "itemName": "維他檸檬茶（原味）",
                "spec": "250ml x 6包",
                "onlinePrice": 18.0,
                "onlineStore": "百佳/TASTE",
                "promoCondition": "單件價",
                "validUntil": today,
            },
        ],
        "storeSummaries": [
            {
                "store": "來來",
                "highlights": ["[Dry-Run] 雙週 DM 特價：出前一丁 5包裝 $17.9"],
                "sourceUrl": "https://www.royalsupermarket.com.mo",
            }
        ],
    }

    verified = validate_and_enrich_alerts(simulated_ai_raw, sample_master, report_date=today)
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

    LOGGER.info("1/4 正在從 Google Sheets 拉取物品總本...")
    master_resp = _call_gas(
        gas_url,
        {"action": "automation_get_items", "automationSecret": automation_secret},
    )
    master_items = master_resp.get("items") or []
    LOGGER.info("已載入 %d 項總本貨品", len(master_items))

    LOGGER.info("2/4 正在抓取澳門超市、本地連鎖、藥房與消委會最新優惠及 DM 海報...")
    scraped_bundle = collect_all_sources(max_flyer_images=6)
    LOGGER.info(
        "抓取完成：%d 個來源頁面、%d 張 DM 海報圖、%d 個來源逾時/略過",
        len(scraped_bundle["pages"]),
        len(scraped_bundle["flyer_images"]),
        len(scraped_bundle["errors"]),
    )

    LOGGER.info("3/4 正在使用 Gemini 免費層解析海報並核對物品總本...")
    report = analyze_promos_with_gemini(scraped_bundle, master_items, gemini_api_key)
    LOGGER.info(
        "核對完成：發現 %d 項破底價貨品，整理 %d 組零售點優惠摘要",
        len(report["lowerPriceAlerts"]),
        len(report["storeSummaries"]),
    )

    LOGGER.info("4/4 正在將日報與雙軌網上特價提示寫回 Google Sheets...")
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
    parser = argparse.ArgumentParser(description="澳門超市格價王每日優惠爬蟲與總本核對")
    parser.add_argument("--dry-run", action="store_true", help="離線模擬執行並驗證輸出 JSON 結構")
    args = parser.parse_args()

    if args.dry_run:
        run_dry_run()
    else:
        run_live()


if __name__ == "__main__":
    main()

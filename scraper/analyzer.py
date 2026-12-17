"""Gemini 視覺與語意優惠解析 ＋ 確定性 Python 破底價二次數學核對引擎"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

MACAU_TZ = timezone(timedelta(hours=8))


def _to_float(value: Any) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    cleaned = re.sub(r"[^0-9.\-]", "", str(value or ""))
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def _strip_json_fences(raw_text: str) -> str:
    cleaned = re.sub(r"^```(?:json)?\s*", "", str(raw_text or "").strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    return cleaned


def validate_and_enrich_alerts(
    raw_report: Dict[str, Any],
    master_items: List[Dict[str, Any]],
    report_date: str | None = None,
) -> Dict[str, Any]:
    """
    對 AI 輸出的優惠日報進行確定性二次校驗：
    1. 僅保留真正在物品總本中存在且 onlinePrice < masterLowestPrice（或總本原價為 0）的項目。
    2. 由 Python 精確重算 savedAmount = round(masterLowestPrice - onlinePrice, 2)，杜絕 AI 算錯減法。
    3. 按 (itemId, onlineStore) 去重並依節省金額由高至低排序。
    """
    now_macau = datetime.now(MACAU_TZ)
    date_str = report_date or raw_report.get("date") or now_macau.strftime("%Y-%m-%d")
    generated_at = raw_report.get("generatedAt") or now_macau.strftime("%Y-%m-%d %H:%M (澳門時間)")

    master_by_id = {str(item.get("itemId", "")).strip(): item for item in master_items if item.get("itemId")}
    master_by_name = {str(item.get("name", "")).strip().lower(): item for item in master_items if item.get("name")}

    dedup: Dict[tuple, Dict[str, Any]] = {}
    for candidate in raw_report.get("lowerPriceAlerts") or []:
        if not isinstance(candidate, dict):
            continue
        item_id = str(candidate.get("itemId") or "").strip()
        master = master_by_id.get(item_id)
        if not master:
            cname = str(candidate.get("itemName") or "").strip().lower()
            master = master_by_name.get(cname)
        if not master:
            continue

        online_price = round(_to_float(candidate.get("onlinePrice")), 2)
        if online_price <= 0:
            continue

        master_lowest = round(_to_float(master.get("lowestPrice")), 2)
        if master_lowest > 0 and online_price >= master_lowest - 0.005:
            # 嚴格過濾：網上價沒有真正低於總本實測最低價，不列入破底價提醒
            continue

        saved_amount = round(master_lowest - online_price, 2) if master_lowest > 0 else 0.0
        store = str(candidate.get("onlineStore") or "網上優惠").strip()
        key = (master["itemId"], store)

        normalized = {
            "itemId": master["itemId"],
            "itemName": str(master.get("name") or candidate.get("itemName") or ""),
            "spec": str(master.get("spec") or candidate.get("spec") or ""),
            "masterLowestPrice": master_lowest,
            "masterLowestStore": str(master.get("lowestStore") or ""),
            "onlinePrice": online_price,
            "onlineStore": store,
            "promoCondition": str(candidate.get("promoCondition") or "網上特價").strip(),
            "validUntil": str(candidate.get("validUntil") or "").strip(),
            "savedAmount": saved_amount,
        }

        if key not in dedup or normalized["onlinePrice"] < dedup[key]["onlinePrice"]:
            dedup[key] = normalized

    verified_alerts = sorted(dedup.values(), key=lambda x: (-x["savedAmount"], x["onlinePrice"]))

    clean_summaries: List[Dict[str, Any]] = []
    for summary in raw_report.get("storeSummaries") or []:
        if not isinstance(summary, dict):
            continue
        store_name = str(summary.get("store") or "").strip()
        highlights = [str(h).strip() for h in (summary.get("highlights") or []) if str(h).strip()]
        if store_name and highlights:
            clean_summaries.append(
                {
                    "store": store_name,
                    "highlights": highlights[:8],
                    "sourceUrl": str(summary.get("sourceUrl") or "").strip(),
                }
            )

    plain_summary = str(raw_report.get("plainSummary") or "").strip()
    if not plain_summary:
        if verified_alerts:
            top = verified_alerts[0]
            plain_summary = (
                f"今日共核對出 {len(verified_alerts)} 項破底價貨品，"
                f"最抵為【{top['onlineStore']}】{top['itemName']} ${top['onlinePrice']:.2f}（慳 ${top['savedAmount']:.2f}）。"
            )
        else:
            plain_summary = f"今日已彙整 {len(clean_summaries)} 組本澳零售點最新優惠，暫未發現低於總本實測最低價的貨品。"

    return {
        "date": date_str,
        "generatedAt": generated_at,
        "lowerPriceAlerts": verified_alerts,
        "storeSummaries": clean_summaries,
        "plainSummary": plain_summary,
    }


def analyze_promos_with_gemini(
    scraped_bundle: Dict[str, Any],
    master_items: List[Dict[str, Any]],
    api_key: str,
) -> Dict[str, Any]:
    """將今日抓到的澳門零售文字與 DM 海報圖片交由 Gemini Flash 免費層解讀，並核對物品總本"""
    import requests

    now_macau = datetime.now(MACAU_TZ)
    today_str = now_macau.strftime("%Y-%m-%d")

    pages_digest = []
    for page in scraped_bundle.get("pages") or []:
        text = str(page.get("text") or "").strip()
        if text:
            pages_digest.append(f"【{page['store']}】({page.get('url', '')})\n{text[:2200]}")

    prompt = "\n".join(
        [
            f"今天是澳門時間 {today_str}。你是「澳門超市格價王」的每日優惠研究員與核價員。",
            "請綜合以下抓取到的澳門超市、本地連鎖、藥房及消委會公開資訊，以及隨附的宣傳單張（DM）圖片：",
            "1. 整理出本澳各零售點今日最值得留意的特價優惠、多件折算價與電子支付/會員滿減優惠。",
            "2. 嚴格逐一核對使用者的「物品總本」清單（僅限同款、同規格或可明確對應包裝者）：找出任何「折算後單件入手價」確實低於總本 `lowestPrice` 的貨品！",
            "3. 請務必只回傳嚴格 JSON 物件，格式如下：",
            "{",
            f'  "date": "{today_str}",',
            '  "lowerPriceAlerts": [',
            "    {",
            '      "itemId": "對應總本的 itemId",',
            '      "itemName": "總本商品名稱",',
            '      "spec": "規格",',
            '      "onlinePrice": 折算後單件入手價數字,',
            '      "onlineStore": "來來 / 新苗 / 百佳/TASTE / 泰豐 / 宏基 / 大昌食品 / 成昌 / 非凡藥房 / 便民藥房 / 萬寧 / 屈臣氏 / 其他店舖",',
            '      "promoCondition": "例：雙週DM特價 / 買2件平均價 / 會員價",',
            '      "validUntil": "有效期YYYY-MM-DD或文字（若無可留空）"',
            "    }",
            "  ],",
            '  "storeSummaries": [',
            "    {",
            '      "store": "店舖名稱",',
            '      "highlights": ["精簡優惠重點1（含價格與條件）", "精簡優惠重點2"],',
            '      "sourceUrl": "對應網址"',
            "    }",
            "  ],",
            '  "plainSummary": "一句話總結今日日報重點（繁體中文）"',
            "}",
            "",
            "=== 使用者物品總本（待核對最低價） ===",
            json.dumps(master_items[:150], ensure_ascii=False),
            "",
            "=== 今日抓取之本澳零售點公開資訊 ===",
            "\n\n".join(pages_digest) if pages_digest else "（網頁抓取暫無文字，請依據附圖與今日澳門超市常見公開優惠整理，若無確鑿低價請讓 lowerPriceAlerts 為空陣列。）",
        ]
    )

    parts: List[Dict[str, Any]] = [{"text": prompt}]
    for img in scraped_bundle.get("flyer_images") or []:
        parts.append({"text": f"以下為【{img.get('store', '澳門零售點')}】最新宣傳單張圖片，請讀出其中的商品與特價："})
        parts.append(
            {
                "inline_data": {
                    "mime_type": img.get("mime_type", "image/jpeg"),
                    "data": img["data_base64"],
                }
            }
        )

    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    models = ["gemini-3.8-flash", "gemini-flash-latest", "gemini-3.5-flash-lite"]
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    errors: List[str] = []
    for model in models:
        endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        resp = requests.post(endpoint, headers=headers, json=payload, timeout=120)
        if resp.status_code == 200:
            data = resp.json()
            candidates = data.get("candidates") or []
            if candidates:
                resp_parts = candidates[0].get("content", {}).get("parts") or []
                non_thought_texts = [
                    p.get("text", "")
                    for p in resp_parts
                    if isinstance(p, dict) and not p.get("thought") and p.get("text")
                ]
                text = non_thought_texts[-1] if non_thought_texts else ""
                if text:
                    raw_report = json.loads(_strip_json_fences(text))
                    return validate_and_enrich_alerts(raw_report, master_items, report_date=today_str)
            errors.append(f"{model}: empty candidate response")
        else:
            errors.append(f"{model} HTTP {resp.status_code}: {resp.text[:250]}")

    raise RuntimeError(f"Gemini 日報分析失敗：{' | '.join(errors)}")

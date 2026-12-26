"""Gemini 3.8 Flash 逐張 DM 海報視覺拆解、單品自動裁切與確定性總本破底價核對引擎"""

from __future__ import annotations

import base64
import json
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

from scraper.media import crop_item_from_poster, save_poster_image, save_product_thumbnail
from scraper.sources import download_image_bytes

LOGGER = logging.getLogger(__name__)
MACAU_TZ = timezone(timedelta(hours=8))

VALID_CATEGORIES = ["飲品乳製", "糧油麵食", "零食餅乾", "凍肉急凍", "藥房護理", "家居清潔", "其他"]
GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"]
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
ROUND_BACKOFF_SECONDS = (6, 15)
INTER_REQUEST_COOLDOWN_SECONDS = 3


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


def _normalize_text(text: str) -> str:
    return re.sub(r"[\s\-_/()（）【】\[\].,，。·x×\*]+", "", str(text or "").lower()).strip()


def _bigram_similarity(a: str, b: str) -> float:
    if len(a) < 2 or len(b) < 2:
        return 1.0 if a == b and a else 0.0
    ga = {a[i : i + 2] for i in range(len(a) - 1)}
    gb = {b[i : i + 2] for i in range(len(b) - 1)}
    hit = len(ga & gb)
    return (2.0 * hit) / (len(ga) + len(gb))


def _find_master_match(name: str, spec: str, candidate_id: str, master_items: List[Dict[str, Any]]) -> Dict[str, Any] | None:
    if candidate_id:
        for m in master_items:
            if str(m.get("itemId", "")).strip() == candidate_id.strip():
                return m

    t_name = _normalize_text(name)
    t_spec = _normalize_text(spec)
    if not t_name or not master_items:
        return None

    best = None
    best_score = 0
    for m in master_items:
        m_name = _normalize_text(m.get("name", ""))
        m_spec = _normalize_text(m.get("spec", ""))
        if not m_name:
            continue
        score = 0
        if m_name == t_name:
            score += 100
        elif m_name in t_name or t_name in m_name:
            score += 65
        else:
            score += int(round(_bigram_similarity(t_name, m_name) * 80))

        if t_spec and m_spec:
            if t_spec == m_spec:
                score += 25
            elif t_spec in m_spec or m_spec in t_spec:
                score += 12

        if score > best_score:
            best_score = score
            best = m

    return best if best_score >= 48 else None


def _call_gemini_json(
    parts: List[Dict[str, Any]],
    api_key: str,
    timeout: int = 45,
    models: List[str] | None = None,
) -> Dict[str, Any]:
    import requests

    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    model_order = models or GEMINI_MODELS
    errors: List[str] = []
    max_rounds = len(ROUND_BACKOFF_SECONDS) + 1

    # 橫向輪詢各模型（Round-Robin）：單一模型 503/逾時立刻切換下一個模型，絕不原地卡死數分鐘
    for round_idx in range(max_rounds):
        for model in model_order:
            gen_cfg: Dict[str, Any] = {
                "temperature": 0.1,
                "maxOutputTokens": 16384,
                "responseMimeType": "application/json",
            }
            if "3.8" in model or "latest" in model:
                gen_cfg["thinkingConfig"] = {"thinkingLevel": "low"}

            payload = {
                "contents": [{"parts": parts}],
                "generationConfig": gen_cfg,
            }
            endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

            try:
                resp = requests.post(endpoint, headers=headers, json=payload, timeout=timeout)
            except Exception as req_exc:
                errors.append(f"{model} (r{round_idx + 1}): {req_exc}")
                LOGGER.warning("  .. %s 連線逾時，立即切換備援模型...", model)
                continue

            if resp.status_code == 200:
                try:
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
                            return json.loads(_strip_json_fences(text))
                    errors.append(f"{model} (r{round_idx + 1}): empty candidate response")
                except Exception as parse_exc:
                    errors.append(f"{model} (r{round_idx + 1}): JSON parse error ({parse_exc})")
                continue

            errors.append(f"{model} HTTP {resp.status_code} (r{round_idx + 1}): {resp.text[:160]}")
            if resp.status_code in RETRYABLE_STATUS_CODES:
                LOGGER.warning("  .. %s 回傳 HTTP %d，立即切換備援模型...", model, resp.status_code)
                continue

        if round_idx < len(ROUND_BACKOFF_SECONDS):
            wait_s = ROUND_BACKOFF_SECONDS[round_idx]
            LOGGER.warning("  .. 本輪模型皆繁忙，等待 %ds 後進入第 %d 輪重試...", wait_s, round_idx + 2)
            time.sleep(wait_s)

    raise RuntimeError(f"Gemini 解析失敗：{' | '.join(errors)}")


def _extract_from_single_poster(
    poster: Dict[str, Any],
    master_items: List[Dict[str, Any]],
    api_key: str,
    today_str: str,
    models: List[str] | None = None,
) -> Dict[str, Any]:
    """對單張 DM 海報做詳盡視覺拆解，逐件列出所有清楚標價的貨品與 0..1000 裁切座標"""
    prompt = "\n".join(
        [
            f"今天是澳門時間 {today_str}。你正在閱讀【{poster['store']}】的一張超級市場／藥房宣傳單張（DM 海報）圖片。",
            "請極度仔細地逐件掃描整張圖片，把**每一個看得清名稱與具體價格數字 (MOP/HKD)** 的特價商品全部拆出來，不可籠統概括省略！",
            "規則：",
            "1. `promoItems` **嚴格只收錄有明確品名與具體數字價錢的單一商品**（例如「出前一丁麻油味 5包裝」$17.9）。若圖片是純主題大標題或全場滿減（沒有具體單品價錢），請放入 `storeWideOffers`，讓 `promoItems` 為空陣列。",
            "2. 若有多件優惠（如兩件 $30、買二送一），`effectivePrice` 填折算後單件入手價（例 15.0），`promoCondition` 填「買2件共$30」；`originalPrice` 填原價或單買價（沒有則填 null）。",
            "3. 請為每件商品提供它在海報圖片中對應商品圖／卡片區塊的正規化座標 `bbox`: `[ymin, xmin, ymax, xmax]`（數值範圍 0 到 1000，方便我們裁切單品縮圖）。",
            "4. 若該商品與下方使用者「物品總本」是同款同規格，填入 `matchedItemId`，否則留空字串。",
            "請只回傳嚴格 JSON：",
            "{",
            '  "posterTitle": "這張海報的簡短標題（例：來來雙週特價推介）",',
            '  "promoItems": [',
            "    {",
            '      "name": "商品繁體中文完整名稱（含品牌口味）",',
            '      "spec": "規格容量（例：250ml x 6包 / 5kg）",',
            '      "category": "飲品乳製|糧油麵食|零食餅乾|凍肉急凍|藥房護理|家居清潔|其他",',
            '      "effectivePrice": 16.5,',
            '      "originalPrice": 19.9,',
            '      "promoCondition": "單件價 / 買2件共$33 / 會員價",',
            '      "validUntil": "2026-12-31 或空字串",',
            '      "matchedItemId": "",',
            '      "bbox": [120, 40, 460, 340]',
            "    }",
            "  ],",
            '  "storeWideOffers": [',
            '    { "store": "店舖名", "title": "滿減或支付優惠簡述（例：MPay 週末滿$200減$10）", "validUntil": "" }',
            "  ]",
            "}",
            "",
            "使用者物品總本（供配對 matchedItemId）：",
            json.dumps(master_items[:120], ensure_ascii=False),
        ]
    )

    parts = [
        {"text": prompt},
        {
            "inline_data": {
                "mime_type": poster.get("mime_type", "image/jpeg"),
                "data": poster["data_base64"],
            }
        },
    ]
    return _call_gemini_json(parts, api_key, timeout=45, models=models)


def _extract_from_pages_and_cards(
    pages: List[Dict[str, Any]],
    product_cards: List[Dict[str, Any]],
    master_items: List[Dict[str, Any]],
    api_key: str,
    today_str: str,
) -> Dict[str, Any]:
    """從抓到的促銷商品卡片 DOM 與網頁文字中萃取有精確價格的商品及全店滿減小貼士"""
    cards_digest = [
        {
            "cardIndex": idx,
            "store": c.get("store", ""),
            "text": c.get("rawText", "")[:220],
            "hasImage": bool(c.get("sourceImageUrl")),
        }
        for idx, c in enumerate(product_cards[:60])
    ]

    pages_digest = []
    for p in pages:
        txt = str(p.get("text") or "").strip()
        if txt:
            pages_digest.append(f"【{p.get('store', '澳門零售')} - {p.get('title', '')}】\n{txt[:1800]}")

    if not cards_digest and not pages_digest:
        return {"promoItems": [], "storeWideOffers": []}

    prompt = "\n".join(
        [
            f"今天是澳門時間 {today_str}。請從以下澳門超市／藥房／消委會抓取的促銷商品卡片與文字中，萃取出所有**具備明確商品名稱與精確金額數字 (MOP/HKD)** 的特價商品。",
            "規則：",
            "1. `promoItems` **嚴格只收錄有明確品名＋具體價錢數字的商品**，絕不可虛構價錢，絕不可把無價錢的新聞標題塞進 `promoItems`。",
            "2. 若資料來自 `productCards`，請填入對應的 `cardIndex`（整數）以便我們自動掛載該商品的單品圖片！",
            "3. 全店型滿減、支付優惠、會員日（無單品標價）請歸入 `storeWideOffers`。",
            "只回傳嚴格 JSON：",
            "{",
            '  "promoItems": [',
            "    {",
            '      "store": "來來|新苗|百佳/TASTE|泰豐|宏基|大昌食品|成昌|非凡藥房|便民藥房|萬寧|屈臣氏|消委會物價情報站|其他店舖",',
            '      "name": "商品完整名稱",',
            '      "spec": "規格包裝",',
            '      "category": "飲品乳製|糧油麵食|零食餅乾|凍肉急凍|藥房護理|家居清潔|其他",',
            '      "effectivePrice": 17.9,',
            '      "originalPrice": 21.0,',
            '      "promoCondition": "單件價 / 買2件共$35 / 易賞錢會員價",',
            '      "validUntil": "",',
            '      "matchedItemId": "",',
            '      "cardIndex": 0',
            "    }",
            "  ],",
            '  "storeWideOffers": [',
            '    { "store": "店舖名", "title": "全店滿減／支付／會員日簡短重點", "validUntil": "" }',
            "  ]",
            "}",
            "",
            "=== 物品總本（供配對） ===",
            json.dumps(master_items[:120], ensure_ascii=False),
            "",
            "=== 抓到的促銷商品卡片（帶 cardIndex） ===",
            json.dumps(cards_digest, ensure_ascii=False),
            "",
            "=== 抓到的澳門零售與消委會文字 ===",
            "\n\n".join(pages_digest[:12]),
        ]
    )

    return _call_gemini_json([{"text": prompt}], api_key)


def audit_and_build_daily_report(
    raw_items: List[Dict[str, Any]],
    posters_meta: List[Dict[str, Any]],
    store_wide_offers: List[Dict[str, Any]],
    master_items: List[Dict[str, Any]],
    report_date: str | None = None,
) -> Dict[str, Any]:
    """
    確定性 Python 二次校驗與報表組裝：
    1. 嚴格過濾所有無品名或無精確價格（effectivePrice <= 0）的項目。
    2. 按 (store, normalized_name, normalized_spec) 去重，保留較低價或有單品縮圖者。
    3. 精確與物品總本比對，重算 savedAmount = round(masterLowestPrice - effectivePrice, 2)。
    4. 完全不輸出外部跳轉連結（零連結設計）。
    """
    now_macau = datetime.now(MACAU_TZ)
    date_str = report_date or now_macau.strftime("%Y-%m-%d")
    generated_at = now_macau.strftime("%Y-%m-%d %H:%M (澳門時間)")

    dedup: Dict[tuple, Dict[str, Any]] = {}
    for raw in raw_items or []:
        if not isinstance(raw, dict):
            continue
        effective = round(_to_float(raw.get("effectivePrice")), 2)
        if effective <= 0:
            continue

        raw_name = str(raw.get("name") or "").strip()
        raw_spec = str(raw.get("spec") or "").strip()
        master = _find_master_match(raw_name, raw_spec, str(raw.get("matchedItemId") or ""), master_items)
        name = raw_name or (str(master.get("name") or "").strip() if master else "")
        spec = raw_spec or (str(master.get("spec") or "").strip() if master else "")
        if not name:
            continue

        store = str(raw.get("store") or "其他店舖").strip()
        cat = str(raw.get("category") or (master.get("category") if master else "") or "其他").strip()
        if cat not in VALID_CATEGORIES:
            cat = "其他"

        orig = round(_to_float(raw.get("originalPrice")), 2)
        original_price = orig if orig > effective else None

        master_id = str(master.get("itemId", "")) if master else ""
        master_lowest = round(_to_float(master.get("lowestPrice")), 2) if master else 0.0
        master_store = str(master.get("lowestStore") or "") if master else ""

        is_lower = False
        saved_amount = 0.0
        audit_status = "未在總本"
        if master:
            if master_lowest <= 0:
                is_lower = True
                audit_status = "🆕 總本尚無實測價"
            elif effective < master_lowest - 0.005:
                is_lower = True
                saved_amount = round(master_lowest - effective, 2)
                audit_status = "🔥 破底價"
            elif abs(effective - master_lowest) <= 0.005:
                audit_status = "✅ 追平最低價"
            else:
                audit_status = "高於總本"

        image_url = str(raw.get("imageUrl") or "").strip()
        poster_url = str(raw.get("posterImageUrl") or "").strip()
        if not image_url and poster_url:
            image_url = poster_url

        item_obj = {
            "store": store,
            "category": cat,
            "name": name,
            "spec": spec,
            "effectivePrice": effective,
            "originalPrice": original_price,
            "promoCondition": str(raw.get("promoCondition") or "特價").strip(),
            "validUntil": str(raw.get("validUntil") or "").strip(),
            "imageUrl": image_url,
            "posterId": str(raw.get("posterId") or "").strip(),
            "posterImageUrl": poster_url,
            "matchedItemId": master_id,
            "masterLowestPrice": master_lowest if master else None,
            "masterLowestStore": master_store,
            "isLowerThanMaster": is_lower,
            "savedAmount": saved_amount,
            "auditStatus": audit_status,
        }

        key = (store, _normalize_text(name), _normalize_text(spec))
        prev = dedup.get(key)
        if not prev:
            dedup[key] = item_obj
        else:
            # 保留價格更低者；同價時保留有單品裁切圖者
            if item_obj["effectivePrice"] < prev["effectivePrice"] or (
                item_obj["effectivePrice"] == prev["effectivePrice"]
                and item_obj["imageUrl"]
                and not prev["imageUrl"]
            ):
                dedup[key] = item_obj

    sorted_items = sorted(
        dedup.values(),
        key=lambda x: (
            0 if x["isLowerThanMaster"] else 1,
            -x["savedAmount"],
            x["store"],
            x["effectivePrice"],
        ),
    )

    promo_items: List[Dict[str, Any]] = []
    lower_alerts: List[Dict[str, Any]] = []
    poster_counts: Dict[str, int] = {}

    for idx, item in enumerate(sorted_items, start=1):
        item_with_id = {"dealId": f"DEAL-{idx:03d}", **item}
        promo_items.append(item_with_id)
        if item["posterId"]:
            poster_counts[item["posterId"]] = poster_counts.get(item["posterId"], 0) + 1
        if item["isLowerThanMaster"] and item["matchedItemId"]:
            lower_alerts.append(
                {
                    "dealId": item_with_id["dealId"],
                    "itemId": item["matchedItemId"],
                    "itemName": item["name"],
                    "spec": item["spec"],
                    "masterLowestPrice": item["masterLowestPrice"] or 0.0,
                    "masterLowestStore": item["masterLowestStore"],
                    "onlinePrice": item["effectivePrice"],
                    "onlineStore": item["store"],
                    "promoCondition": item["promoCondition"],
                    "validUntil": item["validUntil"],
                    "savedAmount": item["savedAmount"],
                    "imageUrl": item["imageUrl"],
                    "posterImageUrl": item["posterImageUrl"],
                }
            )

    clean_posters = []
    for p in posters_meta or []:
        if not p.get("imageUrl"):
            continue
        pid = str(p.get("posterId") or "")
        clean_posters.append(
            {
                "posterId": pid,
                "store": str(p.get("store") or "澳門超市"),
                "title": str(p.get("title") or "最新宣傳海報"),
                "imageUrl": str(p.get("imageUrl")),
                "itemCount": poster_counts.get(pid, 0),
            }
        )

    # 去重全店滿減／支付小貼士
    clean_offers: List[Dict[str, Any]] = []
    seen_offers = set()
    for off in store_wide_offers or []:
        if not isinstance(off, dict):
            continue
        title = str(off.get("title") or "").strip()
        store = str(off.get("store") or "澳門零售").strip()
        if not title:
            continue
        key = (store, _normalize_text(title))
        if key in seen_offers:
            continue
        seen_offers.add(key)
        clean_offers.append(
            {
                "store": store,
                "title": title,
                "validUntil": str(off.get("validUntil") or "").strip(),
            }
        )

    if lower_alerts:
        top = lower_alerts[0]
        plain_summary = (
            f"今日共收錄 {len(promo_items)} 件精確標價特價品與 {len(clean_posters)} 張原版 DM 海報，"
            f"核對出 {len(lower_alerts)} 件破底價貨品（最抵：【{top['onlineStore']}】{top['itemName']} "
            f"${top['onlinePrice']:.2f}，慳 ${top['savedAmount']:.2f}）。"
        )
    else:
        plain_summary = (
            f"今日共收錄 {len(promo_items)} 件精確標價特價品與 {len(clean_posters)} 張原版 DM 海報"
            f"（暫未發現低於物品總本實測最低價的貨品）。"
        )

    return {
        "date": date_str,
        "generatedAt": generated_at,
        "promoItems": promo_items,
        "lowerPriceAlerts": lower_alerts,
        "posters": clean_posters,
        "storeWideOffers": clean_offers[:15],
        "plainSummary": plain_summary,
    }


def validate_and_enrich_alerts(
    raw_report: Dict[str, Any],
    master_items: List[Dict[str, Any]],
    report_date: str | None = None,
) -> Dict[str, Any]:
    """向下相容介面：將舊格式或精簡測試資料轉入 audit_and_build_daily_report 統一驗證"""
    raw_items = list(raw_report.get("promoItems") or [])
    for alert in raw_report.get("lowerPriceAlerts") or []:
        if not isinstance(alert, dict):
            continue
        raw_items.append(
            {
                "store": alert.get("onlineStore", "網上優惠"),
                "name": alert.get("itemName") or alert.get("name") or "",
                "spec": alert.get("spec") or "",
                "category": alert.get("category") or "其他",
                "effectivePrice": alert.get("onlinePrice"),
                "originalPrice": alert.get("originalPrice"),
                "promoCondition": alert.get("promoCondition") or "網上特價",
                "validUntil": alert.get("validUntil") or "",
                "matchedItemId": alert.get("itemId") or "",
                "imageUrl": alert.get("imageUrl") or "",
                "posterImageUrl": alert.get("posterImageUrl") or "",
            }
        )

    return audit_and_build_daily_report(
        raw_items=raw_items,
        posters_meta=raw_report.get("posters") or [],
        store_wide_offers=raw_report.get("storeWideOffers") or [],
        master_items=master_items,
        report_date=report_date or raw_report.get("date"),
    )


def analyze_promos_with_gemini(
    scraped_bundle: Dict[str, Any],
    master_items: List[Dict[str, Any]],
    api_key: str,
    project_root: str,
) -> Dict[str, Any]:
    """
    主視覺與精確數據萃取管線：
    1. 將每張抓到的 DM 海報壓縮存入 data/daily-media/posters/
    2. 逐張呼叫 Gemini 3.8 Flash 拆出海報上每件標價貨品與 bbox，並用 Pillow 自動裁切單品縮圖
    3. 萃取 DOM 促銷商品卡與消委會／本地連鎖／藥房文字中的精確標價品並下載壓縮單品縮圖
    4. 執行確定性 Python 去重與總本破底價數學核對
    """
    today_str = datetime.now(MACAU_TZ).strftime("%Y-%m-%d")
    all_raw_items: List[Dict[str, Any]] = []
    posters_meta: List[Dict[str, Any]] = []
    all_store_offers: List[Dict[str, Any]] = []
    crop_counter = 1

    # 1. 先將每張 DM 海報壓縮存檔，再逐張排隊＋冷卻間隔送給 Gemini，避開免費層併發 429/503 限流
    prepared_posters: List[Dict[str, Any]] = []
    for poster in scraped_bundle.get("posters") or []:
        saved = save_poster_image(poster["raw_bytes"], poster["posterId"], project_root, max_width=1280, quality=80)
        if not saved:
            continue
        with open(saved["abs_path"], "rb") as f:
            compact_b64 = base64.b64encode(f.read()).decode("ascii")
        prepared_posters.append(
            {
                "poster": {
                    **poster,
                    "mime_type": "image/jpeg",
                    "data_base64": compact_b64,
                },
                "saved": saved,
            }
        )

    poster_results: List[Dict[str, Any]] = []
    for idx, entry in enumerate(prepared_posters):
        if idx > 0:
            time.sleep(INTER_REQUEST_COOLDOWN_SECONDS)
        p = entry["poster"]
        saved = entry["saved"]
        LOGGER.info(
            "  -> [%d/%d] 正在解析海報 %s（%s，%.1f KB）...",
            idx + 1,
            len(prepared_posters),
            p["posterId"],
            p["store"],
            saved["size_kb"],
        )
        try:
            extracted = _extract_from_single_poster(p, master_items, api_key, today_str)
            # 若大型海報（>250KB）首次回傳 0 件，讓 gemini-3.8-flash 補做一次覆核以防漏抓
            if len(extracted.get("promoItems") or []) == 0 and saved["size_kb"] >= 250:
                LOGGER.info("  .. %s 首次拆出 0 件，改由 gemini-3.8-flash 補做覆核...", p["posterId"])
                try:
                    retry_ext = _extract_from_single_poster(
                        p, master_items, api_key, today_str, models=["gemini-3.8-flash"]
                    )
                    if len(retry_ext.get("promoItems") or []) > 0:
                        extracted = retry_ext
                except Exception as retry_exc:
                    LOGGER.warning("  .. 覆核略過 (%s): %s", p["posterId"], retry_exc)
            LOGGER.info(
                "  <- 完成 %s：拆出 %d 件特價品（標題：%s）",
                p["posterId"],
                len(extracted.get("promoItems") or []),
                extracted.get("posterTitle") or p["title"],
            )
            poster_results.append({"entry": entry, "extracted": extracted})
        except Exception as exc:
            LOGGER.warning("Poster vision extraction failed for %s: %s", p["posterId"], exc)
            poster_results.append({"entry": entry, "extracted": {}})

    # 最後文字／商品卡解析前也略作冷卻
    if prepared_posters:
        time.sleep(INTER_REQUEST_COOLDOWN_SECONDS)

    # 依 posterId 穩定排序後再做 Pillow 裁切
    poster_results.sort(key=lambda r: r["entry"]["poster"]["posterId"])
    for res in poster_results:
        poster = res["entry"]["poster"]
        saved = res["entry"]["saved"]
        extracted = res["extracted"] or {}
        poster_meta = {
            "posterId": poster["posterId"],
            "store": poster["store"],
            "title": str(extracted.get("posterTitle") or poster["title"]).strip(),
            "imageUrl": saved["rel_url"],
        }

        for item in extracted.get("promoItems") or []:
            if not isinstance(item, dict):
                continue
            cropped_url = crop_item_from_poster(
                saved["abs_path"],
                item.get("bbox"),
                f"crop-{crop_counter:03d}",
                project_root,
            )
            if cropped_url:
                crop_counter += 1
            all_raw_items.append(
                {
                    **item,
                    "store": poster["store"],
                    "posterId": poster["posterId"],
                    "posterImageUrl": saved["rel_url"],
                    "imageUrl": cropped_url or saved["rel_url"],
                }
            )

        for offer in extracted.get("storeWideOffers") or []:
            if isinstance(offer, dict):
                all_store_offers.append({"store": poster["store"], **offer})

        posters_meta.append(poster_meta)

    # 2. 處理百佳／萬寧／屈臣氏 DOM 單品卡與消委會／本地連鎖文字
    product_cards = scraped_bundle.get("product_cards") or []
    try:
        text_extracted = _extract_from_pages_and_cards(
            scraped_bundle.get("pages") or [],
            product_cards,
            master_items,
            api_key,
            today_str,
        )
        thumb_counter = 1
        for item in text_extracted.get("promoItems") or []:
            if not isinstance(item, dict):
                continue
            thumb_rel_url = ""
            c_idx = item.get("cardIndex")
            if isinstance(c_idx, int) and 0 <= c_idx < len(product_cards):
                src_img = product_cards[c_idx].get("sourceImageUrl")
                if src_img:
                    dl = download_image_bytes(src_img, timeout=10)
                    if dl:
                        thumb_rel_url = save_product_thumbnail(
                            dl["raw_bytes"],
                            f"prod-{thumb_counter:03d}",
                            project_root,
                        )
                        if thumb_rel_url:
                            thumb_counter += 1
            all_raw_items.append(
                {
                    **item,
                    "imageUrl": thumb_rel_url,
                    "posterId": "",
                    "posterImageUrl": "",
                }
            )

        for offer in text_extracted.get("storeWideOffers") or []:
            if isinstance(offer, dict):
                all_store_offers.append(offer)
    except Exception as exc:
        LOGGER.warning("Text/cards extraction failed: %s", exc)

    return audit_and_build_daily_report(
        raw_items=all_raw_items,
        posters_meta=posters_meta,
        store_wide_offers=all_store_offers,
        master_items=master_items,
        report_date=today_str,
    )

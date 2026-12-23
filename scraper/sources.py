"""澳門超市與藥房深度優惠爬蟲：自動鑽入 DM 海報頁與促銷商品列表抓取精確資料與原圖"""

from __future__ import annotations

import base64
import logging
import re
from typing import Any, Dict, List
from urllib.parse import quote_plus, urljoin, urlparse

LOGGER = logging.getLogger(__name__)

MACAU_DEEP_SOURCES = [
    {
        "store": "來來",
        "urls": [
            "https://www.royalsupermarket.com.mo",
        ],
        "subpage_pattern": r"(dm|promo|special|offer|leaflet|discount|news|event|特價|優惠|雙週|筍貨|推介)",
        "max_subpages": 3,
        "capture_posters": True,
        "capture_products": True,
    },
    {
        "store": "新苗",
        "urls": [
            "http://www.sanmiu.com",
        ],
        "subpage_pattern": r"(promo|offer|special|discount|news|sale|activity|優惠|促銷|特價|海報)",
        "max_subpages": 3,
        "capture_posters": True,
        "capture_products": True,
    },
    {
        "store": "百佳/TASTE",
        "urls": [
            "https://www.pns.hk/zh-hk/promotions",
            "https://www.pns.hk/zh-hk/hot-offers",
        ],
        "subpage_pattern": r"(promo|offer|hot|special|weekly|super)",
        "max_subpages": 1,
        "capture_posters": True,
        "capture_products": True,
    },
    {
        "store": "萬寧",
        "urls": [
            "https://www.mannings.com.hk/zh-hant/offers",
        ],
        "subpage_pattern": r"(offer|promo|hot|special|member)",
        "max_subpages": 1,
        "capture_posters": True,
        "capture_products": True,
    },
    {
        "store": "屈臣氏",
        "urls": [
            "https://www.watsons.com.hk/zh-hk/promo",
        ],
        "subpage_pattern": r"(promo|offer|hot|special)",
        "max_subpages": 1,
        "capture_posters": True,
        "capture_products": True,
    },
    {
        "store": "消委會物價情報站",
        "urls": [
            "https://www.consumer.gov.mo",
            "https://www.consumer.gov.mo/News/Report/Supermarket.aspx",
        ],
        "subpage_pattern": r"(supermarket|price|promo|survey|物價|超市|優惠|情報)",
        "max_subpages": 2,
        "capture_posters": False,
        "capture_products": False,
    },
]

MACAU_SEARCH_QUERIES = [
    ("來來/新苗/百佳", "澳門 來來 新苗 百佳 超市 特價 價錢 $ 2026"),
    ("本地連鎖超市", "澳門 泰豐 宏基 大昌食品 成昌 超市 特價 優惠 $"),
    ("澳門藥房護理", "澳門 非凡藥房 便民藥房 萬寧 屈臣氏 特價 優惠 $"),
]

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)


def _clean_text(raw: str, max_chars: int = 4500) -> str:
    text = re.sub(r"\s+", " ", raw or "").strip()
    return text[:max_chars]


def _looks_like_poster_image(img_url: str, alt_text: str = "", w: int = 0, h: int = 0) -> bool:
    if not img_url or img_url.strip().lower().startswith("data:"):
        return False
    hay = f"{img_url} {alt_text}".lower()
    if any(skip in hay for skip in ("logo", "icon", "favicon", "arrow", "sprite", "avatar", ".svg", "loading", "spacer")):
        return False
    if w >= 450 and h >= 320:
        return True
    return any(
        hint in hay
        for hint in ("dm", "promo", "offer", "poster", "flyer", "banner", "special", "sale", "leaflet", "特價", "優惠", "促銷", "筍貨")
    )


def download_image_bytes(url: str, timeout: int = 15, max_bytes: int = 4_000_000) -> Dict[str, Any] | None:
    if not url or not url.lower().startswith(("http://", "https://")):
        return None
    try:
        import requests

        resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=timeout)
        if resp.status_code != 200:
            return None
        content_type = resp.headers.get("Content-Type", "image/jpeg").split(";")[0].strip().lower()
        if not content_type.startswith("image/") or "svg" in content_type:
            return None
        if len(resp.content) < 8_000 or len(resp.content) > max_bytes:
            return None
        return {
            "url": url,
            "mime_type": content_type,
            "raw_bytes": resp.content,
            "data_base64": base64.b64encode(resp.content).decode("ascii"),
            "size_kb": round(len(resp.content) / 1024, 1),
        }
    except Exception as exc:
        LOGGER.warning("Failed to download image %s: %s", url, exc)
        return None


def _extract_dom_snapshot(page, base_url: str, store: str, subpage_pattern: str, capture_posters: bool, capture_products: bool) -> Dict[str, Any]:
    """在已載入的 Playwright 頁面中提取文字、DM 海報圖、商品卡片與站內優惠子頁連結"""
    # 捲動頁面觸發懶載入圖片與促銷清單
    try:
        page.evaluate("window.scrollTo(0, document.body.scrollHeight * 0.4)")
        page.wait_for_timeout(1200)
        page.evaluate("window.scrollTo(0, document.body.scrollHeight * 0.85)")
        page.wait_for_timeout(1200)
    except Exception:
        pass

    text = _clean_text(page.inner_text("body"), max_chars=4500)
    title = _clean_text(page.title() or store, max_chars=120)

    poster_urls: List[Dict[str, Any]] = []
    if capture_posters:
        imgs = page.eval_on_selector_all(
            "img",
            """(nodes) => nodes.map(n => ({
                src: n.currentSrc || n.getAttribute('src') || n.getAttribute('data-src') || n.getAttribute('data-original') || '',
                alt: n.getAttribute('alt') || n.getAttribute('title') || '',
                w: n.naturalWidth || n.clientWidth || 0,
                h: n.naturalHeight || n.clientHeight || 0
            }))""",
        )
        seen_imgs = set()
        for img in imgs:
            src = (img.get("src") or "").strip()
            if not src or src.lower().startswith("data:"):
                continue
            full_url = urljoin(base_url, src)
            if not full_url.lower().startswith(("http://", "https://")) or full_url in seen_imgs:
                continue
            w, h = int(img.get("w") or 0), int(img.get("h") or 0)
            if _looks_like_poster_image(full_url, img.get("alt", ""), w, h):
                seen_imgs.add(full_url)
                poster_urls.append(
                    {
                        "url": full_url,
                        "alt": _clean_text(img.get("alt", ""), 100),
                        "area": w * h,
                    }
                )
        # 優先保留解析度較高的海報圖
        poster_urls.sort(key=lambda x: -x["area"])

    product_cards: List[Dict[str, Any]] = []
    if capture_products:
        try:
            raw_cards = page.evaluate(
                """() => {
                    const out = [];
                    const seen = new Set();
                    const candidates = document.querySelectorAll(
                        'article, li, [class*="product"], [class*="Product"], [class*="item"], [class*="card"], [class*="tile"]'
                    );
                    for (const el of candidates) {
                        const txt = (el.innerText || '').replace(/\\s+/g, ' ').trim();
                        if (!txt || txt.length < 6 || txt.length > 260) continue;
                        if (!/(\\$|MOP|HK\\$|元|折|買\\d|送\\d)/i.test(txt)) continue;
                        const img = el.querySelector('img');
                        const src = img ? (img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '') : '';
                        const key = txt.slice(0, 60);
                        if (seen.has(key)) continue;
                        seen.add(key);
                        out.push({ text: txt, imageSrc: src });
                        if (out.length >= 40) break;
                    }
                    return out;
                }"""
            )
            for card in raw_cards or []:
                img_src = (card.get("imageSrc") or "").strip()
                img_url = ""
                if img_src and not img_src.lower().startswith("data:"):
                    resolved = urljoin(base_url, img_src)
                    if resolved.lower().startswith(("http://", "https://")):
                        img_url = resolved
                product_cards.append(
                    {
                        "store": store,
                        "rawText": card.get("text", ""),
                        "sourceImageUrl": img_url,
                    }
                )
        except Exception as exc:
            LOGGER.debug("DOM product extraction skipped for %s: %s", store, exc)

    # 探索同網域的 DM / 優惠子頁連結
    subpage_urls: List[str] = []
    if subpage_pattern:
        base_host = urlparse(base_url).netloc.lower()
        try:
            links = page.eval_on_selector_all(
                "a[href]",
                """(nodes) => nodes.map(a => ({
                    href: a.getAttribute('href') || '',
                    text: (a.innerText || a.getAttribute('title') || '').trim()
                }))""",
            )
            rx = re.compile(subpage_pattern, re.IGNORECASE)
            for link in links:
                href = (link.get("href") or "").strip()
                if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                    continue
                full = urljoin(base_url, href)
                parsed = urlparse(full)
                if parsed.scheme not in ("http", "https"):
                    continue
                if parsed.netloc.lower() != base_host:
                    continue
                if full.rstrip("/") == base_url.rstrip("/"):
                    continue
                if rx.search(f"{full} {link.get('text', '')}") and full not in subpage_urls:
                    subpage_urls.append(full)
        except Exception:
            pass

    return {
        "store": store,
        "url": base_url,
        "title": title,
        "text": text,
        "poster_urls": poster_urls[:6],
        "product_cards": product_cards[:30],
        "subpage_urls": subpage_urls[:6],
    }


def _scrape_source_deep(source: Dict[str, Any]) -> Dict[str, Any]:
    from playwright.sync_api import sync_playwright

    store = source["store"]
    pages_out: List[Dict[str, Any]] = []
    all_posters: List[Dict[str, Any]] = []
    all_cards: List[Dict[str, Any]] = []
    visited = set()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent=USER_AGENT,
            locale="zh-HK",
            viewport={"width": 1366, "height": 960},
        )
        page = context.new_page()
        page.set_default_timeout(20000)

        try:
            discovered_subpages: List[str] = []
            for seed_url in source["urls"]:
                if seed_url in visited:
                    continue
                visited.add(seed_url)
                try:
                    page.goto(seed_url, wait_until="domcontentloaded", timeout=22000)
                    page.wait_for_timeout(2200)
                    snap = _extract_dom_snapshot(
                        page,
                        page.url or seed_url,
                        store,
                        source.get("subpage_pattern", ""),
                        bool(source.get("capture_posters")),
                        bool(source.get("capture_products")),
                    )
                    pages_out.append({"store": store, "title": snap["title"], "text": snap["text"]})
                    all_posters.extend(snap["poster_urls"])
                    all_cards.extend(snap["product_cards"])
                    for sub in snap["subpage_urls"]:
                        if sub not in visited and sub not in discovered_subpages:
                            discovered_subpages.append(sub)
                except Exception as exc:
                    LOGGER.warning("Playwright seed failed for %s (%s): %s", store, seed_url, exc)

            # 深度鑽入站內 DM / 雙週特價子頁
            for sub_url in discovered_subpages[: int(source.get("max_subpages", 2))]:
                if sub_url in visited:
                    continue
                visited.add(sub_url)
                try:
                    page.goto(sub_url, wait_until="domcontentloaded", timeout=18000)
                    page.wait_for_timeout(2000)
                    snap = _extract_dom_snapshot(
                        page,
                        page.url or sub_url,
                        store,
                        "",
                        bool(source.get("capture_posters")),
                        bool(source.get("capture_products")),
                    )
                    pages_out.append({"store": store, "title": snap["title"], "text": snap["text"]})
                    all_posters.extend(snap["poster_urls"])
                    all_cards.extend(snap["product_cards"])
                except Exception as exc:
                    LOGGER.warning("Playwright subpage failed for %s (%s): %s", store, sub_url, exc)
        finally:
            browser.close()

    # 去重海報與卡片
    dedup_posters = []
    seen_p = set()
    for p_item in sorted(all_posters, key=lambda x: -x.get("area", 0)):
        if p_item["url"] not in seen_p:
            seen_p.add(p_item["url"])
            dedup_posters.append(p_item)

    dedup_cards = []
    seen_c = set()
    for c_item in all_cards:
        key = c_item.get("rawText", "")[:60]
        if key and key not in seen_c:
            seen_c.add(key)
            dedup_cards.append(c_item)

    return {
        "store": store,
        "pages": pages_out,
        "poster_urls": dedup_posters[:5],
        "product_cards": dedup_cards[:35],
    }


def _scrape_requests_fallback(source: Dict[str, Any]) -> Dict[str, Any]:
    import requests
    from bs4 import BeautifulSoup

    store = source["store"]
    url = source["urls"][0]
    resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=15)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    text = _clean_text(soup.get_text(" "))

    poster_urls = []
    if source.get("capture_posters"):
        seen = set()
        for img in soup.find_all("img"):
            src = (img.get("src") or img.get("data-src") or "").strip()
            if not src or src.lower().startswith("data:"):
                continue
            full_url = urljoin(url, src)
            if full_url not in seen and _looks_like_poster_image(full_url, img.get("alt", "")):
                seen.add(full_url)
                poster_urls.append({"url": full_url, "alt": _clean_text(img.get("alt", ""), 100), "area": 0})

    return {
        "store": store,
        "pages": [{"store": store, "title": store, "text": text}],
        "poster_urls": poster_urls[:4],
        "product_cards": [],
    }


def _fetch_web_search_snippets(label: str, query: str) -> Dict[str, Any]:
    import requests
    from bs4 import BeautifulSoup

    search_url = f"https://html.duckduckgo.com/html/?q={quote_plus(query)}"
    resp = requests.get(search_url, headers={"User-Agent": USER_AGENT}, timeout=15)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")

    snippets: List[str] = []
    for result in soup.select(".result")[:8]:
        title = _clean_text(result.select_one(".result__a").get_text(" ") if result.select_one(".result__a") else "", 160)
        body = _clean_text(
            result.select_one(".result__snippet").get_text(" ") if result.select_one(".result__snippet") else "", 280
        )
        if title or body:
            snippets.append(f"- {title}：{body}")

    return {
        "store": label,
        "title": f"{label} 搜尋摘要",
        "text": "\n".join(snippets),
    }


def collect_all_sources(max_posters: int = 10) -> Dict[str, Any]:
    """深度抓取本澳各零售點促銷子頁、原版 DM 海報圖片與單品卡片"""
    pages: List[Dict[str, Any]] = []
    poster_candidates: List[Dict[str, Any]] = []
    product_cards: List[Dict[str, Any]] = []
    errors: List[str] = []

    for source in MACAU_DEEP_SOURCES:
        try:
            res = _scrape_source_deep(source)
            if not res["pages"] and not res["poster_urls"]:
                raise RuntimeError("Empty Playwright output")
            pages.extend(res["pages"])
            for p_item in res["poster_urls"]:
                poster_candidates.append({**p_item, "store": source["store"]})
            product_cards.extend(res["product_cards"])
        except Exception as pw_err:
            LOGGER.warning("Deep Playwright failed for %s (%s), trying requests fallback", source["store"], pw_err)
            try:
                res = _scrape_requests_fallback(source)
                pages.extend(res["pages"])
                for p_item in res["poster_urls"]:
                    poster_candidates.append({**p_item, "store": source["store"]})
            except Exception as req_err:
                errors.append(f"{source['store']}: {req_err}")
                LOGGER.warning("All fetchers failed for %s: %s", source["store"], req_err)

    for label, query in MACAU_SEARCH_QUERIES:
        try:
            pages.append(_fetch_web_search_snippets(label, query))
        except Exception as err:
            errors.append(f"Search({label}): {err}")

    # 下載高解析度原版 DM 海報圖（每間店平均分配配額，避免單店佔滿）
    posters: List[Dict[str, Any]] = []
    per_store_count: Dict[str, int] = {}
    poster_idx = 1

    for cand in poster_candidates:
        if len(posters) >= max_posters:
            break
        store = cand["store"]
        if per_store_count.get(store, 0) >= 4:
            continue
        downloaded = download_image_bytes(cand["url"])
        if not downloaded:
            continue
        per_store_count[store] = per_store_count.get(store, 0) + 1
        posters.append(
            {
                "posterId": f"poster-{poster_idx:02d}",
                "store": store,
                "title": cand.get("alt") or f"{store} 最新宣傳海報 #{per_store_count[store]}",
                "mime_type": downloaded["mime_type"],
                "raw_bytes": downloaded["raw_bytes"],
                "data_base64": downloaded["data_base64"],
                "size_kb": downloaded["size_kb"],
            }
        )
        poster_idx += 1

    return {
        "pages": pages,
        "posters": posters,
        "product_cards": product_cards[:80],
        "errors": errors,
    }

"""澳門超市與藥房公開優惠來源擷取器（支援動態網頁與 DM 宣傳單張圖片）"""

from __future__ import annotations

import base64
import logging
import re
from typing import Any, Dict, List
from urllib.parse import quote_plus, urljoin

LOGGER = logging.getLogger(__name__)

MACAU_DIRECT_SOURCES = [
    {
        "store": "消委會物價情報站",
        "url": "https://www.consumer.gov.mo",
        "keywords": ["優惠", "物價", "超市", "特價", "情報站"],
        "capture_flyers": False,
    },
    {
        "store": "來來",
        "url": "https://www.royalsupermarket.com.mo",
        "keywords": ["DM", "特價", "雙週", "推介", "優惠", "來來"],
        "capture_flyers": True,
    },
    {
        "store": "新苗",
        "url": "http://www.sanmiu.com",
        "keywords": ["優惠", "促銷", "特價", "海報", "新苗"],
        "capture_flyers": True,
    },
    {
        "store": "百佳/TASTE",
        "url": "https://www.pns.hk/zh-hk/promotions",
        "keywords": ["特價", "優惠", "易賞錢", "買", "折"],
        "capture_flyers": True,
    },
    {
        "store": "萬寧",
        "url": "https://www.mannings.com.hk/zh-hant/offers",
        "keywords": ["優惠", "出位價", "買", "牙膏", "面紙"],
        "capture_flyers": True,
    },
    {
        "store": "屈臣氏",
        "url": "https://www.watsons.com.hk/zh-hk/promo",
        "keywords": ["優惠", "特價", "易賞錢", "個人護理"],
        "capture_flyers": True,
    },
]

MACAU_SEARCH_QUERIES = [
    ("來來/新苗/百佳", "澳門 來來 新苗 百佳 超市 特價 優惠 2026"),
    ("本地連鎖超市", "澳門 泰豐 宏基 大昌食品 成昌 超市 優惠 特價"),
    ("澳門藥房護理", "澳門 非凡藥房 便民藥房 萬寧 屈臣氏 特價 優惠"),
]

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)


def _clean_text(raw: str, max_chars: int = 3500) -> str:
    text = re.sub(r"\s+", " ", raw or "").strip()
    return text[:max_chars]


def _looks_like_flyer_image(img_url: str, alt_text: str = "") -> bool:
    if not img_url or img_url.strip().lower().startswith("data:"):
        return False
    hay = f"{img_url} {alt_text}".lower()
    if any(skip in hay for skip in ("logo", "icon", "favicon", "arrow", "sprite", "avatar", ".svg")):
        return False
    return any(
        hint in hay
        for hint in ("dm", "promo", "offer", "poster", "flyer", "banner", "special", "sale", "特價", "優惠", "促銷")
    )


def _download_image_b64(url: str, timeout: int = 15, max_bytes: int = 1_800_000) -> Dict[str, Any] | None:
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
        if len(resp.content) < 12_000 or len(resp.content) > max_bytes:
            return None
        return {
            "url": url,
            "mime_type": content_type,
            "data_base64": base64.b64encode(resp.content).decode("ascii"),
            "size_kb": round(len(resp.content) / 1024, 1),
        }
    except Exception as exc:
        LOGGER.warning("Failed to download flyer image %s: %s", url, exc)
        return None


def _scrape_with_playwright(source: Dict[str, Any]) -> Dict[str, Any]:
    from playwright.sync_api import sync_playwright

    store = source["store"]
    url = source["url"]
    text = ""
    flyer_urls: List[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent=USER_AGENT,
            locale="zh-HK",
            viewport={"width": 1280, "height": 900},
        )
        page = context.new_page()
        page.set_default_timeout(20000)
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=22000)
            page.wait_for_timeout(2500)
            text = _clean_text(page.inner_text("body"))

            if source.get("capture_flyers"):
                imgs = page.eval_on_selector_all(
                    "img",
                    """(nodes) => nodes.map(n => ({
                        src: n.currentSrc || n.getAttribute('src') || n.getAttribute('data-src') || '',
                        alt: n.getAttribute('alt') || '',
                        w: n.naturalWidth || 0,
                        h: n.naturalHeight || 0
                    }))""",
                )
                for img in imgs:
                    src = (img.get("src") or "").strip()
                    if not src or src.lower().startswith("data:"):
                        continue
                    full_url = urljoin(url, src)
                    if not full_url.lower().startswith(("http://", "https://")):
                        continue
                    if _looks_like_flyer_image(full_url, img.get("alt", "")) or (
                        img.get("w", 0) >= 480 and img.get("h", 0) >= 480
                    ):
                        if full_url not in flyer_urls:
                            flyer_urls.append(full_url)
        finally:
            browser.close()

    return {
        "store": store,
        "url": url,
        "text": text,
        "flyer_urls": flyer_urls[:4],
    }


def _scrape_with_requests_fallback(source: Dict[str, Any]) -> Dict[str, Any]:
    import requests
    from bs4 import BeautifulSoup

    resp = requests.get(source["url"], headers={"User-Agent": USER_AGENT}, timeout=15)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    text = _clean_text(soup.get_text(" "))

    flyer_urls: List[str] = []
    if source.get("capture_flyers"):
        for img in soup.find_all("img"):
            src = img.get("src") or img.get("data-src") or ""
            if not src:
                continue
            full_url = urljoin(source["url"], src)
            if _looks_like_flyer_image(full_url, img.get("alt", "")) and full_url not in flyer_urls:
                flyer_urls.append(full_url)

    return {
        "store": source["store"],
        "url": source["url"],
        "text": text,
        "flyer_urls": flyer_urls[:4],
    }


def _fetch_web_search_snippets(label: str, query: str) -> Dict[str, Any]:
    """透過 DuckDuckGo HTML 公開介面檢索澳門本地連鎖與藥房最新優惠摘要（$0 無需 Search API Key）"""
    import requests
    from bs4 import BeautifulSoup

    search_url = f"https://html.duckduckgo.com/html/?q={quote_plus(query)}"
    resp = requests.get(search_url, headers={"User-Agent": USER_AGENT}, timeout=15)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")

    snippets: List[str] = []
    for result in soup.select(".result")[:6]:
        title = _clean_text(result.select_one(".result__a").get_text(" ") if result.select_one(".result__a") else "", 160)
        body = _clean_text(
            result.select_one(".result__snippet").get_text(" ") if result.select_one(".result__snippet") else "", 240
        )
        if title or body:
            snippets.append(f"- {title}：{body}")

    return {
        "store": label,
        "url": search_url,
        "text": "\n".join(snippets),
        "flyer_urls": [],
    }


def collect_all_sources(max_flyer_images: int = 6) -> Dict[str, Any]:
    """執行全部澳門零售點抓取，具備單站容錯隔離，並下載最新 DM 宣傳圖供 Gemini 視覺讀取"""
    pages: List[Dict[str, Any]] = []
    flyer_images: List[Dict[str, Any]] = []
    errors: List[str] = []

    for source in MACAU_DIRECT_SOURCES:
        try:
            result = _scrape_with_playwright(source)
            pages.append(result)
        except Exception as pw_err:
            LOGGER.warning("Playwright failed for %s (%s), trying requests fallback", source["store"], pw_err)
            try:
                result = _scrape_with_requests_fallback(source)
                pages.append(result)
            except Exception as req_err:
                errors.append(f"{source['store']}: {req_err}")
                LOGGER.warning("All fetchers failed for %s: %s", source["store"], req_err)

    for label, query in MACAU_SEARCH_QUERIES:
        try:
            pages.append(_fetch_web_search_snippets(label, query))
        except Exception as err:
            errors.append(f"Search({label}): {err}")
            LOGGER.warning("Search snippet failed for %s: %s", label, err)

    for page in pages:
        if len(flyer_images) >= max_flyer_images:
            break
        for img_url in page.get("flyer_urls", []):
            if len(flyer_images) >= max_flyer_images:
                break
            downloaded = _download_image_b64(img_url)
            if downloaded:
                downloaded["store"] = page["store"]
                flyer_images.append(downloaded)

    return {
        "pages": pages,
        "flyer_images": flyer_images,
        "errors": errors,
    }

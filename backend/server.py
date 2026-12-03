#!/usr/bin/env python3
"""
Terminal Alpha — Python FastAPI + SQLite + Background Scheduler Backend
=======================================================================
- Háttérben ütemezve frissíti az összes adatforrást (1–15 perces ciklusokkal)
- Mindent helyi SQLite adatbázisba ment (backend/terminal_alpha.db)
- A React frontend csak ezt a saját helyi API-t olvassa (villámgyors, 0 rate-limit)
- Élesben a lefordított dist/ mappát is kiszolgálja ugyanazon a porton (8000)

Futtatás:
    python backend/server.py
"""

from __future__ import annotations

import asyncio
import hashlib
import html as html_lib
import json
import os
import re
import sqlite3
import sys
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import uvicorn
from fastapi import FastAPI, Query, Response
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = Path(__file__).resolve().parent
DB_PATH = BACKEND_DIR / "terminal_alpha.db"
DIST_DIR = ROOT_DIR / "dist"
ENV_PATH = ROOT_DIR / ".env"

# Import Forex Factory helper & Quantitative Scoring Engine
sys.path.insert(0, str(ROOT_DIR / "scripts"))
sys.path.insert(0, str(BACKEND_DIR))
from forexfactory_scraper import _parse_iso_utc  # noqa: E402
from scoring_engine import compute_altcoin_screener, compute_portfolio_scoring  # noqa: E402
from arbitrage_engine import ArbitrageEngine, normalize_symbol  # noqa: E402
from news_engine import fetch_tipranks_rss_items  # noqa: E402

arb_engine = ArbitrageEngine()


# =============================================================================
# 1) .env LOADER (server-side only)
# =============================================================================
def load_dotenv_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k:
            values[k] = v
            os.environ.setdefault(k, v)
    return values


ENV = load_dotenv_file(ENV_PATH)
CG_KEY = os.environ.get("COINGECKO_API_KEY", "")
CMC_KEY = os.environ.get("COINMARKETCAP_API_KEY", "")
CMCAL_KEY = os.environ.get("COINMARKETCAL_API_KEY", "")
LUNARCRUSH_KEY = os.environ.get("LUNARCRUSH_API_KEY", "")

HTTP_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; TerminalAlpha/2.0)",
    "Accept": "application/json, text/html;q=0.9",
}


# =============================================================================
# 2) SQLITE CACHE STORE
# =============================================================================
def init_db() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS feed_cache (
                key TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                updated_at REAL NOT NULL,
                updated_iso TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS translations (
                hash TEXT PRIMARY KEY,
                hu TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS scoring_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                ts_epoch REAL NOT NULL,
                alpha_score REAL NOT NULL,
                confidence INTEGER NOT NULL,
                regime TEXT NOT NULL,
                btc_price REAL NOT NULL,
                eth_price REAL NOT NULL,
                sol_price REAL NOT NULL,
                alloc_core INTEGER NOT NULL,
                alloc_alt INTEGER NOT NULL,
                alloc_stable INTEGER NOT NULL
            )
            """
        )
        conn.commit()


def db_get_latest_scoring_ts() -> float | None:
    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute("SELECT MAX(ts_epoch) FROM scoring_history").fetchone()
    return float(row[0]) if row and row[0] is not None else None


def db_insert_scoring_snapshot(result: dict[str, Any]) -> None:
    tiers = result.get("tiers") or []
    core_p = next((int(t.get("percent", 0)) for t in tiers if t.get("id") == "core"), 0)
    alt_p = next((int(t.get("percent", 0)) for t in tiers if t.get("id") == "high_risk"), 0)
    stab_p = next((int(t.get("percent", 0)) for t in tiers if t.get("id") == "defense"), 0)
    tech = result.get("technicals") or {}
    btc_p = float((tech.get("btc") or {}).get("price") or 0.0)
    eth_p = float((tech.get("eth") or {}).get("price") or 0.0)
    sol_p = float((tech.get("sol") or {}).get("price") or 0.0)
    now_ts = time.time()
    now_iso = result.get("generatedAt") or datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            INSERT INTO scoring_history (
                timestamp, ts_epoch, alpha_score, confidence, regime,
                btc_price, eth_price, sol_price, alloc_core, alloc_alt, alloc_stable
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                now_iso,
                now_ts,
                float(result.get("totalScore") or 0.0),
                int(result.get("confidence") or 0),
                str(result.get("regime") or ""),
                btc_p,
                eth_p,
                sol_p,
                core_p,
                alt_p,
                stab_p,
            ),
        )
        conn.commit()


def db_get_scoring_history(limit: int = 120) -> list[dict[str, Any]]:
    lim = max(1, min(500, int(limit)))
    with sqlite3.connect(DB_PATH) as conn:
        rows = conn.execute(
            """
            SELECT id, timestamp, ts_epoch, alpha_score, confidence, regime,
                   btc_price, eth_price, sol_price, alloc_core, alloc_alt, alloc_stable
            FROM scoring_history
            ORDER BY ts_epoch DESC
            LIMIT ?
            """,
            (lim,),
        ).fetchall()
    rows.reverse()
    return [
        {
            "id": r[0],
            "timestamp": r[1],
            "tsEpoch": r[2],
            "alphaScore": r[3],
            "confidence": r[4],
            "regime": r[5],
            "btcPrice": r[6],
            "ethPrice": r[7],
            "solPrice": r[8],
            "allocCore": r[9],
            "allocAlt": r[10],
            "allocStable": r[11],
        }
        for r in rows
    ]


_translate_sem = asyncio.Semaphore(2)


def _db_get_translation(text_hash: str) -> str | None:
    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute("SELECT hu FROM translations WHERE hash = ?", (text_hash,)).fetchone()
    return row[0] if row else None


def _db_set_translation(text_hash: str, hu: str) -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            "INSERT OR REPLACE INTO translations (hash, hu) VALUES (?, ?)",
            (text_hash, hu),
        )
        conn.commit()


async def translate_to_hu(client: httpx.AsyncClient, text: str) -> str:
    """Translates English news/post text to Hungarian via MyMemory with permanent SQLite caching."""
    cleaned = (text or "").strip()
    if not cleaned:
        return ""
    snippet = cleaned[:450]
    h = hashlib.sha256(snippet.encode("utf-8")).hexdigest()
    cached = _db_get_translation(h)
    if cached:
        return cached

    async with _translate_sem:
        cached = _db_get_translation(h)
        if cached:
            return cached
        try:
            res = await client.get(
                "https://api.mymemory.translated.net/get",
                params={"q": snippet, "langpair": "en|hu"},
                timeout=10,
            )
            if res.status_code == 200:
                data = res.json()
                translated = html_lib.unescape(str(data.get("responseData", {}).get("translatedText") or "")).strip()
                if translated and "MYMEMORY WARNING" not in translated.upper():
                    _db_set_translation(h, translated)
                    return translated
        except Exception:
            pass
    return cleaned


def db_get(key: str) -> tuple[str, float, str] | None:
    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute(
            "SELECT payload, updated_at, updated_iso FROM feed_cache WHERE key = ?",
            (key,),
        ).fetchone()
    return (row[0], row[1], row[2]) if row else None


def db_set(key: str, payload: Any) -> tuple[str, float, str]:
    text = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    now_ts = time.time()
    now_iso = datetime.now(timezone.utc).isoformat()
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            INSERT INTO feed_cache (key, payload, updated_at, updated_iso)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                payload = excluded.payload,
                updated_at = excluded.updated_at,
                updated_iso = excluded.updated_iso
            """,
            (key, text, now_ts, now_iso),
        )
        conn.commit()
    return text, now_ts, now_iso


def db_list_meta() -> list[dict[str, Any]]:
    with sqlite3.connect(DB_PATH) as conn:
        rows = conn.execute(
            "SELECT key, updated_at, updated_iso, length(payload) FROM feed_cache ORDER BY key"
        ).fetchall()
    now = time.time()
    return [
        {"key": r[0], "age_sec": round(now - r[1], 1), "updated_iso": r[2], "bytes": r[3]}
        for r in rows
    ]


# =============================================================================
# 3) UPSTREAM FETCHERS
# =============================================================================
def strip_html(raw: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", raw or "", flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html_lib.unescape(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


async def fetch_ff_calendar(client: httpx.AsyncClient) -> str:
    res = await client.get("https://nfs.faireconomy.media/ff_calendar_thisweek.json", timeout=15)
    res.raise_for_status()
    data = res.json()
    if not isinstance(data, list):
        raise ValueError("Unexpected Forex Factory payload")
    return json.dumps(data, ensure_ascii=False)


def build_ff_scraper_payload(raw_ff_json: str, updated_iso: str) -> dict[str, Any]:
    raw_items = json.loads(raw_ff_json)
    now_utc = datetime.now(timezone.utc)
    events: list[dict[str, Any]] = []
    for item in raw_items:
        impact = str(item.get("impact", "")).strip()
        if impact.lower() not in ("high", "medium"):
            continue
        dt_utc = _parse_iso_utc(str(item.get("date", "")))
        events.append(
            {
                "datetime_utc": dt_utc.strftime("%Y-%m-%d %H:%M UTC") if dt_utc else item.get("date", ""),
                "iso_date": item.get("date", ""),
                "country": str(item.get("country", "")).strip().upper(),
                "impact": impact,
                "title": str(item.get("title", "")).strip(),
                "previous": str(item.get("previous", "")).strip() or None,
                "forecast": str(item.get("forecast", "")).strip() or None,
                "status": "passed" if (dt_utc and dt_utc <= now_utc) else "upcoming",
            }
        )
    events.sort(key=lambda e: e["iso_date"])
    return {"engine": "python", "fetchedAt": updated_iso, "events": events}


async def fetch_coingecko_markets(client: httpx.AsyncClient) -> str:
    params = {
        "vs_currency": "usd",
        "order": "market_cap_desc",
        "per_page": "85",
        "page": "1",
        "sparkline": "true",
        "price_change_percentage": "24h,7d,30d",
    }
    if CG_KEY:
        params["x_cg_demo_api_key"] = CG_KEY
    res = await client.get("https://api.coingecko.com/api/v3/coins/markets", params=params, timeout=15)
    res.raise_for_status()
    res.json()
    return res.text


async def fetch_coingecko_global(client: httpx.AsyncClient) -> str:
    params = {"x_cg_demo_api_key": CG_KEY} if CG_KEY else {}
    res = await client.get("https://api.coingecko.com/api/v3/global", params=params, timeout=15)
    res.raise_for_status()
    res.json()
    return res.text


async def fetch_coingecko_stablecoins(client: httpx.AsyncClient) -> str:
    params = {
        "vs_currency": "usd",
        "category": "stablecoins",
        "order": "market_cap_desc",
        "per_page": "10",
        "page": "1",
        "sparkline": "true",
        "price_change_percentage": "24h,7d",
    }
    if CG_KEY:
        params["x_cg_demo_api_key"] = CG_KEY
    res = await client.get("https://api.coingecko.com/api/v3/coins/markets", params=params, timeout=15)
    res.raise_for_status()
    res.json()
    return res.text


async def fetch_cmc_fear_greed(client: httpx.AsyncClient) -> str:
    if not CMC_KEY:
        raise RuntimeError("Missing COINMARKETCAP_API_KEY")
    res = await client.get(
        "https://pro-api.coinmarketcap.com/v3/fear-and-greed/latest",
        headers={"X-CMC_PRO_API_KEY": CMC_KEY, "Accept": "application/json"},
        timeout=15,
    )
    res.raise_for_status()
    res.json()
    return res.text


async def fetch_cmc_fear_greed_history(client: httpx.AsyncClient) -> str:
    if not CMC_KEY:
        raise RuntimeError("Missing COINMARKETCAP_API_KEY")
    res = await client.get(
        "https://pro-api.coinmarketcap.com/v3/fear-and-greed/historical?limit=365",
        headers={"X-CMC_PRO_API_KEY": CMC_KEY, "Accept": "application/json"},
        timeout=15,
    )
    res.raise_for_status()
    raw = res.json().get("data") or []
    # Normalize & sort oldest -> newest
    points = []
    for item in raw:
        ts_raw = item.get("timestamp")
        try:
            ts_int = int(ts_raw)
        except (TypeError, ValueError):
            continue
        points.append(
            {
                "ts": ts_int * 1000,
                "date": datetime.fromtimestamp(ts_int, tz=timezone.utc).strftime("%Y-%m-%d"),
                "value": int(item.get("value", 0)),
                "label": item.get("value_classification") or "Neutral",
            }
        )
    points.sort(key=lambda p: p["ts"])
    return json.dumps({"points": points, "updatedAt": datetime.now(timezone.utc).isoformat()}, ensure_ascii=False)


async def fetch_lunarcrush_intel(client: httpx.AsyncClient) -> str:
    if not LUNARCRUSH_KEY:
        raise RuntimeError("Missing LUNARCRUSH_API_KEY")
    headers = {"Authorization": f"Bearer {LUNARCRUSH_KEY}", "Accept": "application/json"}
    news_res, posts_res, coins_res = await asyncio.gather(
        client.get("https://lunarcrush.com/api4/public/topic/bitcoin/news/v1", headers=headers, timeout=15),
        client.get("https://lunarcrush.com/api4/public/topic/cryptocurrencies/posts/v1", headers=headers, timeout=15),
        client.get(
            "https://lunarcrush.com/api4/public/coins/list/v2?limit=12&sort=interactions_24h",
            headers=headers,
            timeout=15,
        ),
        return_exceptions=True,
    )

    def _safe_list(r: Any) -> list[dict[str, Any]]:
        if isinstance(r, httpx.Response) and r.status_code == 200:
            data = r.json().get("data")
            return data if isinstance(data, list) else []
        return []

    def _map_post(p: dict[str, Any]) -> dict[str, Any]:
        ts = p.get("post_created")
        created_iso = (
            datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat()
            if isinstance(ts, (int, float))
            else None
        )
        return {
            "id": str(p.get("id") or ""),
            "type": p.get("post_type") or "post",
            "title": (p.get("post_title") or "").strip(),
            "description": (p.get("post_description") or "").strip(),
            "url": p.get("post_link") or "",
            "createdAt": created_iso,
            "sentiment": p.get("post_sentiment"),
            "creator": p.get("creator_display_name") or p.get("creator_name") or "LunarCrush",
            "creatorHandle": p.get("creator_name") or "",
            "interactions24h": p.get("interactions_24h") or 0,
        }

    news = [_map_post(p) for p in _safe_list(news_res)[:15] if p.get("post_title")]
    posts = [_map_post(p) for p in _safe_list(posts_res)[:15] if p.get("post_title")]

    # Translate news & social post titles + descriptions to Hungarian (SQLite-cached)
    async def _localize_item(item: dict[str, Any]) -> dict[str, Any]:
        t_hu, d_hu = await asyncio.gather(
            translate_to_hu(client, item["title"]),
            translate_to_hu(client, item["description"]) if item["description"] else asyncio.sleep(0, result=""),
        )
        item["titleHu"] = t_hu or item["title"]
        item["descriptionHu"] = d_hu or item["description"]
        return item

    news = list(await asyncio.gather(*(_localize_item(i) for i in news)))
    posts = list(await asyncio.gather(*(_localize_item(i) for i in posts)))
    coins = [
        {
            "symbol": str(c.get("symbol") or "").upper(),
            "name": c.get("name") or "",
            "price": c.get("price"),
            "change24h": c.get("percent_change_24h"),
            "galaxyScore": c.get("galaxy_score"),
            "altRank": c.get("alt_rank"),
            "socialDominance": c.get("social_dominance"),
            "interactions24h": c.get("interactions_24h") or 0,
        }
        for c in _safe_list(coins_res)[:12]
        if c.get("symbol")
    ]

    if not news and not posts and not coins:
        raise RuntimeError("LunarCrush returned empty data")

    return json.dumps(
        {
            "ok": True,
            "fetchedAt": datetime.now(timezone.utc).isoformat(),
            "news": news,
            "posts": posts,
            "coins": coins,
        },
        ensure_ascii=False,
    )


async def fetch_coinmarketcal_events(client: httpx.AsyncClient) -> str:
    if not CMCAL_KEY:
        raise RuntimeError("Missing COINMARKETCAL_API_KEY")
    res = await client.get(
        "https://api.coinmarketcal.com/v2/events?limit=20",
        headers={"x-api-key": CMCAL_KEY, "Accept": "application/json"},
        timeout=15,
    )
    res.raise_for_status()
    res.json()
    return res.text


async def fetch_telegram_channel(
    client: httpx.AsyncClient, channel: str, username: str, author_name: str, limit: int = 10
) -> list[dict[str, Any]]:
    res = await client.get(f"https://t.me/s/{channel}", timeout=15)
    res.raise_for_status()
    html = res.text
    blocks = html.split('<div class="tgme_widget_message_wrap')
    posts: list[dict[str, Any]] = []
    for i, block in enumerate(blocks[1:], start=1):
        m_text = re.search(r'<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)</div>', block, re.I)
        if not m_text:
            continue
        text = strip_html(m_text.group(1))
        if not text:
            continue
        m_date = re.search(r'datetime="([^"]+)"', block, re.I)
        m_link = re.search(r'href="(https://t\.me/[^"]+)"', block, re.I)
        m_id = re.search(r'data-post="([^"]+)"', block, re.I)
        posts.append(
            {
                "id": f"tg-{m_id.group(1) if m_id else f'{channel}-{i}'}",
                "username": username,
                "authorName": author_name,
                "sourceLabel": "Telegram",
                "text": text,
                "createdAt": m_date.group(1) if m_date else None,
                "url": m_link.group(1) if m_link else f"https://t.me/s/{channel}",
            }
        )
    return list(reversed(posts[-limit:]))


async def fetch_lookonchain_feeds(client: httpx.AsyncClient, limit: int = 10) -> list[dict[str, Any]]:
    res = await client.get("https://www.lookonchain.com/feeds", timeout=15)
    res.raise_for_status()
    html = res.text
    pattern = re.compile(
        r'<div class="item">\s*<a href="(/feeds/(\d+))"[^>]*>\s*'
        r'<p class="title[^"]*">([\s\S]*?)</p>\s*<p class="des[^"]*">([\s\S]*?)</p>',
        re.I,
    )
    posts: list[dict[str, Any]] = []
    for m in pattern.finditer(html):
        if len(posts) >= limit:
            break
        rel_path, feed_id, raw_title, raw_desc = m.groups()
        title = strip_html(raw_title)
        desc = strip_html(raw_desc)
        if not title:
            continue
        posts.append(
            {
                "id": f"loc-{feed_id}",
                "username": "lookonchain",
                "authorName": "Lookonchain",
                "sourceLabel": "Lookonchain",
                "text": f"{title}\n\n{desc}" if desc and desc != title else title,
                "createdAt": None,
                "url": f"https://www.lookonchain.com{rel_path}",
            }
        )
    return posts


async def fetch_social_feed(client: httpx.AsyncClient) -> str:
    results = await asyncio.gather(
        fetch_telegram_channel(client, "whale_alert_io", "whale_alert", "Whale Alert", 10),
        fetch_lookonchain_feeds(client, 10),
        fetch_telegram_channel(client, "defillama_tg", "DefiLlama", "DefiLlama", 10),
        return_exceptions=True,
    )
    whale = results[0] if isinstance(results[0], list) else []
    loc = results[1] if isinstance(results[1], list) else []
    llama = results[2] if isinstance(results[2], list) else []
    posts = [*whale, *loc, *llama]
    if not posts:
        raise RuntimeError("No social posts fetched")

    async def _localize_social(post: dict[str, Any]) -> dict[str, Any]:
        post["textHu"] = await translate_to_hu(client, post["text"])
        return post

    posts = list(await asyncio.gather(*(_localize_social(p) for p in posts)))
    payload = {
        "ok": True,
        "status": 200,
        "counts": {"whale_alert": len(whale), "lookonchain": len(loc), "DefiLlama": len(llama)},
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "posts": posts,
    }
    return json.dumps(payload, ensure_ascii=False)


# --- NEW: Binance Futures Funding Rates & Open Interest (0 API key) ---
BINANCE_FUTURES_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"]


async def fetch_binance_futures(client: httpx.AsyncClient) -> str:
    prem_res = await client.get("https://fapi.binance.com/fapi/v1/premiumIndex", timeout=12)
    prem_res.raise_for_status()
    prem_map = {item["symbol"]: item for item in prem_res.json() if item.get("symbol") in BINANCE_FUTURES_SYMBOLS}

    oi_tasks = [
        client.get("https://fapi.binance.com/fapi/v1/openInterest", params={"symbol": sym}, timeout=10)
        for sym in BINANCE_FUTURES_SYMBOLS
    ]
    oi_results = await asyncio.gather(*oi_tasks, return_exceptions=True)

    rows = []
    for sym, oi_r in zip(BINANCE_FUTURES_SYMBOLS, oi_results):
        p = prem_map.get(sym)
        if not p:
            continue
        mark = float(p.get("markPrice") or 0)
        rate = float(p.get("lastFundingRate") or 0)
        oi_qty = None
        if isinstance(oi_r, httpx.Response) and oi_r.status_code == 200:
            try:
                oi_qty = float(oi_r.json().get("openInterest") or 0)
            except Exception:
                oi_qty = None
        rows.append(
            {
                "symbol": sym.replace("USDT", ""),
                "pair": sym,
                "markPrice": mark,
                "fundingRate": rate,
                "fundingRatePct": rate * 100.0,
                "annualizedPct": rate * 3.0 * 365.0 * 100.0,
                "nextFundingTime": p.get("nextFundingTime"),
                "openInterestUsd": (oi_qty * mark) if (oi_qty and mark) else None,
            }
        )

    return json.dumps(
        {"ok": True, "fetchedAt": datetime.now(timezone.utc).isoformat(), "items": rows},
        ensure_ascii=False,
    )


# --- NEW: DeFiLlama On-Chain (Top Chains TVL + Stablecoin Flows, 0 API key) ---
async def fetch_defillama_onchain(client: httpx.AsyncClient) -> str:
    chains_res, stables_res = await asyncio.gather(
        client.get("https://api.llama.fi/v2/chains", timeout=15),
        client.get("https://stablecoins.llama.fi/stablecoins?includePrices=true", timeout=15),
        return_exceptions=True,
    )

    chains = []
    if isinstance(chains_res, httpx.Response) and chains_res.status_code == 200:
        raw_chains = chains_res.json()
        if isinstance(raw_chains, list):
            sorted_chains = sorted(raw_chains, key=lambda c: float(c.get("tvl") or 0), reverse=True)
            total_tvl = sum(float(c.get("tvl") or 0) for c in sorted_chains) or 1.0
            for c in sorted_chains[:12]:
                tvl = float(c.get("tvl") or 0)
                chains.append(
                    {
                        "name": c.get("name"),
                        "symbol": c.get("tokenSymbol") or "",
                        "tvl": tvl,
                        "sharePct": (tvl / total_tvl) * 100.0,
                    }
                )

    stables = []
    total_stable_mcap = 0.0
    total_stable_7d_delta = 0.0
    total_stable_30d_delta = 0.0
    if isinstance(stables_res, httpx.Response) and stables_res.status_code == 200:
        pegged = stables_res.json().get("peggedAssets") or []
        for s in pegged:
            cur = float((s.get("circulating") or {}).get("peggedUSD") or 0)
            prev_day = float((s.get("circulatingPrevDay") or {}).get("peggedUSD") or cur)
            prev_week = float((s.get("circulatingPrevWeek") or {}).get("peggedUSD") or cur)
            prev_month = float((s.get("circulatingPrevMonth") or {}).get("peggedUSD") or cur)
            total_stable_mcap += cur
            total_stable_7d_delta += cur - prev_week
            total_stable_30d_delta += cur - prev_month
            stables.append(
                {
                    "name": s.get("name"),
                    "symbol": str(s.get("symbol") or "").upper(),
                    "circulating": cur,
                    "change1dUsd": cur - prev_day,
                    "change7dUsd": cur - prev_week,
                    "change7dPct": ((cur - prev_week) / prev_week * 100.0) if prev_week else 0.0,
                    "change30dUsd": cur - prev_month,
                    "price": s.get("price"),
                }
            )
        stables.sort(key=lambda x: x["circulating"], reverse=True)
        stables = stables[:10]

    return json.dumps(
        {
            "ok": bool(chains or stables),
            "fetchedAt": datetime.now(timezone.utc).isoformat(),
            "chains": chains,
            "stablecoins": stables,
            "totalStableMcap": total_stable_mcap,
            "totalStable7dDelta": total_stable_7d_delta,
            "totalStable30dDelta": total_stable_30d_delta,
        },
        ensure_ascii=False,
    )


# --- NEW: Yahoo Finance Macro Quotes + 30D BTC vs Macro Correlation (0 API key) ---
MACRO_TICKERS = [
    ("^GSPC", "S&P 500", False),
    ("DX-Y.NYB", "DXY", False),
    ("GC=F", "Gold", True),
    ("^VIX", "VIX", False),
    ("MSTR", "MSTR", True),
    ("COIN", "COIN", True),
]


async def _fetch_yahoo_chart(client: httpx.AsyncClient, symbol: str, range_str: str = "5d") -> dict[str, Any] | None:
    from urllib.parse import quote

    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(symbol, safe='')}"
    res = await client.get(
        url,
        params={"range": range_str, "interval": "1d"},
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
        timeout=12,
    )
    if res.status_code != 200:
        return None
    results = (res.json().get("chart") or {}).get("result") or []
    return results[0] if results else None


async def fetch_macro_quotes(client: httpx.AsyncClient) -> str:
    results = await asyncio.gather(
        *(_fetch_yahoo_chart(client, sym, "5d") for sym, _, _ in MACRO_TICKERS),
        return_exceptions=True,
    )
    items = []
    for (sym, label, is_usd), res in zip(MACRO_TICKERS, results):
        if not isinstance(res, dict):
            continue
        meta = res.get("meta") or {}
        closes = [
            float(v)
            for v in (((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or [])
            if v is not None
        ]
        last = float(meta.get("regularMarketPrice")) if meta.get("regularMarketPrice") is not None else (closes[-1] if closes else None)
        if last is None:
            continue
        prev = closes[-2] if len(closes) >= 2 else float(meta.get("chartPreviousClose") or last)
        pct = ((last - prev) / prev * 100.0) if prev else 0.0
        items.append({"symbol": sym, "label": label, "price": last, "change": pct, "isUsd": is_usd})

    if not items:
        raise RuntimeError("No macro quotes fetched")
    return json.dumps({"ok": True, "fetchedAt": datetime.now(timezone.utc).isoformat(), "items": items}, ensure_ascii=False)


async def fetch_fx_huf(client: httpx.AsyncClient) -> str:
    pairs = [("USDHUF=X", "USD"), ("EURHUF=X", "EUR"), ("CADHUF=X", "CAD")]
    results = await asyncio.gather(
        *(_fetch_yahoo_chart(client, sym, "5d") for sym, _ in pairs),
        return_exceptions=True,
    )
    rates: dict[str, float] = {}
    for (_, code), res in zip(pairs, results):
        if not isinstance(res, dict):
            continue
        meta = res.get("meta") or {}
        px = meta.get("regularMarketPrice")
        if px is None:
            closes = [
                float(v)
                for v in (((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or [])
                if v is not None
            ]
            px = closes[-1] if closes else None
        if px and float(px) > 0:
            rates[code] = round(float(px), 2)
    if not rates:
        raise RuntimeError("No HUF FX rates fetched")
    if "USD" in rates:
        rates["USDT"] = rates["USD"]
        rates["USDC"] = rates["USD"]
    return json.dumps(
        {"ok": True, "fetchedAt": datetime.now(timezone.utc).isoformat(), "rates": rates},
        ensure_ascii=False,
    )


async def fetch_macro_correlation(client: httpx.AsyncClient) -> str:
    series_map = {"btc": "BTC-USD", "dxy": "DX-Y.NYB", "spx": "^GSPC", "gold": "GC=F"}
    keys = list(series_map.keys())
    results = await asyncio.gather(
        *(_fetch_yahoo_chart(client, series_map[k], "1mo") for k in keys),
        return_exceptions=True,
    )

    by_date: dict[str, dict[str, float]] = {}
    for k, res in zip(keys, results):
        if not isinstance(res, dict):
            continue
        timestamps = res.get("timestamp") or []
        closes = (((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or [])
        for ts, c in zip(timestamps, closes):
            if c is None:
                continue
            d_str = datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")
            by_date.setdefault(d_str, {})[k] = float(c)

    dates = sorted(by_date.keys())
    # Forward-fill weekends for traditional assets so BTC + Macro align smoothly
    last_seen: dict[str, float] = {}
    aligned: list[dict[str, Any]] = []
    for d in dates:
        for k in keys:
            if k in by_date[d]:
                last_seen[k] = by_date[d][k]
        if "btc" in last_seen:
            aligned.append({"date": d, **last_seen})

    if not aligned:
        raise RuntimeError("No correlation points")

    base = {k: aligned[0][k] for k in keys if k in aligned[0] and aligned[0][k] != 0}
    points = []
    for row in aligned:
        pt: dict[str, Any] = {"date": row["date"]}
        for k in keys:
            if k in base and k in row:
                pt[k] = round(((row[k] - base[k]) / base[k]) * 100.0, 2)
        points.append(pt)

    return json.dumps({"ok": True, "fetchedAt": datetime.now(timezone.utc).isoformat(), "points": points}, ensure_ascii=False)


# --- NEW: CoinDesk Official RSS Feed (with SQLite-cached HU translation) ---
async def fetch_coindesk_rss(client: httpx.AsyncClient) -> str:
    res = await client.get(
        "https://www.coindesk.com/arc/outboundfeeds/rss/",
        headers={"User-Agent": "Mozilla/5.0 (compatible; TerminalAlpha/2.0)", "Accept": "application/rss+xml, text/xml"},
        timeout=15,
    )
    res.raise_for_status()
    xml = res.text

    def _tag(block: str, name: str) -> str:
        m = re.search(rf"<{name}[^>]*>([\s\S]*?)</{name}>", block, re.I)
        if not m:
            return ""
        val = m.group(1).strip()
        val = re.sub(r"^<!\[CDATA\[([\s\S]*?)\]\]>$", r"\1", val)
        return strip_html(val)

    items = []
    for m in re.finditer(r"<item>([\s\S]*?)</item>", xml, re.I):
        if len(items) >= 20:
            break
        block = m.group(1)
        title = _tag(block, "title")
        link = _tag(block, "link")
        desc = _tag(block, "description")
        pub_date = _tag(block, "pubDate")
        category = _tag(block, "category") or "CoinDesk"
        if not title or not link:
            continue
        items.append(
            {
                "id": hashlib.sha256(link.encode("utf-8")).hexdigest()[:16],
                "title": title,
                "description": desc[:360],
                "url": link,
                "pubDate": pub_date,
                "category": category,
            }
        )

    if not items:
        raise RuntimeError("Empty CoinDesk RSS")

    async def _localize_cd(item: dict[str, Any]) -> dict[str, Any]:
        t_hu, d_hu = await asyncio.gather(
            translate_to_hu(client, item["title"]),
            translate_to_hu(client, item["description"]) if item["description"] else asyncio.sleep(0, result=""),
        )
        item["titleHu"] = t_hu or item["title"]
        item["descriptionHu"] = d_hu or item["description"]
        return item

    items = list(await asyncio.gather(*(_localize_cd(i) for i in items)))
    return json.dumps(
        {"ok": True, "fetchedAt": datetime.now(timezone.utc).isoformat(), "items": items},
        ensure_ascii=False,
    )


async def fetch_tipranks_news(client: httpx.AsyncClient) -> str:
    items = await fetch_tipranks_rss_items(client, limit=25)
    if not items:
        raise RuntimeError("Empty TipRanks RSS feed")

    async def _localize_tr(item: dict[str, Any]) -> dict[str, Any]:
        t_hu = await translate_to_hu(client, item["title"])
        item["titleHu"] = t_hu or item["title"]
        return item

    items = list(await asyncio.gather(*(_localize_tr(i) for i in items)))
    return json.dumps(
        {"ok": True, "fetchedAt": datetime.now(timezone.utc).isoformat(), "items": items},
        ensure_ascii=False,
    )


# =============================================================================
# 4) SCHEDULED FEED REGISTRY + SINGLE-FLIGHT LOCKS
# =============================================================================
FEED_JOBS = {
    "coingecko_markets": (480, fetch_coingecko_markets),        # 8 perc  (~5 400/hó)
    "coingecko_global": (1200, fetch_coingecko_global),         # 20 perc (~2 160/hó)
    "coingecko_stablecoins": (3600, fetch_coingecko_stablecoins),  # 60 perc (~720/hó)
    "social_feed": (180, fetch_social_feed),                    # 3 perc
    "binance_futures": (120, fetch_binance_futures),            # 2 perc  (0 API kulcs)
    "defillama_onchain": (900, fetch_defillama_onchain),        # 15 perc (0 API kulcs)
    "macro_quotes": (600, fetch_macro_quotes),                  # 10 perc (yfinance)
    "fx_huf": (1800, fetch_fx_huf),                             # 30 perc (USD/EUR/CAD -> HUF)
    "macro_correlation": (1800, fetch_macro_correlation),       # 30 perc (yfinance)
    "cmc_fear_greed": (900, fetch_cmc_fear_greed),              # 15 perc (~2 880/hó)
    "cmc_fear_greed_history": (3600, fetch_cmc_fear_greed_history),  # 60 perc (~720/hó)
    "lunarcrush_intel": (300, fetch_lunarcrush_intel),          # 5 perc
    "coindesk_rss": (300, fetch_coindesk_rss),                  # 5 perc (RSS)
    "tipranks_news": (900, fetch_tipranks_news),                # 15 perc (Google News RSS -> TipRanks)
    "coinmarketcal_events": (600, fetch_coinmarketcal_events),  # 10 perc
    "ff_calendar": (900, fetch_ff_calendar),                    # 15 perc
}

_locks: dict[str, asyncio.Lock] = {}
_http_client: httpx.AsyncClient | None = None


def _get_lock(key: str) -> asyncio.Lock:
    if key not in _locks:
        _locks[key] = asyncio.Lock()
    return _locks[key]


async def get_or_refresh(key: str, force: bool = False) -> tuple[str, str, str]:
    """Returns (payload_text, cache_header, updated_iso)."""
    ttl, fetcher = FEED_JOBS[key]
    cached = db_get(key)
    if not force and cached and (time.time() - cached[1]) < ttl:
        return cached[0], "HIT", cached[2]

    async with _get_lock(key):
        # Re-check after acquiring lock (single-flight deduplication)
        cached = db_get(key)
        if not force and cached and (time.time() - cached[1]) < ttl:
            return cached[0], "HIT", cached[2]
        assert _http_client is not None
        try:
            text = await fetcher(_http_client)
            _, _, iso = db_set(key, text)
            return text, "MISS", iso
        except Exception as exc:
            if cached:
                print(f"[WARN] {key} refresh failed ({exc}); serving stale SQLite cache.", flush=True)
                return cached[0], "STALE", cached[2]
            raise


SCORING_SNAPSHOT_INTERVAL_SEC = 4 * 3600  # 4 óránkénti automatikus snapshot


async def get_binance_orderbook_cached(client: httpx.AsyncClient, force: bool = False) -> str | None:
    """60 másodperces SQLite cache a Binance BTCUSDT és ETHUSDT Depth API-hoz."""
    key = "binance_orderbook_depth"
    cached = db_get(key)
    if not force and cached and (time.time() - cached[1]) < 60:
        return cached[0]
    try:
        r_btc, r_eth = await asyncio.gather(
            client.get("https://api.binance.com/api/v3/depth", params={"symbol": "BTCUSDT", "limit": 100}, timeout=8),
            client.get("https://api.binance.com/api/v3/depth", params={"symbol": "ETHUSDT", "limit": 100}, timeout=8),
            return_exceptions=True,
        )
        books: dict[str, Any] = {}
        if isinstance(r_btc, httpx.Response) and r_btc.status_code == 200:
            books["BTCUSDT"] = r_btc.json()
        if isinstance(r_eth, httpx.Response) and r_eth.status_code == 200:
            books["ETHUSDT"] = r_eth.json()
        if books:
            text, _, _ = db_set(key, {"fetchedAt": datetime.now(timezone.utc).isoformat(), "books": books})
            return text
    except Exception as exc:
        print(f"[WARN] binance_orderbook refresh failed: {exc}", flush=True)
    return cached[0] if cached else None


async def compute_and_store_portfolio_scoring(
    capital: float = 10000.0,
    force_orderbook: bool = False,
    force_snapshot: bool = False,
) -> dict[str, Any]:
    assert _http_client is not None
    ob_json = await get_binance_orderbook_cached(_http_client, force=force_orderbook)

    bf_row = db_get("binance_futures")
    dl_row = db_get("defillama_onchain")
    mq_row = db_get("macro_quotes")
    mc_row = db_get("macro_correlation")
    fg_row = db_get("cmc_fear_greed")
    lc_row = db_get("lunarcrush_intel")
    cd_row = db_get("coindesk_rss")
    ff_row = db_get("ff_calendar")
    cmcal_row = db_get("coinmarketcal_events")
    soc_row = db_get("social_feed")

    result = await asyncio.to_thread(
        compute_portfolio_scoring,
        binance_futures_json=bf_row[0] if bf_row else None,
        defillama_json=dl_row[0] if dl_row else None,
        macro_quotes_json=mq_row[0] if mq_row else None,
        macro_corr_json=mc_row[0] if mc_row else None,
        cmc_fg_json=fg_row[0] if fg_row else None,
        lunarcrush_json=lc_row[0] if lc_row else None,
        coindesk_json=cd_row[0] if cd_row else None,
        ff_calendar_json=ff_row[0] if ff_row else None,
        coinmarketcal_json=cmcal_row[0] if cmcal_row else None,
        social_feed_json=soc_row[0] if soc_row else None,
        orderbook_json=ob_json,
        capital_usd=capital,
    )

    latest_ts = db_get_latest_scoring_ts()
    if force_snapshot or latest_ts is None or (time.time() - latest_ts) >= SCORING_SNAPSHOT_INTERVAL_SEC:
        try:
            db_insert_scoring_snapshot(result)
        except Exception as exc:
            print(f"[WARN] scoring_history insert failed: {exc}", flush=True)
    return result


async def scheduler_loop() -> None:
    """Periodically refreshes stale feeds in the background into SQLite + 4h scoring snapshot."""
    await asyncio.sleep(1)
    while True:
        for key, (ttl, _) in FEED_JOBS.items():
            cached = db_get(key)
            if not cached or (time.time() - cached[1]) >= ttl:
                try:
                    await get_or_refresh(key, force=False)
                except Exception as exc:
                    print(f"[SCHEDULER] {key} skipped: {exc}", flush=True)

        # 4 óránkénti (és indításkori) Alpha Score snapshot mentés az SQLite scoring_history táblába
        try:
            latest_ts = db_get_latest_scoring_ts()
            if latest_ts is None or (time.time() - latest_ts) >= SCORING_SNAPSHOT_INTERVAL_SEC:
                res = await compute_and_store_portfolio_scoring(capital=10000.0, force_snapshot=True)
                db_set("portfolio_scoring_v3", res)
                print(f"[SCHEDULER] scoring_history snapshot saved (Alpha={res.get('totalScore')})", flush=True)
        except Exception as exc:
            print(f"[SCHEDULER] scoring_history snapshot skipped: {exc}", flush=True)

        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _http_client
    init_db()
    _http_client = httpx.AsyncClient(headers=HTTP_HEADERS, follow_redirects=True)
    task = asyncio.create_task(scheduler_loop())
    # arb_engine indulásakor ALSZIK (0 MB RAM, 0 WS) — csak a fül megnyitásakor ébred fel (On-Demand)
    try:
        yield
    finally:
        await arb_engine.stop()
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        await _http_client.aclose()


app = FastAPI(title="Terminal Alpha Backend", lifespan=lifespan)


# =============================================================================
# 5) API ROUTES (matches React frontend 1-to-1)
# =============================================================================
def _json_resp(text: str, cache_status: str) -> Response:
    return Response(content=text, media_type="application/json; charset=utf-8", headers={"X-Cache": cache_status})


@app.get("/api/health")
async def api_health():
    return {"status": "ok", "db": str(DB_PATH.name), "feeds": db_list_meta()}


@app.get("/api/ff-calendar")
async def api_ff_calendar(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("ff_calendar", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/ff-scraper")
async def api_ff_scraper(refresh: int = 0):
    try:
        text, status, iso = await get_or_refresh("ff_calendar", force=bool(refresh))
        payload = build_ff_scraper_payload(text, iso)
        return _json_resp(json.dumps(payload, ensure_ascii=False), status)
    except Exception as exc:
        return JSONResponse({"error": str(exc), "events": []}, status_code=502)


@app.get("/api/x/feed")
async def api_x_feed(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("social_feed", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "error": str(exc), "posts": []}, status_code=502)


@app.get("/api/coingecko/markets")
async def api_cg_markets(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("coingecko_markets", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/coingecko/global")
async def api_cg_global(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("coingecko_global", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/coingecko/stablecoins")
async def api_cg_stablecoins(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("coingecko_stablecoins", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/coingecko/search")
async def api_cg_search(q: str = Query(default="")):
    term = q.strip().lower()
    if not term:
        return {"coins": []}
    key = f"cg_search:{term}"
    cached = db_get(key)
    if cached and (time.time() - cached[1]) < 300:
        return _json_resp(cached[0], "HIT")
    assert _http_client is not None
    try:
        params = {"query": term}
        if CG_KEY:
            params["x_cg_demo_api_key"] = CG_KEY
        res = await _http_client.get("https://api.coingecko.com/api/v3/search", params=params, timeout=12)
        res.raise_for_status()
        coins = [
            {
                "id": c.get("id"),
                "symbol": str(c.get("symbol", "")).upper(),
                "name": c.get("name"),
                "thumb": c.get("thumb"),
                "rank": c.get("market_cap_rank"),
            }
            for c in (res.json().get("coins") or [])[:8]
        ]
        text, _, _ = db_set(key, {"coins": coins})
        return _json_resp(text, "MISS")
    except Exception as exc:
        if cached:
            return _json_resp(cached[0], "STALE")
        return JSONResponse({"coins": [], "error": str(exc)}, status_code=502)


@app.get("/api/coingecko/coin-chart")
async def api_cg_coin_chart(id: str = Query(default="bitcoin"), days: str = Query(default="7")):
    coin_id = id.strip().lower() or "bitcoin"
    d = days if days in ("1", "7", "30") else "7"
    key = f"cg_chart:{coin_id}:{d}"
    cached = db_get(key)
    if cached and (time.time() - cached[1]) < 60:
        return _json_resp(cached[0], "HIT")
    assert _http_client is not None
    try:
        m_params = {"vs_currency": "usd", "ids": coin_id, "price_change_percentage": "24h,7d"}
        c_params = {"vs_currency": "usd", "days": d}
        if CG_KEY:
            m_params["x_cg_demo_api_key"] = CG_KEY
            c_params["x_cg_demo_api_key"] = CG_KEY
        m_res, c_res = await asyncio.gather(
            _http_client.get("https://api.coingecko.com/api/v3/coins/markets", params=m_params, timeout=15),
            _http_client.get(f"https://api.coingecko.com/api/v3/coins/{coin_id}/market_chart", params=c_params, timeout=15),
        )
        m_res.raise_for_status()
        c_res.raise_for_status()
        m_list = m_res.json()
        market = m_list[0] if isinstance(m_list, list) and m_list else {}
        prices = c_res.json().get("prices") or []
        first = prices[0][1] if prices else None
        last = prices[-1][1] if prices else None
        range_change = ((last - first) / first) * 100 if (first and last) else None

        body = {
            "id": coin_id,
            "symbol": str(market.get("symbol") or coin_id).upper(),
            "name": market.get("name") or coin_id,
            "image": market.get("image"),
            "price": market.get("current_price") if market.get("current_price") is not None else last,
            "change24h": market.get("price_change_percentage_24h"),
            "rangeChange": range_change,
            "high24h": market.get("high_24h"),
            "low24h": market.get("low_24h"),
            "marketCap": market.get("market_cap"),
            "days": d,
            "prices": prices,
        }
        text, _, _ = db_set(key, body)
        return _json_resp(text, "MISS")
    except Exception as exc:
        if cached:
            return _json_resp(cached[0], "STALE")
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/cmc/fear-greed")
async def api_cmc_fg(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("cmc_fear_greed", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/cmc/fear-greed/history")
async def api_cmc_fg_history(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("cmc_fear_greed_history", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"points": [], "error": str(exc)}, status_code=502)


@app.get("/api/lunarcrush/intel")
async def api_lunarcrush_intel(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("lunarcrush_intel", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "news": [], "posts": [], "coins": [], "error": str(exc)}, status_code=502)


@app.get("/api/coinmarketcal/events")
async def api_cmcal_events(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("coinmarketcal_events", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)


@app.get("/api/binance/futures")
async def api_binance_futures(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("binance_futures", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "items": [], "error": str(exc)}, status_code=502)


@app.get("/api/binance/klines")
async def api_binance_klines(
    symbol: str = Query(default="BTCUSDT"),
    interval: str = Query(default="1h"),
    limit: int = Query(default=96),
):
    sym = re.sub(r"[^A-Z0-9]", "", symbol.upper()) or "BTCUSDT"
    if not sym.endswith("USDT"):
        sym = f"{sym}USDT"
    iv = interval if interval in ("15m", "1h", "4h", "1d") else "1h"
    lim = max(20, min(200, limit))
    key = f"bn_klines:{sym}:{iv}:{lim}"
    cached = db_get(key)
    if cached and (time.time() - cached[1]) < 60:
        return _json_resp(cached[0], "HIT")
    assert _http_client is not None
    try:
        res = await _http_client.get(
            "https://api.binance.com/api/v3/klines",
            params={"symbol": sym, "interval": iv, "limit": lim},
            timeout=10,
        )
        res.raise_for_status()
        candles = [
            {
                "time": int(k[0] // 1000),
                "open": float(k[1]),
                "high": float(k[2]),
                "low": float(k[3]),
                "close": float(k[4]),
            }
            for k in res.json()
        ]
        text, _, _ = db_set(key, {"ok": True, "symbol": sym, "interval": iv, "candles": candles})
        return _json_resp(text, "MISS")
    except Exception as exc:
        if cached:
            return _json_resp(cached[0], "STALE")
        return JSONResponse({"ok": False, "candles": [], "error": str(exc)}, status_code=200)


@app.get("/api/defillama/onchain")
async def api_defillama_onchain(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("defillama_onchain", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "chains": [], "stablecoins": [], "error": str(exc)}, status_code=502)


@app.get("/api/macro/quotes")
async def api_macro_quotes(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("macro_quotes", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "items": [], "error": str(exc)}, status_code=502)


@app.get("/api/fx/huf")
async def api_fx_huf(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("fx_huf", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "rates": {}, "error": str(exc)}, status_code=502)


@app.get("/api/macro/correlation")
async def api_macro_correlation(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("macro_correlation", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "points": [], "error": str(exc)}, status_code=502)


@app.get("/api/coindesk/rss")
async def api_coindesk_rss(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("coindesk_rss", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "items": [], "error": str(exc)}, status_code=502)


@app.get("/api/news/tipranks")
async def api_news_tipranks(refresh: int = 0):
    try:
        text, status, _ = await get_or_refresh("tipranks_news", force=bool(refresh))
        return _json_resp(text, status)
    except Exception as exc:
        return JSONResponse({"ok": False, "items": [], "error": str(exc)}, status_code=502)


@app.get("/api/portfolio-scoring")
async def api_portfolio_scoring(
    capital: float = Query(default=10000.0, ge=100.0, le=10000000.0),
    refresh: int = 0,
    snapshot: int = 0,
):
    cache_key = "portfolio_scoring_v3"
    cached = db_get(cache_key)
    if not refresh and not snapshot and cached and (time.time() - cached[1]) < 60:
        payload = json.loads(cached[0])
        if abs(payload.get("capitalUsd", 10000.0) - capital) < 1e-6:
            return _json_resp(cached[0], "HIT")

    try:
        result = await compute_and_store_portfolio_scoring(
            capital=capital,
            force_orderbook=bool(refresh),
            force_snapshot=bool(snapshot),
        )
        text, _, _ = db_set(cache_key, result)
        return _json_resp(text, "MISS")
    except Exception as exc:
        if cached:
            return _json_resp(cached[0], "STALE")
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=502)


@app.get("/api/portfolio-scoring/history")
async def api_portfolio_scoring_history(limit: int = Query(default=120, ge=1, le=500)):
    try:
        points = db_get_scoring_history(limit=limit)
        return {"ok": True, "count": len(points), "points": points}
    except Exception as exc:
        return JSONResponse({"ok": False, "count": 0, "points": [], "error": str(exc)}, status_code=500)


@app.get("/api/portfolio-scoring/altcoin-screener")
async def api_altcoin_screener(refresh: int = 0):
    cache_key = "altcoin_screener_v1"
    cached = db_get(cache_key)
    if not refresh and cached and (time.time() - cached[1]) < 600:
        return _json_resp(cached[0], "HIT")

    # Ha a CoinGecko Markets cache még régi (< 60 coin vagy nincs 30d), egyszer frissítjük
    cg_row = db_get("coingecko_markets")
    need_cg_upgrade = True
    if cg_row:
        try:
            arr = json.loads(cg_row[0])
            if isinstance(arr, list) and len(arr) >= 60 and "price_change_percentage_30d_in_currency" in (arr[0] or {}):
                need_cg_upgrade = False
        except Exception:
            need_cg_upgrade = True
    if need_cg_upgrade:
        try:
            await get_or_refresh("coingecko_markets", force=True)
            cg_row = db_get("coingecko_markets")
        except Exception:
            pass

    ps_row = db_get("portfolio_scoring_v3")
    if not ps_row:
        try:
            ps_res = await compute_and_store_portfolio_scoring(capital=10000.0)
            db_set("portfolio_scoring_v3", ps_res)
            ps_row = db_get("portfolio_scoring_v3")
        except Exception:
            ps_row = None

    mq_row = db_get("macro_quotes")
    lc_row = db_get("lunarcrush_intel")
    dl_row = db_get("defillama_onchain")

    try:
        result = await asyncio.to_thread(
            compute_altcoin_screener,
            cg_markets_json=cg_row[0] if cg_row else None,
            portfolio_scoring_json=ps_row[0] if ps_row else None,
            macro_quotes_json=mq_row[0] if mq_row else None,
            lunarcrush_json=lc_row[0] if lc_row else None,
            defillama_json=dl_row[0] if dl_row else None,
        )
        text, _, _ = db_set(cache_key, result)
        return _json_resp(text, "MISS")
    except Exception as exc:
        if cached:
            return _json_resp(cached[0], "STALE")
        return JSONResponse({"ok": False, "error": str(exc), "coins": []}, status_code=502)


# =============================================================================
# 5b) ULTRA-LOW LATENCY MiCA ARBITRAGE SCANNER (RAM-ONLY REST + SSE STREAM)
# =============================================================================
@app.get("/api/arbitrage/scanner")
async def api_arbitrage_scanner(
    symbol: str = Query(default="BTC/EUR"),
    fee_mode: str = Query(default="standard"),
    trade_amount: float = Query(default=1000.0, ge=100.0, le=1000000.0),
):
    await arb_engine.ensure_running()
    sym = normalize_symbol(symbol)
    fm = fee_mode if fee_mode in ("standard", "exchange", "vip") else "standard"
    snap = arb_engine.get_snapshot(sym, fee_mode=fm, trade_amount=trade_amount)
    return JSONResponse(snap, headers={"Cache-Control": "no-store"})


@app.get("/api/arbitrage/stream")
async def api_arbitrage_stream(
    symbol: str = Query(default="BTC/EUR"),
    fee_mode: str = Query(default="standard"),
    trade_amount: float = Query(default=1000.0, ge=100.0, le=1000000.0),
):
    await arb_engine.ensure_running()
    sym = normalize_symbol(symbol)
    fm = fee_mode if fee_mode in ("standard", "exchange", "vip") else "standard"

    async def event_gen():
        q = arb_engine.subscribe(sym)
        try:
            first = arb_engine.get_snapshot(sym, fee_mode=fm, trade_amount=trade_amount)
            yield f"data: {json.dumps(first, ensure_ascii=False)}\n\n"
            while True:
                try:
                    await asyncio.wait_for(q.get(), timeout=5.0)
                    snap = arb_engine.get_snapshot(sym, fee_mode=fm, trade_amount=trade_amount)
                    yield f"data: {json.dumps(snap, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    snap = arb_engine.get_snapshot(sym, fee_mode=fm, trade_amount=trade_amount)
                    yield f"data: {json.dumps(snap, ensure_ascii=False)}\n\n"
        except asyncio.CancelledError:
            return
        finally:
            arb_engine.unsubscribe(sym, q)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# Serve built React SPA in production if dist/ exists
if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        candidate = DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(DIST_DIR / "index.html")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="info")

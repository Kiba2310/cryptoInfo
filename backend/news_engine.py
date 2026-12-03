#!/usr/bin/env python3
"""
Terminal Alpha — Official RSS News Syndication Engine (TipRanks via Google News RSS)
====================================================================================
Szabványos, nyilvános Google News RSS XML feedet olvas (xml.etree.ElementTree),
kizárólag a tipranks.com/news kriptó, AI/tech, ETF és makró cikkeihez.
"""

from __future__ import annotations

import hashlib
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

TIPRANKS_RSS_URL = (
    "https://news.google.com/rss/search"
    "?q=site:tipranks.com/news+(Crypto+OR+Bitcoin+OR+NVIDIA+OR+Fed+OR+Tech+OR+ETF+OR+Macro)"
    "&hl=en-US&gl=US&ceid=US:en"
)


def _classify_topic(title: str) -> str:
    low = title.lower()
    if any(k in low for k in ("bitcoin", "btc", "crypto", "ethereum", "eth", "solana", "xrp", "coinbase", "mstr", "microstrategy", "stablecoin")):
        return "Crypto"
    if any(k in low for k in ("etf", "qqq", "spy", "vanguard", "blackrock", "ishares", "fund")):
        return "ETF"
    if any(k in low for k in ("fed", "fomc", "inflation", "cpi", "rate", "macro", "treasury", "recession", "economy", "jobs", "tariff", "powell")):
        return "Macro / Fed"
    if any(k in low for k in ("nvidia", "nvda", "ai ", "artificial intelligence", "amd", "apple", "microsoft", "alphabet", "google", "meta", "tesla", "chip", "semiconductor", "tech")):
        return "AI / Tech"
    return "Markets"


def _clean_title(raw: str) -> str:
    t = (raw or "").strip()
    t = re.sub(r"\s*[-–|]\s*TipRanks\s*$", "", t, flags=re.IGNORECASE).strip()
    return t


async def fetch_tipranks_rss_items(client: httpx.AsyncClient, limit: int = 25) -> list[dict[str, Any]]:
    res = await client.get(
        TIPRANKS_RSS_URL,
        headers={
            "User-Agent": "TerminalAlpha/5.0",
            "Accept": "application/rss+xml, application/xml, text/xml",
        },
        timeout=15.0,
    )
    res.raise_for_status()
    root = ET.fromstring(res.text)

    parsed_rows: list[tuple[float, dict[str, Any]]] = []
    seen_titles: set[str] = set()

    for item in root.findall(".//item"):
        raw_title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        pub_raw = (item.findtext("pubDate") or "").strip()
        if not raw_title or not link:
            continue

        title = _clean_title(raw_title)
        dedup_key = title.lower()
        if not title or dedup_key in seen_titles:
            continue
        seen_titles.add(dedup_key)

        pub_ts = 0.0
        pub_iso = None
        if pub_raw:
            try:
                dt = parsedate_to_datetime(pub_raw)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                dt_utc = dt.astimezone(timezone.utc)
                pub_ts = dt_utc.timestamp()
                pub_iso = dt_utc.isoformat()
            except Exception:
                pass

        item_id = hashlib.sha256(f"{title}|{link}".encode("utf-8")).hexdigest()[:16]
        parsed_rows.append(
            (
                pub_ts,
                {
                    "id": item_id,
                    "title": title,
                    "url": link,
                    "pubDate": pub_raw,
                    "pubIso": pub_iso,
                    "topic": _classify_topic(title),
                    "source": "TipRanks",
                },
            )
        )

    parsed_rows.sort(key=lambda pair: pair[0], reverse=True)
    return [row for _, row in parsed_rows[:limit]]

#!/usr/bin/env python3
"""
Terminal Alpha — Institutional Multi-Factor Quantitative Scoring Engine v3.5 (0–100)
====================================================================================
5 súlyozott pillér + Omnichannel Event & Shock Pajzs + Binance Orderbook Depth (±2%)
+ ATR-alapú 3-lépcsős DCA / Stop-Loss / TP / R:R Végrehajtási Terv:

  1. Trend & Struktúra (30 pont)        — Binance Spot Klines (limit=250, BTC/ETH/SOL)
                                          SMA_20/50/200, MACD(12,26,9), BB(20,2) Squeeze,
                                          ATR(14), RSI(14) + Orderbook ±2% Bid/Ask Imbalance
  2. Tőkeáttétel & Derivátumok (20 pt)  — Binance Futures Funding Rate + 24h OI változás
  3. On-Chain Likviditás (20 pont)      — DeFiLlama 1N/7N/30N nettó stablecoin áramlás
  4. Makro Ellenszél / Hátszél (15 pt)  — Yahoo Finance DXY 14N trend, VIX, S&P 500
  5. Piaci Hangulat & Kontra (15 pont)  — CMC Fear & Greed + LunarCrush + CoinDesk RSS
  +  Omnichannel Event & Shock Pajzs    — Forex Factory + CoinMarketCal + CoinDesk +
                                          LunarCrush + Whale Alert + Lookonchain + DeFiLlama + Macro
  +  ATR Execution Plan                 — BTC / ETH / SOL 3-lépcsős DCA, Invalidáció, TP1/TP2, R:R
"""

from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from typing import Any

import pandas as pd
import requests

BINANCE_KLINES_URL = "https://api.binance.com/api/v3/klines"
BINANCE_DEPTH_URL = "https://api.binance.com/api/v3/depth"
BINANCE_OI_HIST_URL = "https://fapi.binance.com/futures/data/openInterestHist"


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _parse_iso_dt(raw: str | None) -> datetime | None:
    if not raw:
        return None
    s = str(raw).strip()
    if not s:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _round_price(val: float) -> float:
    a = abs(val)
    if a >= 1000:
        return round(val, 1)
    if a >= 10:
        return round(val, 2)
    if a >= 0.1:
        return round(val, 4)
    if a >= 0.001:
        return round(val, 6)
    return round(val, 8)


# =============================================================================
# MODUL 2: LIKVIDITÁSI ORDERBOOK EGYENSÚLY (Binance Depth API, ±2% sáv)
# =============================================================================
def _analyze_depth_payload(symbol: str, payload: dict[str, Any]) -> dict[str, Any]:
    bids = payload.get("bids") or []
    asks = payload.get("asks") or []
    if not bids or not asks:
        raise ValueError(f"Üres orderbook ({symbol})")

    best_bid = float(bids[0][0])
    best_ask = float(asks[0][0])
    mid = (best_bid + best_ask) / 2.0
    low_bound = mid * 0.98
    high_bound = mid * 1.02

    bid_usd = sum(float(p) * float(q) for p, q in bids if float(p) >= low_bound)
    ask_usd = sum(float(p) * float(q) for p, q in asks if float(p) <= high_bound)
    total_usd = bid_usd + ask_usd

    if total_usd <= 0:
        bid_ratio = 50.0
        imbalance_pct = 0.0
    else:
        bid_ratio = (bid_usd / total_usd) * 100.0
        imbalance_pct = ((bid_usd - ask_usd) / total_usd) * 100.0

    # Bid > Ask +30% => bid_usd >= 1.3 * ask_usd (strong_bid)
    # Ask > Bid +30% => ask_usd >= 1.3 * bid_usd (strong_ask)
    if ask_usd > 0 and bid_usd >= ask_usd * 1.30:
        wall_signal = "strong_bid"
        label_hu = "Erős Vételi Fal (Bid > Ask +30%)"
        label_en = "Strong Bid Wall (Bid > Ask +30%)"
    elif bid_usd > 0 and ask_usd >= bid_usd * 1.30:
        wall_signal = "strong_ask"
        label_hu = "Erős Eladási Fal (Ask > Bid +30%)"
        label_en = "Heavy Ask Wall (Ask > Bid +30%)"
    elif imbalance_pct >= 8.0:
        wall_signal = "bid_leaning"
        label_hu = "Vételi túlsúly"
        label_en = "Bid Leaning"
    elif imbalance_pct <= -8.0:
        wall_signal = "ask_leaning"
        label_hu = "Eladási túlsúly"
        label_en = "Ask Leaning"
    else:
        wall_signal = "balanced"
        label_hu = "Kiegyensúlyozott könyv"
        label_en = "Balanced Book"

    spread_bps = ((best_ask - best_bid) / mid * 10000.0) if mid > 0 else 0.0

    return {
        "symbol": symbol.replace("USDT", ""),
        "pair": symbol,
        "midPrice": _round_price(mid),
        "bidUsd": round(bid_usd, 0),
        "askUsd": round(ask_usd, 0),
        "totalUsd": round(total_usd, 0),
        "bidRatioPct": round(bid_ratio, 1),
        "askRatioPct": round(100.0 - bid_ratio, 1),
        "imbalancePct": round(imbalance_pct, 1),
        "spreadBps": round(spread_bps, 2),
        "wallSignal": wall_signal,
        "labelHu": label_hu,
        "labelEn": label_en,
    }


def fetch_orderbook_snapshot(orderbook_json: str | None = None) -> dict[str, Any]:
    """Elemzi a 60 mp-es SQLite cache-ből kapott (vagy élő Binance Depth) BTC & ETH orderbook adatot."""
    raw_map: dict[str, Any] = {}
    if orderbook_json:
        try:
            parsed = json.loads(orderbook_json)
            if isinstance(parsed, dict) and parsed.get("books"):
                raw_map = parsed["books"]
        except Exception:
            raw_map = {}

    results: dict[str, Any] = {}
    for sym in ("BTCUSDT", "ETHUSDT"):
        payload = raw_map.get(sym)
        if not payload:
            try:
                res = requests.get(
                    BINANCE_DEPTH_URL,
                    params={"symbol": sym, "limit": 100},
                    headers={"User-Agent": "TerminalAlpha/3.5"},
                    timeout=8,
                )
                if res.status_code == 200:
                    payload = res.json()
            except Exception:
                payload = None
        if isinstance(payload, dict) and payload.get("bids") and payload.get("asks"):
            try:
                results[sym.replace("USDT", "").lower()] = _analyze_depth_payload(sym, payload)
            except Exception:
                pass

    btc_ob = results.get("btc")
    eth_ob = results.get("eth")
    combined_bid = (btc_ob["bidUsd"] if btc_ob else 0.0) + (eth_ob["bidUsd"] if eth_ob else 0.0)
    combined_ask = (btc_ob["askUsd"] if btc_ob else 0.0) + (eth_ob["askUsd"] if eth_ob else 0.0)
    combined_tot = combined_bid + combined_ask
    combined_imb = round(((combined_bid - combined_ask) / combined_tot) * 100.0, 1) if combined_tot > 0 else 0.0

    if combined_ask > 0 and combined_bid >= combined_ask * 1.30:
        combined_signal = "strong_bid"
        summary_hu = "Erős vételi falak (Bid > Ask +30%) támasztják alulról a BTC/ETH könyvet."
        summary_en = "Strong bid walls (Bid > Ask +30%) cushion BTC/ETH orderbooks."
    elif combined_bid > 0 and combined_ask >= combined_bid * 1.30:
        combined_signal = "strong_ask"
        summary_hu = "Sűrű eladási falak (Ask > Bid +30%) tornyosulnak a piaci ár felett."
        summary_en = "Heavy ask walls (Ask > Bid +30%) stack above current spot price."
    else:
        combined_signal = "balanced"
        summary_hu = "Kiegyensúlyozott ±2%-os spot ajánlati könyv BTC és ETH piacon."
        summary_en = "Balanced ±2% spot orderbook liquidity across BTC and ETH."

    return {
        "ok": bool(btc_ob or eth_ob),
        "bandPct": 2.0,
        "btc": btc_ob,
        "eth": eth_ob,
        "combinedBidUsd": round(combined_bid, 0),
        "combinedAskUsd": round(combined_ask, 0),
        "combinedImbalancePct": combined_imb,
        "combinedSignal": combined_signal,
        "summaryHu": summary_hu,
        "summaryEn": summary_en,
    }


# =============================================================================
# 1) PILLÉR: TREND & STRUKTÚRA (30 PONT) — Binance Spot Klines (limit=250) + Depth
# =============================================================================
def fetch_binance_technicals(symbol: str, limit: int = 250) -> dict[str, Any]:
    res = requests.get(
        BINANCE_KLINES_URL,
        params={"symbol": symbol, "interval": "1d", "limit": limit},
        headers={"User-Agent": "TerminalAlpha/3.5"},
        timeout=12,
    )
    res.raise_for_status()
    raw = res.json()
    if not isinstance(raw, list) or len(raw) < 60:
        raise ValueError(f"Kevés gyertyaadat ({symbol})")

    df = pd.DataFrame(
        raw,
        columns=[
            "open_time", "open", "high", "low", "close", "volume",
            "close_time", "quote_vol", "trades", "taker_buy_base", "taker_buy_quote", "ignore",
        ],
    )
    for col in ("open", "high", "low", "close", "volume"):
        df[col] = pd.to_numeric(df[col], errors="coerce")

    close = df["close"]
    high = df["high"]
    low = df["low"]

    df["SMA_20"] = close.rolling(20).mean()
    df["SMA_50"] = close.rolling(50).mean()
    df["SMA_200"] = close.rolling(min(200, len(df))).mean()

    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    df["MACD"] = ema12 - ema26
    df["MACD_SIGNAL"] = df["MACD"].ewm(span=9, adjust=False).mean()
    df["MACD_HIST"] = df["MACD"] - df["MACD_SIGNAL"]

    std20 = close.rolling(20).std()
    df["BB_UPPER"] = df["SMA_20"] + 2.0 * std20
    df["BB_LOWER"] = df["SMA_20"] - 2.0 * std20
    df["BB_WIDTH_PCT"] = ((df["BB_UPPER"] - df["BB_LOWER"]) / df["SMA_20"]) * 100.0

    prev_close = close.shift(1)
    tr = pd.concat(
        [high - low, (high - prev_close).abs(), (low - prev_close).abs()],
        axis=1,
    ).max(axis=1)
    df["ATR_14"] = tr.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()

    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = gain.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0, float("nan"))
    df["RSI_14"] = (100.0 - (100.0 / (1.0 + rs))).fillna(50.0)

    latest = df.iloc[-1]
    prev = df.iloc[-2]

    price = float(latest["close"])
    sma20 = float(latest["SMA_20"])
    sma50 = float(latest["SMA_50"])
    sma200 = float(latest["SMA_200"])
    macd = float(latest["MACD"])
    macd_sig = float(latest["MACD_SIGNAL"])
    macd_hist = float(latest["MACD_HIST"])
    prev_hist = float(prev["MACD_HIST"])
    bb_upper = float(latest["BB_UPPER"])
    bb_lower = float(latest["BB_LOWER"])
    bb_width = float(latest["BB_WIDTH_PCT"])
    bb_p25 = float(df["BB_WIDTH_PCT"].tail(90).quantile(0.25))
    bb_squeeze = bb_width <= max(10.0, bb_p25)
    atr14 = float(latest["ATR_14"])
    atr_pct = (atr14 / price * 100.0) if price else 0.0
    rsi14 = float(latest["RSI_14"])

    close_7d = float(close.iloc[-8]) if len(df) >= 8 else price
    pct_7d = ((price - close_7d) / close_7d * 100.0) if close_7d else 0.0

    return {
        "symbol": symbol.replace("USDT", ""),
        "pair": symbol,
        "price": round(price, 2),
        "sma20": round(sma20, 2),
        "sma50": round(sma50, 2),
        "sma200": round(sma200, 2),
        "distSma20Pct": round(((price - sma20) / sma20) * 100.0, 2) if sma20 else 0.0,
        "distSma50Pct": round(((price - sma50) / sma50) * 100.0, 2) if sma50 else 0.0,
        "distSma200Pct": round(((price - sma200) / sma200) * 100.0, 2) if sma200 else 0.0,
        "aboveSma20": price > sma20,
        "aboveSma50": price > sma50,
        "aboveSma200": price > sma200,
        "macd": round(macd, 2),
        "macdSignal": round(macd_sig, 2),
        "macdHist": round(macd_hist, 2),
        "macdBullish": macd > macd_sig,
        "macdHistRising": macd_hist > prev_hist,
        "bbUpper": round(bb_upper, 2),
        "bbLower": round(bb_lower, 2),
        "bbWidthPct": round(bb_width, 1),
        "bbSqueeze": bb_squeeze,
        "atr14": round(atr14, 2),
        "atrPct": round(atr_pct, 2),
        "rsi14": round(rsi14, 1),
        "pct7d": round(pct_7d, 2),
    }


def score_pillar_trend(
    btc: dict[str, Any],
    eth: dict[str, Any],
    sol: dict[str, Any],
    orderbook: dict[str, Any],
) -> dict[str, Any]:
    """Pillar 1 (0–30 pont): SMA_20/50/200, MACD, Bollinger/ATR + Binance Orderbook ±2% Imbalance."""
    pts = 2.0
    if btc["aboveSma200"]:
        pts += 6.0
    if btc["aboveSma50"]:
        pts += 4.0
    if btc["aboveSma20"]:
        pts += 3.0
    if btc["sma50"] > btc["sma200"]:
        pts += 1.0

    if btc["macdBullish"]:
        pts += 3.5
    if btc["macdHistRising"]:
        pts += 2.5

    for alt in (eth, sol):
        if alt["aboveSma200"]:
            pts += 1.2
        if alt["aboveSma50"]:
            pts += 1.0
        if alt["macdBullish"]:
            pts += 0.8

    if btc["bbSqueeze"] and btc["macdHistRising"]:
        pts += 2.0
    elif btc["atrPct"] > 6.5:
        pts -= 1.5

    # MODUL 2 integráció: Orderbook Bid/Ask falak hatása a Trend/Akkumuláció pontszámra
    ob_adj = 0.0
    ob_note = ""
    sig = orderbook.get("combinedSignal")
    if sig == "strong_bid":
        ob_adj = 2.5 if not btc["aboveSma50"] else 1.5
        ob_note = f" · OB Bid-fal (+{ob_adj:.1f} pt)"
    elif sig == "strong_ask":
        ob_adj = -2.5
        ob_note = f" · OB Ask-fal ({ob_adj:.1f} pt)"
    pts += ob_adj

    score = round(_clamp(pts, 0.0, 30.0), 1)
    macd_txt = "Bika MACD" if btc["macdBullish"] else ("Enyhülő medve MACD" if btc["macdHistRising"] else "Medve MACD")
    sq_txt = " · BB Squeeze!" if btc["bbSqueeze"] else ""
    return {
        "key": "trend",
        "name": "Trend & Struktúra",
        "nameEn": "Trend & Structure",
        "score": score,
        "max": 30,
        "metric": f"BTC ${btc['price']:,.0f} vs SMA200 ${btc['sma200']:,.0f} · {macd_txt}{sq_txt}{ob_note}",
        "detail": f"SMA20: ${btc['sma20']:,.0f} | SMA50: ${btc['sma50']:,.0f} | ATR(14): {btc['atrPct']}% | OB Imb: {orderbook.get('combinedImbalancePct', 0):+.1f}%.",
        "orderbookAdj": ob_adj,
    }


# =============================================================================
# 2) PILLÉR: TŐKEÁTTÉTEL & DERIVÁTUMOK (20 PONT) — Binance Futures
# =============================================================================
def _fetch_oi_24h_change(symbol: str) -> float | None:
    try:
        res = requests.get(
            BINANCE_OI_HIST_URL,
            params={"symbol": symbol, "period": "1d", "limit": 2},
            headers={"User-Agent": "TerminalAlpha/3.5"},
            timeout=8,
        )
        if res.status_code != 200:
            return None
        rows = res.json()
        if isinstance(rows, list) and len(rows) >= 2:
            prev_oi = float(rows[-2].get("sumOpenInterestValue") or 0)
            cur_oi = float(rows[-1].get("sumOpenInterestValue") or 0)
            if prev_oi > 0:
                return round(((cur_oi - prev_oi) / prev_oi) * 100.0, 2)
    except Exception:
        return None
    return None


def score_pillar_derivatives(binance_futures_json: str | None, btc: dict[str, Any]) -> dict[str, Any]:
    btc_fr = 0.0
    eth_fr = 0.0
    btc_oi_usd = None
    if binance_futures_json:
        try:
            items = json.loads(binance_futures_json).get("items") or []
            for it in items:
                if it.get("symbol") == "BTC":
                    btc_fr = float(it.get("fundingRatePct") or 0.0)
                    btc_oi_usd = it.get("openInterestUsd")
                elif it.get("symbol") == "ETH":
                    eth_fr = float(it.get("fundingRatePct") or 0.0)
        except Exception:
            pass

    oi_chg_24h = _fetch_oi_24h_change("BTCUSDT")
    avg_fr = (btc_fr + eth_fr) / 2.0
    overleveraged = avg_fr > 0.03

    if avg_fr > 0.05:
        pts = 3.0
        status = "Extrém túl-tőkeáttételezett piac — magas long likvidálási kaszkád kockázat."
    elif avg_fr > 0.03:
        pts = 6.5
        status = "Túlmelegedett funding (>0.03%/8h) — büntetőpontok, altcoin kitettség csökkentése."
    elif avg_fr < -0.015:
        pts = 15.5 if not btc["aboveSma20"] else 18.5
        status = "Negatív funding — short-túlsúlyos piac, short-squeeze potenciál és tiszta spot szerkezet."
    elif avg_fr <= 0.012:
        pts = 18.0 if btc["aboveSma20"] else 13.5
        status = "Egészséges, alacsony/semleges funding — nincs túlzott long tőkeáttétel."
    else:
        pts = 12.0
        status = "Mérsékelten emelkedett funding, figyelendő tőkeáttételi szint."

    if oi_chg_24h is not None:
        if oi_chg_24h > 10.0 and avg_fr > 0.025:
            pts -= 2.5
        elif oi_chg_24h < -8.0:
            pts += 1.0

    score = round(_clamp(pts, 0.0, 20.0), 1)
    oi_txt = f" · OI 24h {oi_chg_24h:+.1f}%" if oi_chg_24h is not None else ""
    return {
        "key": "derivatives",
        "name": "Tőkeáttétel & Derivátumok",
        "nameEn": "Leverage & Derivatives",
        "score": score,
        "max": 20,
        "metric": f"BTC FR {btc_fr:+.4f}% · ETH FR {eth_fr:+.4f}%{oi_txt}",
        "detail": status,
        "raw": {
            "btcFr": round(btc_fr, 4),
            "ethFr": round(eth_fr, 4),
            "oiChg24h": oi_chg_24h,
            "btcOiUsd": btc_oi_usd,
            "overleveraged": overleveraged,
        },
    }


# =============================================================================
# 3) PILLÉR: ON-CHAIN LIKVIDITÁS (20 PONT) — DeFiLlama Stablecoin Flows
# =============================================================================
def score_pillar_liquidity(defillama_json: str | None) -> dict[str, Any]:
    if not defillama_json:
        return {
            "key": "liquidity",
            "name": "On-Chain Likviditás",
            "nameEn": "On-Chain Liquidity",
            "score": 10.0,
            "max": 20,
            "metric": "DeFiLlama adat szinkronizálás alatt",
            "detail": "Stablecoin 7N/30N kínálat-változás.",
            "raw": {"totalB": None, "delta1dB": None, "delta7dB": None, "delta30dB": None, "pct7d": None},
        }

    try:
        data = json.loads(defillama_json)
        total = float(data.get("totalStableMcap") or 0)
        d7 = float(data.get("totalStable7dDelta") or 0)
        d30 = float(data.get("totalStable30dDelta") or 0)
        d1 = sum(float(s.get("change1dUsd") or 0) for s in (data.get("stablecoins") or []))
        if d30 == 0 and data.get("stablecoins"):
            d30 = sum(float(s.get("change30dUsd") or 0) for s in data["stablecoins"])

        pct7 = (d7 / total * 100.0) if total else 0.0
        pct30 = (d30 / total * 100.0) if total else 0.0

        pts = 10.0 + _clamp(pct7 * 3.0, -6.0, 6.0) + _clamp(pct30 * 1.0, -4.0, 4.0)
        score = round(_clamp(pts, 0.0, 20.0), 1)
        total_b = total / 1e9
        d1_b = d1 / 1e9
        d7_b = d7 / 1e9
        d30_b = d30 / 1e9
        note = (
            f"Friss külső tőke áramlik a piacra (${total_b:.1f}B teljes kínálat)."
            if d7 >= 0
            else f"Tőke távozik a stablecoinokból (${total_b:.1f}B kínálat) — szűkülő vételi erő."
        )
        return {
            "key": "liquidity",
            "name": "On-Chain Likviditás",
            "nameEn": "On-Chain Liquidity",
            "score": score,
            "max": 20,
            "metric": f"7N {d7_b:+.2f}B$ ({pct7:+.2f}%) · 30N {d30_b:+.2f}B$",
            "detail": note,
            "raw": {
                "totalB": round(total_b, 1),
                "delta1dB": round(d1_b, 2),
                "delta7dB": round(d7_b, 2),
                "delta30dB": round(d30_b, 2),
                "pct7d": round(pct7, 2),
            },
        }
    except Exception:
        return {
            "key": "liquidity",
            "name": "On-Chain Likviditás",
            "nameEn": "On-Chain Liquidity",
            "score": 10.0,
            "max": 20,
            "metric": "Semleges",
            "detail": "Stablecoin flow feldolgozás alatt.",
            "raw": {"totalB": None, "delta1dB": None, "delta7dB": None, "delta30dB": None, "pct7d": None},
        }


# =============================================================================
# 4) PILLÉR: MAKRO ELLENSZÉL / HÁTSZÉL (15 PONT) — Yahoo Finance
# =============================================================================
def score_pillar_macro(macro_quotes_json: str | None, macro_corr_json: str | None) -> dict[str, Any]:
    vix = None
    dxy = None
    spx = None
    if macro_quotes_json:
        try:
            for item in json.loads(macro_quotes_json).get("items") or []:
                lbl = item.get("label")
                if lbl == "VIX":
                    vix = float(item["price"])
                elif lbl == "DXY":
                    dxy = float(item["price"])
                elif lbl == "S&P 500":
                    spx = float(item["price"])
        except Exception:
            pass

    dxy_14d_pct = None
    spx_14d_pct = None
    if macro_corr_json:
        try:
            pts_list = json.loads(macro_corr_json).get("points") or []
            if len(pts_list) >= 14:
                p_old = pts_list[-14]
                p_now = pts_list[-1]
                if "dxy" in p_old and "dxy" in p_now:
                    dxy_14d_pct = round(float(p_now["dxy"]) - float(p_old["dxy"]), 2)
                if "spx" in p_old and "spx" in p_now:
                    spx_14d_pct = round(float(p_now["spx"]) - float(p_old["spx"]), 2)
        except Exception:
            pass

    pts = 7.5
    if vix is not None:
        if vix < 16:
            pts += 4.0
        elif vix < 18:
            pts += 2.5
        elif vix <= 22:
            pts += 0.5
        elif vix <= 25:
            pts -= 2.0
        else:
            pts -= 4.5

    if dxy_14d_pct is not None:
        if dxy_14d_pct <= -1.0:
            pts += 3.0
        elif dxy_14d_pct < 0:
            pts += 1.5
        elif dxy_14d_pct >= 1.2:
            pts -= 3.0
        else:
            pts -= 1.0

    if spx_14d_pct is not None:
        pts += 1.0 if spx_14d_pct > 0 else -1.0

    score = round(_clamp(pts, 0.0, 15.0), 1)
    vix_s = f"VIX {vix:.1f}" if vix is not None else "VIX —"
    dxy_s = f"DXY {dxy:.2f}" + (f" ({dxy_14d_pct:+.1f}%/14N)" if dxy_14d_pct is not None else "") if dxy is not None else "DXY —"
    env_label = "Risk-On hátszél" if score >= 10 else ("Vegyes makró" if score >= 6 else "Erős Risk-Off ellenszél")
    return {
        "key": "macro",
        "name": "Makro Környezet",
        "nameEn": "Macro Environment",
        "score": score,
        "max": 15,
        "metric": f"{dxy_s} · {vix_s}",
        "detail": f"{env_label} — VIX > 25 vagy erősödő dollár defenzív pozicionálást indokol.",
        "raw": {"vix": vix, "dxy": dxy, "spx": spx, "dxy14dPct": dxy_14d_pct, "spx14dPct": spx_14d_pct},
    }


# =============================================================================
# 5) PILLÉR: PIACI HANGULAT & KONTRA-INDIKÁTOROK (15 PONT)
# =============================================================================
def score_pillar_sentiment(
    cmc_fg_json: str | None,
    lunarcrush_json: str | None,
    coindesk_json: str | None,
    btc: dict[str, Any],
) -> dict[str, Any]:
    fg = 50
    if cmc_fg_json:
        try:
            fg = int((json.loads(cmc_fg_json).get("data") or {}).get("value", 50))
        except Exception:
            fg = 50

    bull_pct = None
    bear_pct = None
    news_count = 0
    if lunarcrush_json:
        try:
            d = json.loads(lunarcrush_json)
            items = (d.get("news") or []) + (d.get("posts") or [])
            vals = [float(i["sentiment"]) for i in items if isinstance(i.get("sentiment"), (int, float))]
            if vals:
                news_count = len(vals)
                bull_pct = round(sum(1 for v in vals if v >= 3.3) / len(vals) * 100)
                bear_pct = round(sum(1 for v in vals if v <= 2.7) / len(vals) * 100)
        except Exception:
            pass
    if coindesk_json:
        try:
            news_count += len(json.loads(coindesk_json).get("items") or [])
        except Exception:
            pass

    rsi = btc["rsi14"]
    pts = 7.5
    contra_note = "Semleges hangulat."

    if fg > 82 and rsi > 75:
        pts = 2.0
        contra_note = f"Extrém eufória (F&G {fg}, RSI {rsi}) — erős levonás, profitrealizálási zóna!"
    elif fg >= 75:
        pts = 4.5
        contra_note = f"Magas kapzsiság (F&G {fg}) — fokozott korrekciós kockázat."
    elif fg < 20:
        pts = 12.5 if (rsi < 30 or btc["aboveSma200"]) else 10.5
        contra_note = f"Extrém félelem (F&G {fg}, RSI {rsi}) — kontra-bónusz lépcsőzetes DCA beszálláshoz."
    elif fg <= 40:
        pts = 10.5
        contra_note = f"Félelem sáv (F&G {fg}) — kedvező kockázat/hozam arány."
    else:
        pts = 8.5
        contra_note = f"Kiegyensúlyozott hangulat (F&G {fg})."

    if bull_pct is not None and bear_pct is not None:
        pts += _clamp((bull_pct - bear_pct) * 0.04, -2.0, 2.0)

    score = round(_clamp(pts, 0.0, 15.0), 1)
    news_s = f" · Hírek Bull {bull_pct}%/Bear {bear_pct}%" if bull_pct is not None else ""
    return {
        "key": "sentiment",
        "name": "Hangulat & Kontra",
        "nameEn": "Sentiment & Contra",
        "score": score,
        "max": 15,
        "metric": f"F&G {fg}/100{news_s}",
        "detail": contra_note,
        "raw": {"fg": fg, "bullPct": bull_pct, "bearPct": bear_pct, "newsCount": news_count},
    }


# =============================================================================
# MODUL 1: OMNICHANNEL EVENT & SHOCK PAJZS (0–100 Kockázati Index + Katalizátorok)
# =============================================================================
SHOCK_KEYWORDS_BEAR = [
    ("hack", "Hack / Biztonsági incidens", 16),
    ("exploit", "Protokoll Exploit", 16),
    ("insolvency", "Fizetésképtelenség", 18),
    ("bankrupt", "Csőd / Felszámolás", 18),
    ("liquidation", "Likvidálási hullám", 11),
    ("rate hike", "Kamatemelési kockázat", 13),
    ("sec ", "SEC szabályozói hír", 9),
    ("lawsuit", "Per / Szabályozói eljárás", 10),
    ("ban ", "Tiltás / Korlátozás", 12),
    ("fed ", "Fed makró katalizátor", 8),
    ("outflow", "Intézményi tőkekiáramlás", 8),
]
SHOCK_KEYWORDS_BULL = [
    ("etf approval", "ETF jóváhagyási katalizátor", -8),
    ("approved", "Szabályozói jóváhagyás", -6),
    ("inflow", "Erős intézményi beáramlás", -5),
]
CRYPTO_EVENT_KEYWORDS = ("mainnet", "unlock", "etf", "hard fork", "upgrade", "halving", "sec", "listing", "burn")


def compute_omnichannel_shock(
    *,
    ff_calendar_json: str | None,
    macro_raw: dict[str, Any],
    coinmarketcal_json: str | None,
    coindesk_json: str | None,
    lunarcrush_json: str | None,
    social_feed_json: str | None,
    liq_raw: dict[str, Any],
) -> dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    risk = 8.0  # Alap piaci zajszint
    catalysts: list[dict[str, Any]] = []
    source_counts = {
        "ForexFactory": 0,
        "Macro": 0,
        "CoinMarketCal": 0,
        "CoinDesk": 0,
        "LunarCrush": 0,
        "OnChain": 0,
    }

    def _add(
        source: str,
        severity: str,
        title_hu: str,
        title_en: str,
        delta: float,
        url: str | None = None,
    ) -> None:
        nonlocal risk
        risk += delta
        catalysts.append(
            {
                "source": source,
                "severity": severity,  # "high" | "medium" | "positive"
                "title": title_hu,
                "titleEn": title_en,
                "riskDelta": round(delta, 1),
                "url": url,
            }
        )

    # 1) Forex Factory — Következő 24–48 óra High Impact USD eseményei
    if ff_calendar_json:
        try:
            ff_items = json.loads(ff_calendar_json)
            if isinstance(ff_items, list):
                ff_hits = 0
                for ev in ff_items:
                    if str(ev.get("country") or "").upper() != "USD":
                        continue
                    if str(ev.get("impact") or "").lower() != "high":
                        continue
                    dt = _parse_iso_dt(ev.get("date"))
                    if not dt:
                        continue
                    hrs = (dt - now_utc).total_seconds() / 3600.0
                    if -1.0 <= hrs <= 48.0:
                        ev_title = str(ev.get("title") or "USD Macro").strip()
                        key_macro = any(k in ev_title.lower() for k in ("fomc", "cpi", "nfp", "ppi", "non-farm", "fed", "gdp", "powell", "unemployment", "pce"))
                        delta = 18.0 if (hrs <= 24.0 and key_macro) else (13.0 if hrs <= 24.0 else 9.0)
                        hrs_txt_hu = "most / folyamatban" if hrs <= 0 else f"{int(round(hrs))} óra múlva"
                        hrs_txt_en = "live / imminent" if hrs <= 0 else f"in {int(round(hrs))}h"
                        _add(
                            "ForexFactory",
                            "high" if delta >= 13.0 else "medium",
                            f"{ev_title} ({hrs_txt_hu})",
                            f"{ev_title} ({hrs_txt_en})",
                            delta,
                        )
                        source_counts["ForexFactory"] += 1
                        ff_hits += 1
                        if ff_hits >= 3:
                            break
        except Exception:
            pass

    # 2) Makró sokk — VIX > 25 vagy DXY erős kitörés
    vix = macro_raw.get("vix")
    dxy_14 = macro_raw.get("dxy14dPct")
    if vix is not None and vix > 25.0:
        _add(
            "Macro",
            "high",
            f"VIX pánikzónában ({vix:.1f} > 25) — erős részvénypiaci volatilitás",
            f"VIX panic zone ({vix:.1f} > 25) — elevated equity volatility",
            18.0,
        )
        source_counts["Macro"] += 1
    elif vix is not None and vix > 21.0:
        _add(
            "Macro",
            "medium",
            f"Emelkedett VIX ({vix:.1f}) — óvatos intézményi kockázatvállalás",
            f"Elevated VIX ({vix:.1f}) — cautious macro backdrop",
            8.0,
        )
        source_counts["Macro"] += 1

    if dxy_14 is not None and dxy_14 >= 1.4:
        _add(
            "Macro",
            "high",
            f"DXY Dollár kitörés ({dxy_14:+.1f}% / 14N) — kripto likviditási ellenszél",
            f"DXY breakout ({dxy_14:+.1f}% / 14D) — crypto liquidity headwind",
            12.0,
        )
        source_counts["Macro"] += 1

    # 3) CoinMarketCal v2 — Közelgő High Impact kripto katalizátorok (72 órán belül)
    if coinmarketcal_json:
        try:
            raw_cal = json.loads(coinmarketcal_json)
            events = raw_cal.get("body") if isinstance(raw_cal, dict) else (raw_cal if isinstance(raw_cal, list) else [])
            cal_hits = 0
            for ev in (events or []):
                dt = _parse_iso_dt(ev.get("date_event"))
                if not dt:
                    continue
                hrs = (dt - now_utc).total_seconds() / 3600.0
                if -6.0 <= hrs <= 72.0:
                    t_obj = ev.get("title")
                    t_en = t_obj.get("en") if isinstance(t_obj, dict) else str(t_obj or "")
                    coins = ev.get("coins") or []
                    sym = str(coins[0].get("symbol") or "").upper() if coins and isinstance(coins[0], dict) else "CRYPTO"
                    low_t = t_en.lower()
                    if any(k in low_t for k in CRYPTO_EVENT_KEYWORDS) or ev.get("is_hot"):
                        is_unlock = "unlock" in low_t
                        delta = 10.0 if is_unlock else 6.0
                        _add(
                            "CoinMarketCal",
                            "high" if is_unlock else "medium",
                            f"{sym}: {t_en[:78]}",
                            f"{sym}: {t_en[:78]}",
                            delta,
                        )
                        source_counts["CoinMarketCal"] += 1
                        cal_hits += 1
                        if cal_hits >= 2:
                            break
        except Exception:
            pass

    # 4) CoinDesk RSS + LunarCrush Hír- és Pánikdetektor
    seen_titles: set[str] = set()
    if coindesk_json:
        try:
            cd_items = json.loads(coindesk_json).get("items") or []
            cd_hits = 0
            for item in cd_items[:15]:
                raw_t = str(item.get("title") or "")
                hu_t = str(item.get("titleHu") or raw_t)
                low = f" {raw_t.lower()} "
                matched = False
                for kw, label, delta in SHOCK_KEYWORDS_BEAR:
                    if kw in low:
                        key_s = raw_t[:40].lower()
                        if key_s not in seen_titles:
                            seen_titles.add(key_s)
                            _add(
                                "CoinDesk",
                                "high" if delta >= 12 else "medium",
                                f"{label}: {hu_t[:86]}",
                                f"{raw_t[:86]}",
                                delta,
                                url=item.get("url"),
                            )
                            source_counts["CoinDesk"] += 1
                            cd_hits += 1
                        matched = True
                        break
                if not matched:
                    for kw, label, delta in SHOCK_KEYWORDS_BULL:
                        if kw in low and cd_hits < 3:
                            _add(
                                "CoinDesk",
                                "positive",
                                f"{label}: {hu_t[:86]}",
                                f"{raw_t[:86]}",
                                delta,
                                url=item.get("url"),
                            )
                            source_counts["CoinDesk"] += 1
                            cd_hits += 1
                            break
                if cd_hits >= 3:
                    break
        except Exception:
            pass

    if lunarcrush_json:
        try:
            lc = json.loads(lunarcrush_json)
            lc_hits = 0
            for item in (lc.get("news") or [])[:10] + (lc.get("posts") or [])[:8]:
                raw_t = str(item.get("title") or "")
                hu_t = str(item.get("titleHu") or raw_t)
                low = f" {raw_t.lower()} "
                for kw, label, delta in SHOCK_KEYWORDS_BEAR:
                    if kw in low:
                        key_s = raw_t[:40].lower()
                        if key_s not in seen_titles:
                            seen_titles.add(key_s)
                            _add(
                                "LunarCrush",
                                "high" if delta >= 12 else "medium",
                                f"{label}: {hu_t[:84]}",
                                f"{raw_t[:84]}",
                                delta * 0.75,
                                url=item.get("url"),
                            )
                            source_counts["LunarCrush"] += 1
                            lc_hits += 1
                        break
                if lc_hits >= 2:
                    break

            # Galaxy Score / AltRank kiugrások
            for c in (lc.get("coins") or [])[:8]:
                gs = c.get("galaxyScore")
                ar = c.get("altRank")
                sym = str(c.get("symbol") or "").upper()
                if isinstance(gs, (int, float)) and gs >= 72 and sym in ("BTC", "ETH", "SOL", "BNB", "XRP", "DOGE"):
                    _add(
                        "LunarCrush",
                        "positive",
                        f"{sym} kiugró Social Buzz — Galaxy Score {gs:.0f}" + (f", AltRank #{ar}" if ar else ""),
                        f"{sym} Social Surge — Galaxy Score {gs:.0f}" + (f", AltRank #{ar}" if ar else ""),
                        -4.0,
                    )
                    source_counts["LunarCrush"] += 1
                    break
        except Exception:
            pass

    # 5) On-Chain Bálna & Likviditási Riasztások (Whale Alert + Lookonchain + DeFiLlama)
    if social_feed_json:
        try:
            posts = json.loads(social_feed_json).get("posts") or []
            onchain_hits = 0
            exchanges_re = re.compile(r"\b(binance|coinbase|kraken|okx|bybit|bitfinex|kucoin)\b", re.I)
            for p in posts:
                user = str(p.get("username") or "").lower()
                author = str(p.get("authorName") or p.get("username") or "OnChain")
                text = str(p.get("text") or "")
                text_hu = str(p.get("textHu") or text)
                low = text.lower()
                if user in ("whale_alert", "lookonchain"):
                    # Tőzsdei beáramlás (eladási nyomás jelzés)
                    if ("to #" in low or "to " in low or "deposit" in low) and exchanges_re.search(low) and ("from #binance" not in low and "from binance" not in low and "from #coinbase" not in low):
                        if any(coin in low for coin in ("btc", "eth", "sol", "usdt", "usdc")):
                            is_stable = "usdt" in low or "usdc" in low
                            if is_stable:
                                _add(
                                    author,
                                    "positive",
                                    f"Nagy stablecoin tőzsdei beáramlás (vételi lőpor): {text_hu.splitlines()[0][:85]}",
                                    f"Large stablecoin exchange inflow (buying power): {text.splitlines()[0][:85]}",
                                    -5.0,
                                    url=p.get("url"),
                                )
                            else:
                                _add(
                                    author,
                                    "high",
                                    f"Nagy bálna tőzsdei befizetés: {text_hu.splitlines()[0][:85]}",
                                    f"Whale exchange deposit detected: {text.splitlines()[0][:85]}",
                                    11.0,
                                    url=p.get("url"),
                                )
                            source_counts["OnChain"] += 1
                            onchain_hits += 1
                    elif "minted" in low and ("usdt" in low or "usdc" in low or "tether" in low):
                        _add(
                            author,
                            "positive",
                            f"Friss stablecoin mintelés: {text_hu.splitlines()[0][:85]}",
                            f"Fresh stablecoin mint: {text.splitlines()[0][:85]}",
                            -6.0,
                            url=p.get("url"),
                        )
                        source_counts["OnChain"] += 1
                        onchain_hits += 1
                    if onchain_hits >= 3:
                        break
        except Exception:
            pass

    d1_b = liq_raw.get("delta1dB")
    d7_b = liq_raw.get("delta7dB")
    if d7_b is not None and d7_b <= -0.5:
        _add(
            "DeFiLlama",
            "high",
            f"Drasztikus 7N stablecoin tőkekiáramlás ({d7_b:+.2f}B$) — szűkülő likviditás",
            f"Heavy 7D stablecoin outflow ({d7_b:+.2f}B$) — tightening liquidity",
            14.0,
        )
        source_counts["OnChain"] += 1
    elif d1_b is not None and d1_b <= -0.25:
        _add(
            "DeFiLlama",
            "medium",
            f"Negatív 24h stablecoin flow ({d1_b:+.2f}B$)",
            f"Negative 24h stablecoin flow ({d1_b:+.2f}B$)",
            8.0,
        )
        source_counts["OnChain"] += 1
    elif d7_b is not None and d7_b >= 1.0:
        _add(
            "DeFiLlama",
            "positive",
            f"Erős 7N stablecoin tőkebeáramlás ({d7_b:+.2f}B$)",
            f"Strong 7D stablecoin inflow ({d7_b:+.2f}B$)",
            -5.0,
        )
        source_counts["OnChain"] += 1

    risk_index = int(round(_clamp(risk, 0.0, 100.0)))
    if risk_index >= 60:
        level = "high"
        label_hu = "Magas Sokk-kockázat"
        label_en = "High Shock Risk"
        conf_penalty = min(18, int(round((risk_index - 45) * 0.45)))
        alt_trim_pct = 10 if risk_index >= 75 else 5
    elif risk_index >= 35:
        level = "elevated"
        label_hu = "Emelkedett Katalizátor-kockázat"
        label_en = "Elevated Event Risk"
        conf_penalty = min(10, int(round((risk_index - 25) * 0.3)))
        alt_trim_pct = 5
    else:
        level = "low"
        label_hu = "Nyugodt Hír- & Eseménykörnyezet"
        label_en = "Calm Event Environment"
        conf_penalty = 0
        alt_trim_pct = 0

    # Rendezés: high -> medium -> positive
    sev_order = {"high": 0, "medium": 1, "positive": 2}
    catalysts.sort(key=lambda c: (sev_order.get(c["severity"], 9), -abs(c["riskDelta"])))

    return {
        "riskIndex": risk_index,
        "level": level,
        "labelHu": label_hu,
        "labelEn": label_en,
        "confidencePenalty": conf_penalty,
        "altTrimPct": alt_trim_pct,
        "sourceCounts": source_counts,
        "catalysts": catalysts[:12],
    }


# =============================================================================
# MODUL 3: ATR-ALAPÚ VÉGREHAJTÁSI TERV (3-Lépcsős DCA, Stop-Loss, TP1/TP2, R:R)
# =============================================================================
def build_execution_plan(
    tech_list: list[dict[str, Any]],
    tiers: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    # Eszközönkénti cél dollár- és %-os súly kinyerése a tiers-ből
    asset_alloc: dict[str, dict[str, Any]] = {}
    for tier in tiers:
        for a in tier.get("assets") or []:
            asset_alloc[a["symbol"]] = {
                "amountUsd": a["amountUsd"],
                "percentOfPortfolio": a["percentOfPortfolio"],
                "horizon": tier["horizon"],
                "tierId": tier["id"],
            }

    plans: list[dict[str, Any]] = []
    for t in tech_list:
        sym = t["symbol"]
        price = float(t["price"])
        atr = float(t["atr14"])
        bb_low = float(t["bbLower"])
        bb_up = float(t["bbUpper"])
        sma50 = float(t["sma50"])
        sma200 = float(t["sma200"])

        dca1 = _round_price(price)
        dca2 = _round_price(max(price * 0.6, price - 1.0 * atr))
        dca3 = _round_price(max(price * 0.5, price - 2.0 * atr))
        avg_entry = 0.40 * dca1 + 0.30 * dca2 + 0.30 * dca3

        # Technikai invalidáció: dinamikus támasz / BB alsó szalag - 1.5 * ATR_14
        dynamic_support = min(bb_low, dca3)
        stop_loss = _round_price(max(price * 0.4, dynamic_support - 1.5 * atr))
        if stop_loss >= dca3:
            stop_loss = _round_price(dca3 - 1.5 * atr)

        risk_per_unit = max(avg_entry - stop_loss, price * 0.01)
        risk_pct = round((risk_per_unit / avg_entry) * 100.0, 2)

        # Célárak: SMA_50, SMA_200 vagy BB felső szalag alapján
        upside_anchors = sorted(
            [lvl for lvl in (bb_up, sma50, sma200) if lvl > price * 1.025]
        )
        min_tp1 = price + 2.0 * atr
        tp1_raw = upside_anchors[0] if upside_anchors and upside_anchors[0] >= min_tp1 else max(min_tp1, bb_up)
        tp1 = _round_price(tp1_raw)

        min_tp2 = max(tp1 + 1.8 * atr, price + 4.0 * atr)
        tp2_candidates = [lvl for lvl in upside_anchors if lvl >= min_tp2]
        tp2 = _round_price(tp2_candidates[-1] if tp2_candidates else max(min_tp2, sma200 if sma200 > min_tp2 else min_tp2))

        rr1 = round((tp1 - avg_entry) / risk_per_unit, 2)
        rr2 = round((tp2 - avg_entry) / risk_per_unit, 2)
        alloc = asset_alloc.get(sym, {"amountUsd": 0, "percentOfPortfolio": 0.0, "horizon": "—", "tierId": "core"})

        plans.append(
            {
                "symbol": sym,
                "price": _round_price(price),
                "atr14": _round_price(atr),
                "atrPct": t["atrPct"],
                "percentOfPortfolio": alloc["percentOfPortfolio"],
                "horizon": alloc["horizon"],
                "avgEntry": _round_price(avg_entry),
                "dcaSteps": [
                    {"step": 1, "weightPct": 40, "labelHu": "Azonnali / Piaci", "labelEn": "Spot / Immediate", "price": dca1, "formula": "Spot"},
                    {"step": 2, "weightPct": 30, "labelHu": "1. Limit zóna", "labelEn": "Limit Zone 1", "price": dca2, "formula": "Ár − 1.0×ATR"},
                    {"step": 3, "weightPct": 30, "labelHu": "2. Limit zóna", "labelEn": "Limit Zone 2", "price": dca3, "formula": "Ár − 2.0×ATR"},
                ],
                "stopLoss": stop_loss,
                "riskPct": risk_pct,
                "tp1": tp1,
                "tp1Pct": round(((tp1 - avg_entry) / avg_entry) * 100.0, 1),
                "tp2": tp2,
                "tp2Pct": round(((tp2 - avg_entry) / avg_entry) * 100.0, 1),
                "rr1": rr1,
                "rr2": rr2,
                "rrLabel": f"1 : {rr2:.1f}",
            }
        )
    return plans


# =============================================================================
# KONFIDENCIA, ALLOKÁCIÓ, IDŐTÁVOK & KÉTNYELVŰ (SZAKMAI + KONYHANYELV) ELEMZÉS
# =============================================================================
def compute_confidence(pillars: list[dict[str, Any]], shock_penalty: int = 0) -> int:
    ratios = [p["score"] / p["max"] for p in pillars if p["max"] > 0]
    if not ratios:
        return 50
    mean = sum(ratios) / len(ratios)
    variance = sum((r - mean) ** 2 for r in ratios) / len(ratios)
    std_dev = math.sqrt(variance)
    base_conf = _clamp(96.0 - std_dev * 145.0, 35.0, 96.0)
    return int(round(_clamp(base_conf - shock_penalty, 25.0, 96.0)))


def build_allocation(
    total_score: float,
    btc: dict[str, Any],
    deriv_raw: dict[str, Any],
    sent_raw: dict[str, Any],
    shock: dict[str, Any],
    orderbook: dict[str, Any],
    capital_usd: float = 10000.0,
) -> dict[str, Any]:
    fg = sent_raw.get("fg", 50)
    overleveraged = bool(deriv_raw.get("overleveraged"))

    if fg > 82 and btc["rsi14"] > 75:
        regime = "Túlmelegedett Eufória"
        regime_en = "Overheated Euphoria"
        core_pct, high_pct, defense_pct = 40, 10, 50
    elif total_score >= 72:
        regime = "Erős Bika Trend"
        regime_en = "Strong Bull Trend"
        core_pct, high_pct, defense_pct = 55, 30, 15
    elif total_score >= 54:
        regime = "Kiegyensúlyozott Risk-On"
        regime_en = "Balanced Risk-On"
        core_pct, high_pct, defense_pct = 50, 20, 30
    elif total_score >= 38:
        regime = "Akkumulációs Zóna"
        regime_en = "Accumulation Zone"
        core_pct, high_pct, defense_pct = 45, 15, 40
    else:
        regime = "Medve / Risk-Off"
        regime_en = "Bear / Risk-Off"
        core_pct, high_pct, defense_pct = 35, 10, 55

    # Derivátum túl-tőkeáttétel védelem
    if overleveraged and high_pct > 10:
        shift = min(10, high_pct - 5)
        high_pct -= shift
        defense_pct += shift

    # MODUL 1: Omnichannel Event & Shock Pajzs altcoin visszafogás
    shock_trim = int(shock.get("altTrimPct") or 0)
    if shock_trim > 0 and high_pct > 5:
        shift = min(shock_trim, high_pct - 5)
        high_pct -= shift
        defense_pct += shift

    # MODUL 2: Erős eladási falak esetén rövid távú óvatosság
    if orderbook.get("combinedSignal") == "strong_ask" and high_pct > 5:
        shift = min(5, high_pct - 5)
        high_pct -= shift
        defense_pct += shift

    high_vol = btc["atrPct"] >= 4.5
    if btc["aboveSma200"] and not high_vol:
        core_horizon, core_horizon_en = "6–12 hónap", "6–12 months"
        high_horizon, high_horizon_en = "2–6 hét", "2–6 weeks"
    elif btc["aboveSma200"] and high_vol:
        core_horizon, core_horizon_en = "3–6 hónap", "3–6 months"
        high_horizon, high_horizon_en = "1–3 hét", "1–3 weeks"
    elif high_vol:
        core_horizon, core_horizon_en = "1–3 hónap (lépcsőzetes DCA)", "1–3 months (staged DCA)"
        high_horizon, high_horizon_en = "2–7 nap (szűk stop)", "2–7 days (tight stop)"
    else:
        core_horizon, core_horizon_en = "3–6 hónap (akkumuláció)", "3–6 months (accumulation)"
        high_horizon, high_horizon_en = "1–2 hét", "1–2 weeks"

    core_usd = round(capital_usd * core_pct / 100)
    high_usd = round(capital_usd * high_pct / 100)
    defense_usd = round(capital_usd - core_usd - high_usd)

    btc_usd = round(core_usd * 0.70)
    eth_usd = core_usd - btc_usd
    sol_usd = round(high_usd * 0.65)
    pepe_usd = high_usd - sol_usd

    tiers = [
        {
            "id": "core",
            "name": "Alapréteg",
            "nameEn": "Core Layer",
            "subtitle": "BTC / ETH intézményi gerinc",
            "subtitleEn": "BTC / ETH institutional backbone",
            "percent": core_pct,
            "amountUsd": core_usd,
            "horizon": core_horizon,
            "horizonEn": core_horizon_en,
            "color": "#22d3ee",
            "assets": [
                {"symbol": "BTC", "name": "Bitcoin", "weightInTier": 0.70, "amountUsd": btc_usd, "percentOfPortfolio": round(btc_usd / capital_usd * 100, 1)},
                {"symbol": "ETH", "name": "Ethereum", "weightInTier": 0.30, "amountUsd": eth_usd, "percentOfPortfolio": round(eth_usd / capital_usd * 100, 1)},
            ],
        },
        {
            "id": "high_risk",
            "name": "Magas Kockázat / Altcoinok",
            "nameEn": "High-Beta / Altcoins",
            "subtitle": "SOL / narratíva magas béta kosár",
            "subtitleEn": "SOL / high-beta narrative sleeve",
            "percent": high_pct,
            "amountUsd": high_usd,
            "horizon": high_horizon,
            "horizonEn": high_horizon_en,
            "color": "#a78bfa",
            "assets": [
                {"symbol": "SOL", "name": "Solana", "weightInTier": 0.65, "amountUsd": sol_usd, "percentOfPortfolio": round(sol_usd / capital_usd * 100, 1)},
                {"symbol": "PEPE", "name": "Pepe", "weightInTier": 0.35, "amountUsd": pepe_usd, "percentOfPortfolio": round(pepe_usd / capital_usd * 100, 1)},
            ],
        },
        {
            "id": "defense",
            "name": "Védelem / Likviditás",
            "nameEn": "Defense / Liquidity",
            "subtitle": "USDT száraz lőpor & drawdown-védelem",
            "subtitleEn": "USDT dry powder & drawdown shield",
            "percent": defense_pct,
            "amountUsd": defense_usd,
            "horizon": "Napi likviditás",
            "horizonEn": "Daily liquidity",
            "color": "#34d399",
            "assets": [
                {"symbol": "USDT", "name": "Tether", "weightInTier": 1.0, "amountUsd": defense_usd, "percentOfPortfolio": round(defense_usd / capital_usd * 100, 1)},
            ],
        },
    ]
    return {"regime": regime, "regimeEn": regime_en, "tiers": tiers}


def build_reasoning_and_breakdown(
    *,
    btc: dict[str, Any],
    eth: dict[str, Any],
    sol: dict[str, Any],
    pillars: list[dict[str, Any]],
    deriv_raw: dict[str, Any],
    liq_raw: dict[str, Any],
    macro_raw: dict[str, Any],
    sent_raw: dict[str, Any],
    shock: dict[str, Any],
    orderbook: dict[str, Any],
    tiers: list[dict[str, Any]],
    total_score: float,
    confidence: int,
    regime: str,
    regime_en: str,
) -> tuple[str, str, list[dict[str, Any]]]:
    core_t = next(t for t in tiers if t["id"] == "core")
    high_t = next(t for t in tiers if t["id"] == "high_risk")
    def_t = next(t for t in tiers if t["id"] == "defense")

    sma200_rel = "felett" if btc["aboveSma200"] else "alatt"
    sma200_rel_en = "above" if btc["aboveSma200"] else "below"
    macd_rel = "bika keresztezést" if btc["macdBullish"] else "medve momentumot"
    macd_rel_en = "bullish crossover" if btc["macdBullish"] else "bearish momentum"
    d7_b = liq_raw.get("delta7dB")
    d30_b = liq_raw.get("delta30dB")
    vix = macro_raw.get("vix")
    dxy = macro_raw.get("dxy")
    dxy_14 = macro_raw.get("dxy14dPct")
    fg = sent_raw.get("fg", 50)
    btc_fr = deriv_raw.get("btcFr", 0.0)
    oi_chg = deriv_raw.get("oiChg24h")
    ob_imb = orderbook.get("combinedImbalancePct", 0.0)
    shock_idx = shock.get("riskIndex", 0)

    stable_part = (
        f"a 7 napos stablecoin áramlás {d7_b:+.2f} milliárd USD (30N: {d30_b:+.2f}B$)"
        if d7_b is not None and d30_b is not None
        else "a stablecoin kínálat semleges"
    )
    macro_part = (
        f"a DXY {dxy:.2f} ({dxy_14:+.1f}%/14N), a VIX pedig {vix:.1f} szinten áll"
        if dxy is not None and vix is not None and dxy_14 is not None
        else "a makró mutatók vegyes képet adnak"
    )

    signal_breakdown = (
        f"A {total_score}/100-as Alpha Score ({regime}, {confidence}% konfidencia, Event Shock: {shock_idx}/100) alapja: "
        f"a BTC (${btc['price']:,.0f}) az SMA_200 (${btc['sma200']:,.0f}, {btc['distSma200Pct']:+.1f}%) {sma200_rel} áll, "
        f"a MACD {macd_rel} mutat, a ±2%-os Orderbook Imbalance {ob_imb:+.1f}%, a BTC Funding Rate {btc_fr:+.4f}%/8h, "
        f"{stable_part}, miközben {macro_part}, a Fear & Greed pedig {fg}/100."
    )
    signal_breakdown_en = (
        f"Alpha Score {total_score}/100 ({regime_en}, {confidence}% confidence, Event Shock: {shock_idx}/100): "
        f"BTC (${btc['price']:,.0f}) trades {sma200_rel_en} SMA_200 (${btc['sma200']:,.0f}, {btc['distSma200Pct']:+.1f}%) "
        f"with {macd_rel_en}, ±2% Orderbook Imbalance at {ob_imb:+.1f}%, BTC Funding at {btc_fr:+.4f}%/8h, "
        f"Fear & Greed at {fg}/100."
    )

    # Konyhanyelves (közérthető) dinamikus részek
    btc_trend_simple = (
        "a hosszú távú átlaga felett jár, tehát alapvetően emelkedő, egészséges pályán van"
        if btc["aboveSma200"]
        else "a hosszú távú átlaga alatt jár, tehát a nagy trend egyelőre óvatosságra int"
    )
    ob_simple = (
        " A tőzsdei ajánlati könyvben erős vételi falak védik alulról az árat, ami jó támaszt ad."
        if orderbook.get("combinedSignal") == "strong_bid"
        else (
            " Az árfolyam felett viszont sűrű eladási falak tornyosulnak, amelyek fékezhetik a gyors emelkedést."
            if orderbook.get("combinedSignal") == "strong_ask"
            else " A tőzsdei vételi és eladási falak jelenleg nagyjából egyensúlyban vannak."
        )
    )
    btc_squeeze_simple = (
        " Ráadásul az árfolyam beszűkült egy szűk sávba (összenyomott rugó), hamarosan nagyobb elmozdulás jöhet."
        if btc["bbSqueeze"]
        else ""
    )
    sol_rsi_simple = (
        "már túl van véve, könnyen jöhet egy rövid visszahúzás"
        if sol["rsi14"] >= 70
        else ("nagyon le van adva, olcsó zónában jár" if sol["rsi14"] <= 30 else "semleges sávban mozog")
    )
    shock_simple = (
        f" A hír- és eseményfigyelő pajzs magas feszültséget jelez ({shock_idx}/100), ezért a rendszer biztonsági okból visszavett az altcoinokból."
        if shock_idx >= 60
        else (
            f" Közelgő makró vagy kripto események miatt a figyelőpajzs enyhe óvatosságot kér ({shock_idx}/100)."
            if shock_idx >= 35
            else f" A hír- és eseménypajzs nyugodt környezetet jelez ({shock_idx}/100), nincs közvetlen piaci sokk."
        )
    )
    stable_simple = (
        f"Az elmúlt héten {d7_b:+.2f} milliárd dollárnyi friss digitális dollár érkezett a piacra — van friss pénz a vásárláshoz."
        if (d7_b is not None and d7_b >= 0)
        else (
            f"Az elmúlt héten {abs(d7_b):.2f} milliárd dollárnyi digitális dollár távozott a piacról, így kevesebb friss pénz vár beszállásra."
            if d7_b is not None
            else "A digitális dollárok be- és kiáramlása jelenleg egyensúlyban van."
        )
    )

    cards = [
        {
            "id": "core",
            "badge": f"ALAPRÉTEG · {core_t['percent']}% · {core_t['horizon'].upper()}",
            "badgeEn": f"CORE · {core_t['percent']}% · {core_t['horizonEn'].upper()}",
            "title": f"BTC & ETH Alapréteg — SMA200: ${btc['sma200']:,.0f} | OB Imb: {ob_imb:+.1f}% | ATR: {btc['atrPct']}%",
            "titleEn": f"BTC & ETH Core — SMA200: ${btc['sma200']:,.0f} | OB Imb: {ob_imb:+.1f}% | ATR: {btc['atrPct']}%",
            "simpleTitle": f"Miért kerül {core_t['percent']}% Bitcoinba és Ethereumba?",
            "simpleTitleEn": f"Why allocate {core_t['percent']}% to Bitcoin & Ethereum?",
            "accent": "cyan",
            "highlights": [
                f"BTC ${btc['price']:,.0f} (SMA200 {btc['distSma200Pct']:+.1f}%)",
                f"ETH ${eth['price']:,.0f} (RSI {eth['rsi14']})",
                f"OB ±2% Imb: {ob_imb:+.1f}%",
                f"BB Szélesség: {btc['bbWidthPct']}%{' (Squeeze)' if btc['bbSqueeze'] else ''}",
            ],
            "body": (
                f"A BTC jelenleg ${btc['price']:,.0f}-on áll az SMA_20 (${btc['sma20']:,.0f}), SMA_50 (${btc['sma50']:,.0f}) és SMA_200 (${btc['sma200']:,.0f}) "
                f"szintekhez képest, {btc['atrPct']}%-os napi ATR volatilitással. A Binance ±2%-os spot orderbook egyensúly {ob_imb:+.1f}% ({orderbook['summaryHu']}). "
                f"Ezért a modell {core_t['percent']}%-os alapréteget (70% BTC / 30% ETH) jelöl ki {core_t['horizon']} tartási időtávval, 3-lépcsős ATR DCA belépőkkel."
            ),
            "bodyEn": (
                f"BTC trades at ${btc['price']:,.0f} vs SMA_20 (${btc['sma20']:,.0f}), SMA_50 (${btc['sma50']:,.0f}), and SMA_200 (${btc['sma200']:,.0f}) "
                f"with {btc['atrPct']}% daily ATR. Binance ±2% spot orderbook imbalance stands at {ob_imb:+.1f}% ({orderbook['summaryEn']}). "
                f"The engine assigns {core_t['percent']}% core weight (70% BTC / 30% ETH) over a {core_t['horizonEn']} horizon using 3-step ATR DCA."
            ),
            "simpleBody": (
                f"A Bitcoin (${btc['price']:,.0f}) és az Ethereum (${eth['price']:,.0f}) a kriptopiac két legstabilabb alapköve. "
                f"A Bitcoin most {btc_trend_simple}.{ob_simple}{btc_squeeze_simple} "
                f"Emiatt a pénzed {core_t['percent']}%-a kerül ide ({core_t['horizon']} távra), 3 részletben elosztva a jobb átlagárért."
            ),
            "simpleBodyEn": (
                f"Bitcoin (${btc['price']:,.0f}) and Ethereum (${eth['price']:,.0f}) anchor the portfolio. "
                f"{orderbook['summaryEn']} That is why {core_t['percent']}% goes into this core sleeve for {core_t['horizonEn']}, staged across 3 DCA zones."
            ),
        },
        {
            "id": "altcoins",
            "badge": f"ALTCOINOK · {high_t['percent']}% · {high_t['horizon'].upper()}",
            "badgeEn": f"ALTCOINS · {high_t['percent']}% · {high_t['horizonEn'].upper()}",
            "title": f"SOL & Magas Béta Kosár — SOL RSI: {sol['rsi14']} | Funding: {btc_fr:+.4f}% | Shock: {shock_idx}",
            "titleEn": f"SOL & High-Beta Sleeve — SOL RSI: {sol['rsi14']} | Funding: {btc_fr:+.4f}% | Shock: {shock_idx}",
            "simpleTitle": f"Miért {high_t['percent']}% jut a kockázatosabb coinokra (SOL, PEPE)?",
            "simpleTitleEn": f"Why {high_t['percent']}% in higher-risk altcoins (SOL, PEPE)?",
            "accent": "violet",
            "highlights": [
                f"SOL ${sol['price']:,.2f} (SMA50 ${sol['sma50']:,.2f})",
                f"SOL RSI(14): {sol['rsi14']}",
                f"BTC FR: {btc_fr:+.4f}%/8h",
                f"Shock Index: {shock_idx}/100",
            ],
            "body": (
                f"A Solana (${sol['price']:,.2f}) az SMA_20 (${sol['sma20']:,.2f}, {sol['distSma20Pct']:+.1f}%) és SMA_200 (${sol['sma200']:,.2f}) szintekhez viszonyítva "
                f"RSI(14) = {sol['rsi14']} értéken áll. A BTC Funding Rate {btc_fr:+.4f}%/8h, az Omnichannel Event Shock Index {shock_idx}/100 "
                f"({shock['labelHu']}). A magas kockázatú kosár súlya {high_t['percent']}% ({high_t['horizon']} taktikai időtáv)."
            ),
            "bodyEn": (
                f"Solana (${sol['price']:,.2f}) trades at RSI(14) = {sol['rsi14']} relative to SMA_20 (${sol['sma20']:,.2f}) and SMA_200 (${sol['sma200']:,.2f}). "
                f"With BTC Funding at {btc_fr:+.4f}%/8h and Event Shock Index at {shock_idx}/100 ({shock['labelEn']}), "
                f"the high-beta sleeve is sized at {high_t['percent']}% ({high_t['horizonEn']})."
            ),
            "simpleBody": (
                f"A Solana (${sol['price']:,.2f}) és a PEPE nagyobbat tud menni felfelé, de eséskor nagyobbat is ütnek. "
                f"A Solana lendülete alapján most {sol_rsi_simple}.{shock_simple} "
                f"Ezért ide a tőkéd {high_t['percent']}%-a jut, rövidebb, {high_t['horizon']} időtávra."
            ),
            "simpleBodyEn": (
                f"Solana (${sol['price']:,.2f}) and PEPE offer higher upside with sharper swings. "
                f"Event Shock Shield reads {shock_idx}/100 ({shock['labelEn']}), setting this sleeve to {high_t['percent']}% for {high_t['horizonEn']}."
            ),
        },
        {
            "id": "defense",
            "badge": f"VÉDELEM · {def_t['percent']}% · NAPI LIKVIDITÁS",
            "badgeEn": f"DEFENSE · {def_t['percent']}% · DAILY LIQUIDITY",
            "title": f"USDT Tartalék — 7N Stable Flow: {d7_b:+.2f}B$ | VIX: {vix:.1f}" if (d7_b is not None and vix is not None) else f"USDT Tartalék — {def_t['percent']}%",
            "titleEn": f"USDT Reserve — 7D Stable Flow: {d7_b:+.2f}B$ | VIX: {vix:.1f}" if (d7_b is not None and vix is not None) else f"USDT Reserve — {def_t['percent']}%",
            "simpleTitle": f"Miért tartsunk {def_t['percent']}%-ot készpénzben (USDT)?",
            "simpleTitleEn": f"Why keep {def_t['percent']}% in cash (USDT)?",
            "accent": "emerald",
            "highlights": [
                f"USDT Súly: {def_t['percent']}%",
                f"7N Stable: {d7_b:+.2f}B$" if d7_b is not None else "7N Stable: N/A",
                f"30N Stable: {d30_b:+.2f}B$" if d30_b is not None else "30N Stable: N/A",
                f"F&G: {fg}/100",
            ],
            "body": (
                f"Az on-chain likviditási pillér {pillars[2]['score']}/20 pontot kapott ({stable_part}), "
                f"miközben a makró környezet {pillars[3]['score']}/15 pontos ({macro_part}). "
                f"A {def_t['percent']}%-os USDT puffer védi a tőkét az event- és volatilitási sokkoktól, és azonnali lőport ad a 2. és 3. ATR limit zónák teljesüléséhez."
            ),
            "bodyEn": (
                f"On-Chain Liquidity scores {pillars[2]['score']}/20 while Macro scores {pillars[3]['score']}/15. "
                f"The {def_t['percent']}% USDT buffer absorbs event volatility and provides immediate dry powder to fill ATR DCA Limit Zones 2 & 3."
            ),
            "simpleBody": (
                f"Az USDT digitális dollár — nem ugrál az értéke, ez a biztonsági tartalékod. {stable_simple} "
                f"A {def_t['percent']}%-os tartalék megvéd egy hirtelen eséstől, és rögtön van miből lejjebb, a limit zónákban olcsón bevásárolnod."
            ),
            "simpleBodyEn": (
                f"USDT is your digital dollar reserve. Holding {def_t['percent']}% protects capital during sudden dips and gives you ready cash to buy lower limit zones."
            ),
        },
        {
            "id": "macro_derivatives",
            "badge": f"KONFIDENCIA · {confidence}% · SHOCK {shock_idx}/100",
            "badgeEn": f"CONFIDENCE · {confidence}% · SHOCK {shock_idx}/100",
            "title": f"Omnichannel Összkép — {regime}",
            "titleEn": f"Omnichannel Overview — {regime_en}",
            "simpleTitle": f"Mennyire tiszta most a kép? ({confidence}% egyetértés)",
            "simpleTitleEn": f"How clear is the market picture? ({confidence}% agreement)",
            "accent": "rose",
            "highlights": [
                f"Konfidencia: {confidence}%",
                f"Shock Pajzs: {shock_idx}/100",
                f"DXY: {dxy:.2f}" if dxy is not None else "DXY: N/A",
                f"VIX: {vix:.1f}" if vix is not None else "VIX: N/A",
            ],
            "body": (
                f"Az 5 független kvantitatív pillér egyetértési foka (az Event Shock Pajzs {shock['confidencePenalty']}%-os levonása után) {confidence}%. "
                f"A Fear & Greed index {fg}/100, a BTC RSI(14) {btc['rsi14']}, miközben {len(shock['catalysts'])} aktív piaci katalizátort detektált a rendszer a hír-, makró- és on-chain csatornákból."
            ),
            "bodyEn": (
                f"Agreement across all 5 pillars (after a -{shock['confidencePenalty']}% Event Shock Shield adjustment) stands at {confidence}%. "
                f"Fear & Greed is {fg}/100, BTC RSI(14) is {btc['rsi14']}, with {len(shock['catalysts'])} active catalysts detected across macro, news, and on-chain feeds."
            ),
            "simpleBody": (
                f"A rendszer egyszerre figyeli a grafikonokat, a tőzsdei könyvet, a bálnák mozgását, a nagyvilág gazdasági naptárát és a friss híreket. "
                f"Ezek most {confidence}%-ban mutatnak egy irányba.{shock_simple}"
            ),
            "simpleBodyEn": (
                f"The engine combines charts, orderbooks, whale alerts, macro events, and breaking news — currently aligned at {confidence}% confidence."
            ),
        },
    ]
    return signal_breakdown, signal_breakdown_en, cards


def compute_portfolio_scoring(
    *,
    binance_futures_json: str | None = None,
    defillama_json: str | None = None,
    macro_quotes_json: str | None = None,
    macro_corr_json: str | None = None,
    cmc_fg_json: str | None = None,
    lunarcrush_json: str | None = None,
    coindesk_json: str | None = None,
    ff_calendar_json: str | None = None,
    coinmarketcal_json: str | None = None,
    social_feed_json: str | None = None,
    orderbook_json: str | None = None,
    capital_usd: float = 10000.0,
) -> dict[str, Any]:
    btc_ta = fetch_binance_technicals("BTCUSDT", limit=250)
    eth_ta = fetch_binance_technicals("ETHUSDT", limit=250)
    sol_ta = fetch_binance_technicals("SOLUSDT", limit=250)

    orderbook = fetch_orderbook_snapshot(orderbook_json)

    p_trend = score_pillar_trend(btc_ta, eth_ta, sol_ta, orderbook)
    p_deriv = score_pillar_derivatives(binance_futures_json, btc_ta)
    p_liq = score_pillar_liquidity(defillama_json)
    p_macro = score_pillar_macro(macro_quotes_json, macro_corr_json)
    p_sent = score_pillar_sentiment(cmc_fg_json, lunarcrush_json, coindesk_json, btc_ta)

    shock = compute_omnichannel_shock(
        ff_calendar_json=ff_calendar_json,
        macro_raw=p_macro.get("raw") or {},
        coinmarketcal_json=coinmarketcal_json,
        coindesk_json=coindesk_json,
        lunarcrush_json=lunarcrush_json,
        social_feed_json=social_feed_json,
        liq_raw=p_liq.get("raw") or {},
    )

    pillars = [p_trend, p_deriv, p_liq, p_macro, p_sent]
    total_score = round(_clamp(sum(p["score"] for p in pillars), 0.0, 100.0), 1)
    confidence = compute_confidence(pillars, shock_penalty=shock["confidencePenalty"])

    alloc = build_allocation(
        total_score=total_score,
        btc=btc_ta,
        deriv_raw=p_deriv.get("raw") or {},
        sent_raw=p_sent.get("raw") or {},
        shock=shock,
        orderbook=orderbook,
        capital_usd=capital_usd,
    )

    execution_plan = build_execution_plan([btc_ta, eth_ta, sol_ta], alloc["tiers"])

    signal_breakdown, signal_breakdown_en, reasoning_cards = build_reasoning_and_breakdown(
        btc=btc_ta,
        eth=eth_ta,
        sol=sol_ta,
        pillars=pillars,
        deriv_raw=p_deriv.get("raw") or {},
        liq_raw=p_liq.get("raw") or {},
        macro_raw=p_macro.get("raw") or {},
        sent_raw=p_sent.get("raw") or {},
        shock=shock,
        orderbook=orderbook,
        tiers=alloc["tiers"],
        total_score=total_score,
        confidence=confidence,
        regime=alloc["regime"],
        regime_en=alloc["regimeEn"],
    )

    return {
        "ok": True,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "totalScore": total_score,
        "maxScore": 100,
        "confidence": confidence,
        "regime": alloc["regime"],
        "regimeEn": alloc["regimeEn"],
        "capitalUsd": capital_usd,
        "signal_breakdown": signal_breakdown,
        "signal_breakdown_en": signal_breakdown_en,
        "technicals": {"btc": btc_ta, "eth": eth_ta, "sol": sol_ta},
        "orderbook": orderbook,
        "eventShock": shock,
        "executionPlan": execution_plan,
        "pillars": [
            {
                "key": p["key"],
                "name": p["name"],
                "nameEn": p.get("nameEn", p["name"]),
                "score": p["score"],
                "max": p["max"],
                "pct": round((p["score"] / p["max"]) * 100) if p["max"] else 0,
                "metric": p["metric"],
                "detail": p["detail"],
            }
            for p in pillars
        ],
        "tiers": alloc["tiers"],
        "reasoning_cards": reasoning_cards,
    }


# =============================================================================
# MODUL 6: TOP 50 ALTCOIN KVANTITATÍV SCREENER & PROFIT-ROTÁTOR (SPOT ONLY)
# =============================================================================
STABLE_OR_WRAPPED_SYMBOLS = {
    "BTC", "USDT", "USDC", "DAI", "FDUSD", "USDE", "USDS", "TUSD", "PYUSD", "USDD",
    "FRAX", "BUSD", "EURC", "RLUSD", "USD1", "USD0", "USDB", "SUSDS", "SUSDE", "USDT0",
    "USDG", "USDF", "BFUSD", "XAUT", "PAXG", "BUIDL", "USYC", "GHO", "CRVUSD", "LUSD",
    "WETH", "WBTC", "STETH", "WSTETH", "WEETH", "CBETH", "WBETH", "BTCB", "CBBTC",
    "SOLVBTC", "LBTC", "EZETH", "RSETH", "RETH", "MSOL", "JITOSOL", "BNSOL", "WBNB",
    "WSTUSR", "USR", "FIGR_HELOC", "BSC-USD", "CGETH.HASHKEY", "KHYPE", "METH", "U",
    "USDP", "EURS", "EURT", "FDUSD", "AUSD", "USDL", "FRXUSD", "USDY",
}

SECTOR_MAP = {
    "ETH": "Layer-1", "SOL": "Layer-1", "BNB": "Layer-1 / Exchange", "XRP": "Payments",
    "ADA": "Layer-1", "TRX": "Layer-1", "AVAX": "Layer-1", "TON": "Layer-1",
    "SUI": "Layer-1", "DOT": "Layer-1", "NEAR": "AI / Layer-1", "APT": "Layer-1",
    "ATOM": "Layer-1", "ICP": "AI / Infra", "SEI": "Layer-1", "ALGO": "Layer-1",
    "KAS": "Layer-1", "FTM": "Layer-1", "S": "Layer-1", "HBAR": "Layer-1 / Enterprise",
    "HYPE": "DeFi / Perp L1", "BCH": "Payments", "LTC": "Payments", "XLM": "Payments",
    "XMR": "Privacy", "ZEC": "Privacy", "ETC": "Layer-1", "VET": "RWA / Supply",
    "LINK": "Oracle / RWA", "UNI": "DeFi", "AAVE": "DeFi", "MKR": "DeFi / RWA",
    "SKY": "DeFi / RWA", "ENA": "DeFi", "PENDLE": "DeFi", "JUP": "DeFi", "LDO": "DeFi",
    "CRV": "DeFi", "INJ": "DeFi / L1", "RAY": "DeFi", "CAKE": "DeFi", "AERO": "DeFi",
    "ARB": "Layer-2", "OP": "Layer-2", "POL": "Layer-2", "MATIC": "Layer-2",
    "STRK": "Layer-2", "MNT": "Layer-2", "STX": "BTC Layer-2", "IMX": "Gaming / L2",
    "TAO": "AI", "RENDER": "AI", "RNDR": "AI", "FET": "AI", "VIRTUAL": "AI",
    "GRT": "AI / Infra", "FIL": "DePIN / Infra", "AR": "DePIN / Infra", "WLD": "AI",
    "ONDO": "RWA", "OM": "RWA", "QNT": "RWA / Infra", "XDC": "RWA",
    "DOGE": "Meme / High Beta", "SHIB": "Meme / High Beta", "PEPE": "Meme / High Beta",
    "WIF": "Meme / High Beta", "BONK": "Meme / High Beta", "FLOKI": "Meme / High Beta",
    "TRUMP": "Meme / High Beta", "PENGU": "Meme / High Beta", "SPX": "Meme / High Beta",
    "OKB": "Exchange", "BGB": "Exchange", "LEO": "Exchange", "CRO": "Exchange",
    "GT": "Exchange", "KCS": "Exchange", "NEXO": "Exchange",
    "GALA": "Gaming", "SAND": "Gaming", "AXS": "Gaming", "BEAM": "Gaming", "RON": "Gaming",
}

HIGH_BETA_SECTORS = {"AI", "RWA", "Gaming", "Meme / High Beta", "AI / Infra", "Gaming / L2", "DePIN / Infra"}


def _fetch_binance_spot_ta_short(symbol_pair: str) -> dict[str, Any] | None:
    """Lekéri egy altcoin 60 napos Binance Spot gyertyáit (Pandas: RSI_14, SMA_20, SMA_50, ATR_14, BB, 7d/30d)."""
    try:
        res = requests.get(
            BINANCE_KLINES_URL,
            params={"symbol": symbol_pair, "interval": "1d", "limit": 60},
            headers={"User-Agent": "TerminalAlpha/3.6"},
            timeout=7,
        )
        if res.status_code != 200:
            return None
        raw = res.json()
        if not isinstance(raw, list) or len(raw) < 22:
            return None

        df = pd.DataFrame(
            raw,
            columns=[
                "open_time", "open", "high", "low", "close", "volume",
                "close_time", "quote_vol", "trades", "tbb", "tbq", "ignore",
            ],
        )
        for col in ("open", "high", "low", "close"):
            df[col] = pd.to_numeric(df[col], errors="coerce")

        close = df["close"]
        high = df["high"]
        low = df["low"]

        sma20 = close.rolling(20).mean()
        sma50 = close.rolling(min(50, len(df))).mean()
        std20 = close.rolling(20).std()
        bb_up = sma20 + 2.0 * std20
        bb_low = sma20 - 2.0 * std20

        prev_close = close.shift(1)
        tr = pd.concat([high - low, (high - prev_close).abs(), (low - prev_close).abs()], axis=1).max(axis=1)
        atr14 = tr.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()

        delta = close.diff()
        gain = delta.clip(lower=0.0)
        loss = -delta.clip(upper=0.0)
        avg_gain = gain.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
        avg_loss = loss.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
        rs = avg_gain / avg_loss.replace(0, float("nan"))
        rsi14 = (100.0 - (100.0 / (1.0 + rs))).fillna(50.0)

        p_now = float(close.iloc[-1])
        p_7 = float(close.iloc[-8]) if len(df) >= 8 else p_now
        p_30 = float(close.iloc[-31]) if len(df) >= 31 else float(close.iloc[0])

        s20 = float(sma20.iloc[-1])
        s50 = float(sma50.iloc[-1])
        a14 = float(atr14.iloc[-1])
        r14 = float(rsi14.iloc[-1])
        bu = float(bb_up.iloc[-1])
        bl = float(bb_low.iloc[-1])

        return {
            "price": p_now,
            "sma20": s20,
            "sma50": s50,
            "bbUpper": bu,
            "bbLower": bl,
            "atr14": a14,
            "atrPct": round((a14 / p_now * 100.0), 2) if p_now > 0 else 4.0,
            "rsi14": round(r14, 1),
            "distSma20Pct": round(((p_now - s20) / s20 * 100.0), 2) if s20 > 0 else 0.0,
            "aboveSma20": p_now > s20,
            "aboveSma50": p_now > s50,
            "pct7d": round(((p_now - p_7) / p_7 * 100.0), 2) if p_7 > 0 else 0.0,
            "pct30d": round(((p_now - p_30) / p_30 * 100.0), 2) if p_30 > 0 else 0.0,
        }
    except Exception:
        return None


def compute_altcoin_screener(
    *,
    cg_markets_json: str | None = None,
    portfolio_scoring_json: str | None = None,
    macro_quotes_json: str | None = None,
    lunarcrush_json: str | None = None,
    defillama_json: str | None = None,
) -> dict[str, Any]:
    """
    Top 50 nem-stablecoin altcoin kvantitatív screener (Spot Only, 0 tőkeáttétel):
      - ALT/BTC Relatív Erő (35 pt)
      - Likviditás Vol/Mcap (25 pt)
      - Technikai Momentum RSI_14 + SMA_20/50 + ATR (25 pt)
      - On-Chain & Social LunarCrush + DeFiLlama (15 pt)
      + Makró Kapuőr (Market Regime Gatekeeper)
      + ATR 2-lépcsős Spot Limit / Stop-Loss / TP1 & TP2 / R:R minden coinhoz
    """
    from concurrent.futures import ThreadPoolExecutor

    if not cg_markets_json:
        raise ValueError("Hiányzó CoinGecko Markets cache")

    raw_coins = json.loads(cg_markets_json)
    if not isinstance(raw_coins, list) or not raw_coins:
        raise ValueError("Üres CoinGecko Markets adat")

    # BTC referencia hozamok (7N és 30N)
    btc_row = next((c for c in raw_coins if str(c.get("symbol") or "").upper() == "BTC"), None)
    btc_ta_short = _fetch_binance_spot_ta_short("BTCUSDT")
    btc_7d = (
        btc_ta_short["pct7d"]
        if btc_ta_short
        else float((btc_row or {}).get("price_change_percentage_7d_in_currency") or 0.0)
    )
    btc_30d = (
        btc_ta_short["pct30d"]
        if btc_ta_short
        else float((btc_row or {}).get("price_change_percentage_30d_in_currency") or 0.0)
    )

    # Binance Spot aktív párok térképe (USDT & BTC párok)
    binance_usdt_pairs: set[str] = set()
    binance_btc_pairs: set[str] = set()
    try:
        tk_res = requests.get(
            "https://api.binance.com/api/v3/ticker/price",
            headers={"User-Agent": "TerminalAlpha/3.6"},
            timeout=8,
        )
        if tk_res.status_code == 200:
            for row in tk_res.json():
                s = str(row.get("symbol") or "")
                if s.endswith("USDT"):
                    binance_usdt_pairs.add(s[:-4])
                elif s.endswith("BTC"):
                    binance_btc_pairs.add(s[:-3])
    except Exception:
        pass

    # LunarCrush & DeFiLlama lookup térképek
    lc_map: dict[str, dict[str, Any]] = {}
    if lunarcrush_json:
        try:
            for c in json.loads(lunarcrush_json).get("coins") or []:
                sym = str(c.get("symbol") or "").upper()
                if sym:
                    lc_map[sym] = c
        except Exception:
            pass

    llama_tvl_map: dict[str, float] = {}
    if defillama_json:
        try:
            for ch in json.loads(defillama_json).get("chains") or []:
                sym = str(ch.get("symbol") or "").upper()
                name = str(ch.get("name") or "").lower()
                tvl = float(ch.get("tvl") or 0.0)
                if sym:
                    llama_tvl_map[sym] = max(llama_tvl_map.get(sym, 0.0), tvl)
                if name:
                    llama_tvl_map[name] = max(llama_tvl_map.get(name, 0.0), tvl)
        except Exception:
            pass

    # Makró Kapuőr (Market Regime Gatekeeper) — Fő Alpha Motor + VIX
    main_regime = "Semleges"
    main_regime_en = "Neutral"
    main_alpha = 50.0
    if portfolio_scoring_json:
        try:
            ps = json.loads(portfolio_scoring_json)
            main_regime = str(ps.get("regime") or "Semleges")
            main_regime_en = str(ps.get("regimeEn") or main_regime)
            main_alpha = float(ps.get("totalScore") or 50.0)
        except Exception:
            pass

    vix_val = None
    if macro_quotes_json:
        try:
            for item in json.loads(macro_quotes_json).get("items") or []:
                if item.get("label") == "VIX":
                    vix_val = float(item["price"])
        except Exception:
            pass

    is_bear = ("medve" in main_regime.lower()) or ("risk-off" in main_regime.lower())
    vix_extreme = vix_val is not None and vix_val > 30.0
    if is_bear or vix_extreme:
        gate_status = "BLOCKED"
        gate_msg_hu = (
            "Makró Risk-Off környezet: a rendszer jelenleg a realizált profit USDT-ben tartását javasolja "
            "az altcoin rotáció helyett — az alábbi lista megfigyelésre (Watchlist) és relatív erő követésre szolgál."
        )
        gate_msg_en = (
            "Macro Risk-Off environment: the system currently favors holding realized profit in USDT "
            "instead of rotating into altcoins — use the list below as a relative-strength Watchlist."
        )
    elif main_alpha < 54.0 or (vix_val is not None and vix_val > 22.0):
        gate_status = "CAUTIOUS"
        gate_msg_hu = (
            "Óvatos akkumulációs környezet: csak a legmagasabb ALT/BTC relatív erejű, "
            "ideális RSI-vel rendelkező jelöltekbe érdemes lépcsőzetes Spot limit megbízásokkal rotálni."
        )
        gate_msg_en = (
            "Cautious accumulation regime: rotate selectively via staged Spot limit orders only into "
            "leaders with positive ALT/BTC relative strength and healthy RSI."
        )
    else:
        gate_status = "OPEN"
        gate_msg_hu = (
            "Risk-On zöld lámpa: a makró és trend környezet támogatja a realizált profit "
            "Spot altcoin rotációját az 55% Large Cap / 35% Mid Cap / 10% High Beta kosárba."
        )
        gate_msg_en = (
            "Risk-On green light: macro and trend conditions support Spot profit rotation "
            "across the 55% Large Cap / 35% Mid Cap / 10% High Beta basket."
        )

    # Top 50 nem-stablecoin altcoin kiválasztása
    filtered_coins: list[dict[str, Any]] = []
    for c in raw_coins:
        sym = str(c.get("symbol") or "").upper()
        cid = str(c.get("id") or "").lower()
        name_low = str(c.get("name") or "").lower()
        if not sym or sym in STABLE_OR_WRAPPED_SYMBOLS:
            continue
        if any(tag in name_low for tag in ("usd", "stable", "staked", "wrapped", "tether", "bridged", "euro", "gold", "dollar")):
            continue
        if "usd" in cid and sym not in ("SUI",):
            continue
        # Automatikus $1 peg stablecoin kiszűrés (új stablecoinok ellen is)
        p_chk = float(c.get("current_price") or 0.0)
        p7_chk = abs(float(c.get("price_change_percentage_7d_in_currency") or 0.0))
        p30_chk = abs(float(c.get("price_change_percentage_30d_in_currency") or 0.0))
        if 0.97 <= p_chk <= 1.03 and p7_chk <= 1.2 and p30_chk <= 2.0:
            continue
        filtered_coins.append(c)
        if len(filtered_coins) >= 50:
            break

    # Párhuzamos Binance Spot napi TA letöltés minden Binance-en listázott jelöltre
    binance_targets = [
        str(c.get("symbol") or "").upper()
        for c in filtered_coins
        if str(c.get("symbol") or "").upper() in binance_usdt_pairs
    ]
    ta_map: dict[str, dict[str, Any]] = {}
    if binance_targets:
        with ThreadPoolExecutor(max_workers=10) as pool:
            futs = {sym: pool.submit(_fetch_binance_spot_ta_short, f"{sym}USDT") for sym in binance_targets}
            for sym, fut in futs.items():
                try:
                    res_ta = fut.result(timeout=10)
                    if res_ta:
                        ta_map[sym] = res_ta
                except Exception:
                    pass

    scored_coins: list[dict[str, Any]] = []
    for idx, c in enumerate(filtered_coins, start=1):
        sym = str(c.get("symbol") or "").upper()
        name = str(c.get("name") or sym)
        mcap_rank = int(c.get("market_cap_rank") or (idx + 1))
        price = float(c.get("current_price") or 0.0)
        mcap = float(c.get("market_cap") or 0.0)
        vol24 = float(c.get("total_volume") or 0.0)
        if price <= 0 or mcap <= 0:
            continue

        ta = ta_map.get(sym)
        pct24 = float(c.get("price_change_percentage_24h") or 0.0)
        pct7 = ta["pct7d"] if ta else float(c.get("price_change_percentage_7d_in_currency") or 0.0)
        pct30 = ta["pct30d"] if ta else float(c.get("price_change_percentage_30d_in_currency") or pct7 * 1.5)

        # 1) ALT/BTC Relatív Erő (35 pont)
        rel_btc_7d = round((((1.0 + pct7 / 100.0) / max(0.05, 1.0 + btc_7d / 100.0)) - 1.0) * 100.0, 2)
        rel_btc_30d = round((((1.0 + pct30 / 100.0) / max(0.05, 1.0 + btc_30d / 100.0)) - 1.0) * 100.0, 2)
        blended_rel = 0.60 * rel_btc_7d + 0.40 * rel_btc_30d
        # 0% rel -> 17.5 pt; +12% -> ~35 pt; -12% -> ~0 pt
        rel_score = round(_clamp(17.5 + blended_rel * 1.45 + (3.0 if (rel_btc_7d > 0 and rel_btc_30d > 0) else 0.0), 0.0, 35.0), 1)

        # 2) Likviditás Vol/Mcap (25 pont)
        vol_mcap_pct = round((vol24 / mcap) * 100.0, 2) if mcap > 0 else 0.0
        if vol_mcap_pct >= 12.0:
            liq_score = 25.0
        elif vol_mcap_pct >= 8.0:
            liq_score = round(20.0 + (vol_mcap_pct - 8.0) * 1.25, 1)
        elif vol_mcap_pct >= 4.0:
            liq_score = round(14.0 + (vol_mcap_pct - 4.0) * 1.5, 1)
        elif vol_mcap_pct >= 2.0:
            liq_score = round(8.0 + (vol_mcap_pct - 2.0) * 3.0, 1)
        else:
            liq_score = round(_clamp(vol_mcap_pct * 3.0, 1.0, 6.0), 1)

        # 3) Technikai Momentum & Beszállási Zóna (25 pont)
        if ta:
            rsi14 = ta["rsi14"]
            atr14 = ta["atr14"]
            atr_pct = ta["atrPct"]
            sma20 = ta["sma20"]
            sma50 = ta["sma50"]
            bb_low = ta["bbLower"]
            bb_up = ta["bbUpper"]
            above_sma20 = ta["aboveSma20"]
            above_sma50 = ta["aboveSma50"]
            dist_sma20 = ta["distSma20Pct"]

            ta_pts = 5.0
            if above_sma20:
                ta_pts += 7.0
            if above_sma50:
                ta_pts += 4.0
            if 35.0 <= rsi14 <= 65.0:
                ta_pts += 9.0 if above_sma20 else 6.0
            elif 65.0 < rsi14 <= 72.0:
                ta_pts += 4.0
            elif rsi14 > 72.0:
                ta_pts -= 2.5  # Túlmelegedett
            elif rsi14 < 35.0:
                ta_pts += 4.5  # Túladott kontra zóna
            if atr_pct > 10.0:
                ta_pts -= 2.0
            ta_score = round(_clamp(ta_pts, 0.0, 25.0), 1)
        else:
            # Nem Binance Spot listázott coin: sparkline / 24h-7d becsült momentum
            rsi14 = round(_clamp(50.0 + pct7 * 1.1, 20.0, 82.0), 1)
            atr_pct = round(_clamp(max(abs(pct24) * 0.9, 3.8), 2.5, 11.0), 2)
            atr14 = price * (atr_pct / 100.0)
            sma20 = price / max(0.15, 1.0 + (pct7 / 100.0) * 0.45)
            sma50 = price / max(0.15, 1.0 + (pct30 / 100.0) * 0.45)
            bb_low = sma20 * (1.0 - 2.0 * (atr_pct / 100.0))
            bb_up = sma20 * (1.0 + 2.0 * (atr_pct / 100.0))
            above_sma20 = price > sma20
            above_sma50 = price > sma50
            dist_sma20 = round(((price - sma20) / sma20) * 100.0, 2) if sma20 > 0 else 0.0
            ta_pts = 8.0 + (5.0 if above_sma20 else 0.0) + (5.0 if 35 <= rsi14 <= 65 else 1.5)
            ta_score = round(_clamp(ta_pts, 0.0, 20.0), 1)

        # 4) On-Chain & Social Katalizátorok (15 pont)
        cat_pts = 5.0
        lc_info = lc_map.get(sym)
        galaxy_score = lc_info.get("galaxyScore") if lc_info else None
        alt_rank = lc_info.get("altRank") if lc_info else None
        if isinstance(galaxy_score, (int, float)):
            if galaxy_score >= 70:
                cat_pts += 6.0
            elif galaxy_score >= 58:
                cat_pts += 4.0
            elif galaxy_score >= 48:
                cat_pts += 2.0
        if isinstance(alt_rank, (int, float)) and alt_rank <= 25:
            cat_pts += 2.5

        tvl_usd = llama_tvl_map.get(sym) or llama_tvl_map.get(name.lower())
        if tvl_usd and tvl_usd >= 1e9:
            cat_pts += 4.5
        elif tvl_usd and tvl_usd >= 2e8:
            cat_pts += 2.5
        if sym in binance_btc_pairs:
            cat_pts += 1.0  # Közvetlen BTC spot likviditás
        cat_score = round(_clamp(cat_pts, 0.0, 15.0), 1)

        total_alt_score = round(_clamp(rel_score + liq_score + ta_score + cat_score, 0.0, 100.0), 1)

        # Szektor & Kockázati sáv besorolás
        sector = SECTOR_MAP.get(sym, "Altcoin / Ecosystem")
        if sector in HIGH_BETA_SECTORS and mcap_rank > 15:
            tier_key = "high_beta"
            tier_label_hu = "High Beta · Narratíva"
            tier_label_en = "High Beta · Narrative"
        elif mcap_rank <= 22:
            tier_key = "large_cap"
            tier_label_hu = "Large Cap (Top 10–20)"
            tier_label_en = "Large Cap (Top 10–20)"
        else:
            tier_key = "mid_cap"
            tier_label_hu = "Mid Cap (Top 21–50)"
            tier_label_en = "Mid Cap (Top 21–50)"

        # ATR 2-lépcsős Spot Limit Beszálló, Stop-Loss, TP1/TP2, R:R
        entry1 = _round_price(price)
        entry2 = _round_price(max(price * 0.55, price - 1.25 * atr14))
        avg_entry = 0.50 * entry1 + 0.50 * entry2
        dyn_sup = min(bb_low, entry2)
        stop_loss = _round_price(max(price * 0.35, dyn_sup - 1.5 * atr14))
        if stop_loss >= entry2:
            stop_loss = _round_price(max(price * 0.35, entry2 - 1.5 * atr14))
        risk_u = max(avg_entry - stop_loss, price * 0.015, 1e-12)
        safe_avg = max(avg_entry, price, 1e-12)

        tp1 = _round_price(max(bb_up, sma50 if sma50 > price * 1.03 else 0.0, price + 2.2 * atr14))
        tp2 = _round_price(max(tp1 + 2.0 * atr14, price + 4.4 * atr14))
        rr1 = round((tp1 - safe_avg) / risk_u, 2)
        rr2 = round((tp2 - safe_avg) / risk_u, 2)

        # Rövid dinamikus magyar + angol indoklás
        rel_txt_hu = f"BTC-t felülteljesíti ({rel_btc_7d:+.1f}%/7N)" if rel_btc_7d > 0 else f"BTC-hez képest {rel_btc_7d:+.1f}%/7N"
        liq_txt_hu = "erős likviditás" if vol_mcap_pct >= 8.0 else ("stabil forgalom" if vol_mcap_pct >= 4.0 else "vékony forgalom")
        rsi_txt_hu = (
            "ideális RSI sáv"
            if (35 <= rsi14 <= 65 and above_sma20)
            else ("túlvett zóna" if rsi14 > 70 else ("túladott" if rsi14 < 35 else "SMA20 alatti konszolidáció"))
        )
        cat_txt_hu = f" · Galaxy {galaxy_score:.0f}" if isinstance(galaxy_score, (int, float)) else (f" · TVL ${tvl_usd/1e9:.1f}B" if tvl_usd and tvl_usd >= 1e9 else "")
        reason_hu = f"{rel_txt_hu}, {liq_txt_hu} ({vol_mcap_pct}% Vol/Mcap), {rsi_txt_hu} (RSI {rsi14}){cat_txt_hu}."

        rel_txt_en = f"Outperforms BTC ({rel_btc_7d:+.1f}%/7D)" if rel_btc_7d > 0 else f"{rel_btc_7d:+.1f}%/7D vs BTC"
        liq_txt_en = "strong liquidity" if vol_mcap_pct >= 8.0 else ("healthy volume" if vol_mcap_pct >= 4.0 else "thin volume")
        reason_en = f"{rel_txt_en}, {liq_txt_en} ({vol_mcap_pct}% Vol/Mcap), RSI {rsi14}{cat_txt_hu}."

        scored_coins.append(
            {
                "id": c.get("id"),
                "symbol": sym,
                "name": name,
                "image": c.get("image"),
                "marketCapRank": mcap_rank,
                "sector": sector,
                "tier": tier_key,
                "tierLabelHu": tier_label_hu,
                "tierLabelEn": tier_label_en,
                "score": total_alt_score,
                "scoreBreakdown": {
                    "relBtc": rel_score,
                    "liquidity": liq_score,
                    "momentum": ta_score,
                    "catalysts": cat_score,
                },
                "price": _round_price(price),
                "marketCap": mcap,
                "volume24h": vol24,
                "volMcapPct": vol_mcap_pct,
                "change24h": round(pct24, 2),
                "change7d": round(pct7, 2),
                "change30d": round(pct30, 2),
                "relBtc7d": rel_btc_7d,
                "relBtc30d": rel_btc_30d,
                "rsi14": rsi14,
                "atrPct": atr_pct,
                "aboveSma20": above_sma20,
                "distSma20Pct": dist_sma20,
                "binanceSpot": sym in binance_usdt_pairs,
                "hasBtcPair": sym in binance_btc_pairs,
                "galaxyScore": galaxy_score,
                "altRank": alt_rank,
                "tvlUsd": tvl_usd,
                "execution": {
                    "entry1": entry1,
                    "entry2": entry2,
                    "avgEntry": _round_price(avg_entry),
                    "stopLoss": stop_loss,
                    "riskPct": round((risk_u / safe_avg) * 100.0, 1),
                    "tp1": tp1,
                    "tp2": tp2,
                    "rr1": rr1,
                    "rr2": rr2,
                    "rrLabel": f"1 : {rr2:.1f}",
                },
                "reasonHu": reason_hu,
                "reasonEn": reason_en,
            }
        )

    scored_coins.sort(key=lambda x: (-x["score"], -x["relBtc7d"]))

    # Top rotációs jelöltek kiválasztása sávonként (55% Large / 35% Mid / 10% High Beta)
    large_picks = [c for c in scored_coins if c["tier"] == "large_cap"][:3]
    mid_picks = [c for c in scored_coins if c["tier"] == "mid_cap"][:3]
    beta_picks = [c for c in scored_coins if c["tier"] == "high_beta"][:2]

    return {
        "ok": True,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "btcBench": {"pct7d": round(btc_7d, 2), "pct30d": round(btc_30d, 2)},
        "market_gate_status": gate_status,
        "gatekeeper": {
            "status": gate_status,
            "alphaScore": main_alpha,
            "regime": main_regime,
            "regimeEn": main_regime_en,
            "vix": vix_val,
            "messageHu": gate_msg_hu,
            "messageEn": gate_msg_en,
        },
        "rotationWeights": {"large_cap": 55, "mid_cap": 35, "high_beta": 10},
        "topPicksByTier": {
            "large_cap": [c["symbol"] for c in large_picks],
            "mid_cap": [c["symbol"] for c in mid_picks],
            "high_beta": [c["symbol"] for c in beta_picks],
        },
        "totalScreened": len(scored_coins),
        "outperformingBtcCount": sum(1 for c in scored_coins if c["relBtc7d"] > 0),
        "coins": scored_coins,
    }

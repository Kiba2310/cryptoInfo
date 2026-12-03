#!/usr/bin/env python3
"""
Terminal Alpha — Strictly EU MiCA-Licensed Ultra-Low-RAM Arbitrage Engine
=========================================================================
KIZÁRÓLAG hivatalos EU MiCA (CASP) engedéllyel rendelkező tőzsdék:
  1. Kraken      — MiCA · CBI (IE)     [Native WS Top-of-Book]
  2. Coinbase    — MiCA · CSSF (LU)    [Native WS Top-of-Book]
  3. OKX         — MiCA · MFSA (MT)    [Native WS Top-of-Book]
  4. Bybit EU    — MiCA · FMA (AT)     [Native WS Top-of-Book]
  5. Bitvavo     — MiCA · AFM (NL)     [Native WS Top-of-Book]
  6. Bitstamp    — MiCA · CSSF (LU)    [Single-call Batch REST 2.5s — 0 full-book bloat]
  7. Bitpanda    — MiCA · FMA (AT)     [Single-call Batch REST 3.5s]
  8. Crypto.com  — MiCA · MFSA (MT)    [Single-call Batch REST 3.5s]
  9. eToro       — MiCA · CySEC (CY)   [Zárt broker rendszer — státusz jelzés]

RAM-optimalizálás:
  - On-Demand (Lazy) életciklus: csak akkor indít WS-eket, ha megnyitják az Árbitrázs fület;
    45 mp tétlenség után automatikusan leállítja az összes WS-t, kiüríti a RAM-ot és GC-t futtat.
  - compression=None (nincs zlib sliding-window RAM pazarlás 5+ WS-en).
  - Kompakt tuple tárolás (nincs dict-allokációs vihar tick-enként) + 500ms SSE coalescing.
  - 0 SQLite írás tickeken (100% RAM).
"""

from __future__ import annotations

import asyncio
import gc
import json
import time
from datetime import datetime, timezone
from typing import Any

import httpx
import websockets

SUPPORTED_BASES = ("BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "AVAX", "LINK", "LTC", "DOT", "SUI")
SUPPORTED_QUOTES = ("EUR", "CAD", "USDC", "USDT")
SUPPORTED_SYMBOLS = tuple(f"{b}/{q}" for b in SUPPORTED_BASES for q in SUPPORTED_QUOTES)
SUPPORTED_SYMBOL_SET = frozenset(SUPPORTED_SYMBOLS)

IDLE_SHUTDOWN_SEC = 45.0

NETWORK_TRANSFER_FEE = {
    "BTC": {"USD": 2.50, "EUR": 2.30, "CAD": 3.50},
    "ETH": {"USD": 1.50, "EUR": 1.40, "CAD": 2.10},
    "SOL": {"USD": 0.05, "EUR": 0.05, "CAD": 0.07},
    "XRP": {"USD": 0.02, "EUR": 0.02, "CAD": 0.03},
    "BNB": {"USD": 0.15, "EUR": 0.14, "CAD": 0.21},
    "DOGE": {"USD": 0.40, "EUR": 0.37, "CAD": 0.56},
    "ADA": {"USD": 0.35, "EUR": 0.32, "CAD": 0.49},
    "AVAX": {"USD": 0.20, "EUR": 0.18, "CAD": 0.28},
    "LINK": {"USD": 1.80, "EUR": 1.65, "CAD": 2.50},
    "LTC": {"USD": 0.05, "EUR": 0.05, "CAD": 0.07},
    "DOT": {"USD": 0.25, "EUR": 0.23, "CAD": 0.35},
    "SUI": {"USD": 0.02, "EUR": 0.02, "CAD": 0.03},
}

# Kizárólag hivatalos EU MiCA (CASP) engedéllyel rendelkező tőzsdék
EXCHANGE_META: dict[str, dict[str, Any]] = {
    "Kraken": {"id": "kraken", "regulator": "MiCA · CBI (IE)", "takerFeePct": 0.25, "feedType": "WS", "quotes": {"EUR", "CAD", "USDC", "USDT"}},
    "OKX": {"id": "okx", "regulator": "MiCA · MFSA (MT)", "takerFeePct": 0.10, "feedType": "WS", "quotes": {"EUR", "USDC", "USDT"}},
    "Bybit EU": {"id": "bybit", "regulator": "MiCA · FMA (AT)", "takerFeePct": 0.10, "feedType": "WS", "quotes": {"EUR", "USDC", "USDT"}},
    "Coinbase": {"id": "coinbase", "regulator": "MiCA · CSSF (LU)", "takerFeePct": 0.40, "feedType": "WS", "quotes": {"EUR", "USDC", "USDT"}},
    "Bitvavo": {"id": "bitvavo", "regulator": "MiCA · AFM (NL)", "takerFeePct": 0.25, "feedType": "WS", "quotes": {"EUR", "USDC"}},
    "Bitstamp": {"id": "bitstamp", "regulator": "MiCA · CSSF (LU)", "takerFeePct": 0.30, "feedType": "REST", "quotes": {"EUR", "USDC", "USDT"}},
    "Bitpanda": {"id": "bitpanda", "regulator": "MiCA · FMA (AT)", "takerFeePct": 0.25, "feedType": "REST", "quotes": {"EUR", "USDC"}},
    "Crypto.com": {"id": "cryptocom", "regulator": "MiCA · MFSA (MT)", "takerFeePct": 0.25, "feedType": "REST", "quotes": {"EUR", "USDT"}},
    "eToro": {"id": "etoro", "regulator": "MiCA · CySEC (CY)", "takerFeePct": 1.00, "feedType": "CLOSED", "quotes": {"EUR", "USDC", "USDT", "CAD"}},
}

# Quote tuple layout (memory-efficient, zero dict-per-tick churn):
# (bid, ask, last, bid_size, ask_size, ts_epoch, feed_type, note)


def normalize_symbol(raw: str | None) -> str:
    s = (raw or "BTC/EUR").upper().strip().replace("-", "/").replace("_", "/")
    if "/" not in s:
        for q in SUPPORTED_QUOTES:
            if s.endswith(q):
                s = f"{s[:-len(q)]}/{q}"
                break
    return s if s in SUPPORTED_SYMBOL_SET else "BTC/EUR"


def _round_px(val: float) -> float:
    a = abs(val)
    if a >= 1000:
        return round(val, 2)
    if a >= 10:
        return round(val, 3)
    if a >= 0.5:
        return round(val, 4)
    return round(val, 5)


class ArbitrageEngine:
    """On-Demand, Low-RAM, Strictly EU MiCA-Licensed Multi-Exchange Arbitrage Engine."""

    def __init__(self) -> None:
        self._books: dict[str, dict[str, tuple]] = {sym: {} for sym in SUPPORTED_SYMBOLS}
        self._ws_status: dict[str, str] = {
            k: "idle" for k, v in EXCHANGE_META.items() if v["feedType"] != "CLOSED"
        }
        self._subscribers: dict[str, set[asyncio.Queue]] = {sym: set() for sym in SUPPORTED_SYMBOLS}
        self._last_broadcast: dict[str, float] = {}
        self._last_activity: float = 0.0
        self._tasks: list[asyncio.Task] = []
        self._http: httpx.AsyncClient | None = None
        self._running = False
        self._start_lock = asyncio.Lock()

    def _touch(self) -> None:
        self._last_activity = time.monotonic()

    def _active_subscriber_count(self) -> int:
        return sum(len(s) for s in self._subscribers.values())

    async def ensure_running(self) -> None:
        """Lazy startup: csak akkor indul el, amikor a felhasználó ténylegesen megnyitja a scannert."""
        self._touch()
        if self._running:
            return
        async with self._start_lock:
            if self._running:
                return
            self._running = True
            for k in self._ws_status:
                self._ws_status[k] = "connecting"
            self._http = httpx.AsyncClient(
                timeout=6.0,
                limits=httpx.Limits(max_connections=12, max_keepalive_connections=6),
                headers={"User-Agent": "TerminalAlpha-MiCA/5.0"},
                follow_redirects=True,
            )
            # Gyors 1-lépéses kezdeti seed + 5 könnyű Top-of-Book WS + 1 összevont batch REST poller + idle reaper
            self._tasks = [
                asyncio.create_task(self._initial_rest_seed(), name="mica-seed"),
                asyncio.create_task(self._kraken_ws_loop(), name="mica-kraken-ws"),
                asyncio.create_task(self._okx_ws_loop(), name="mica-okx-ws"),
                asyncio.create_task(self._bybit_ws_loop(), name="mica-bybit-ws"),
                asyncio.create_task(self._bitvavo_ws_loop(), name="mica-bitvavo-ws"),
                asyncio.create_task(self._coinbase_ws_loop(), name="mica-coinbase-ws"),
                asyncio.create_task(self._batch_rest_poll_loop(), name="mica-batch-rest"),
                asyncio.create_task(self._idle_reaper_loop(), name="mica-idle-reaper"),
            ]
            # Várjunk max 0.6 mp-et, hogy az első kérés már friss számokkal térjen vissza
            await asyncio.sleep(0.55)

    async def stop(self) -> None:
        async with self._start_lock:
            if not self._running:
                return
            self._running = False
            tasks = list(self._tasks)
            self._tasks.clear()
            current = asyncio.current_task()
            for t in tasks:
                if t is not current:
                    t.cancel()
            await asyncio.gather(*(t for t in tasks if t is not current), return_exceptions=True)
            if self._http:
                await self._http.aclose()
                self._http = None
            for sym in self._books:
                self._books[sym].clear()
            self._last_broadcast.clear()
            for k in self._ws_status:
                self._ws_status[k] = "idle"
            gc.collect()

    async def _idle_reaper_loop(self) -> None:
        """45 mp tétlenség után automatikusan altatja az összes WS kapcsolatot -> ~0 MB RAM."""
        while self._running:
            await asyncio.sleep(10.0)
            if self._active_subscriber_count() > 0:
                self._touch()
                continue
            if (time.monotonic() - self._last_activity) >= IDLE_SHUTDOWN_SEC:
                await self.stop()
                return

    def _update_quote(
        self,
        symbol: str,
        exchange: str,
        *,
        bid: float | None,
        ask: float | None,
        last: float | None = None,
        bid_size: float | None = None,
        ask_size: float | None = None,
        feed_type: str = "WS",
        note: str | None = None,
    ) -> None:
        if symbol not in SUPPORTED_SYMBOL_SET:
            return
        if bid is None or ask is None or bid <= 0 or ask <= 0 or ask < bid * 0.94:
            return
        b = float(bid)
        a = float(ask)
        lst = float(last) if (last and last > 0) else (b + a) * 0.5
        bsz = float(bid_size) if (bid_size and bid_size > 0) else None
        asz = float(ask_size) if (ask_size and ask_size > 0) else None
        self._books[symbol][exchange] = (b, a, lst, bsz, asz, time.time(), feed_type, note)
        self._notify_subscribers(symbol)

    def _notify_subscribers(self, symbol: str) -> None:
        subs = self._subscribers.get(symbol)
        if not subs:
            return
        now = time.monotonic()
        # 500ms coalescing: max 2 push/sec -> drasztikusan kisebb CPU/RAM terhelés
        if now - self._last_broadcast.get(symbol, 0.0) < 0.50:
            return
        self._last_broadcast[symbol] = now
        for q in list(subs):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(True)
            except asyncio.QueueFull:
                pass

    def subscribe(self, symbol: str) -> asyncio.Queue:
        self._touch()
        sym = normalize_symbol(symbol)
        q: asyncio.Queue = asyncio.Queue(maxsize=1)
        self._subscribers[sym].add(q)
        return q

    def unsubscribe(self, symbol: str, q: asyncio.Queue) -> None:
        sym = normalize_symbol(symbol)
        self._subscribers[sym].discard(q)
        self._touch()

    # -------------------------------------------------------------------------
    # FAST SINGLE-CALL SEEDERS (no per-coin loops)
    # -------------------------------------------------------------------------
    async def _initial_rest_seed(self) -> None:
        if not self._http:
            return
        await asyncio.gather(
            self._seed_bybit(),
            self._seed_okx(),
            self._seed_bitvavo(),
            self._poll_bitstamp_once(),
            self._poll_bitpanda_once(),
            self._poll_cryptocom_once(),
            return_exceptions=True,
        )

    async def _seed_bybit(self) -> None:
        if not self._http:
            return
        r = await self._http.get("https://api.bybit.com/v5/market/tickers", params={"category": "spot"})
        if r.status_code != 200:
            return
        pmap = {f"{b}{q}": f"{b}/{q}" for b in SUPPORTED_BASES for q in ("EUR", "USDC", "USDT")}
        for row in (r.json().get("result") or {}).get("list") or []:
            sym = pmap.get(row.get("symbol"))
            if sym:
                self._update_quote(
                    sym, "Bybit EU",
                    bid=float(row.get("bid1Price") or 0),
                    ask=float(row.get("ask1Price") or 0),
                    last=float(row.get("lastPrice") or 0),
                    bid_size=float(row.get("bid1Size") or 0),
                    ask_size=float(row.get("ask1Size") or 0),
                    feed_type="REST",
                )

    async def _seed_okx(self) -> None:
        if not self._http:
            return
        r = await self._http.get("https://www.okx.com/api/v5/market/tickers", params={"instType": "SPOT"})
        if r.status_code != 200:
            return
        for row in r.json().get("data") or []:
            sym = str(row.get("instId") or "").replace("-", "/")
            if sym in SUPPORTED_SYMBOL_SET:
                self._update_quote(
                    sym, "OKX",
                    bid=float(row.get("bidPx") or 0),
                    ask=float(row.get("askPx") or 0),
                    last=float(row.get("last") or 0),
                    bid_size=float(row.get("bidSz") or 0),
                    ask_size=float(row.get("askSz") or 0),
                    feed_type="REST",
                )

    async def _seed_bitvavo(self) -> None:
        if not self._http:
            return
        r = await self._http.get("https://api.bitvavo.com/v2/ticker/book")
        if r.status_code != 200:
            return
        for row in r.json():
            sym = str(row.get("market") or "").replace("-", "/")
            if sym in SUPPORTED_SYMBOL_SET:
                self._update_quote(
                    sym, "Bitvavo",
                    bid=float(row.get("bid") or 0),
                    ask=float(row.get("ask") or 0),
                    bid_size=float(row.get("bidSize") or 0),
                    ask_size=float(row.get("askSize") or 0),
                    feed_type="REST",
                )

    # -------------------------------------------------------------------------
    # 5 LIGHTWEIGHT TOP-OF-BOOK WEBSOCKETS (compression=None -> low RAM!)
    # -------------------------------------------------------------------------
    async def _kraken_ws_loop(self) -> None:
        url = "wss://ws.kraken.com/v2"
        live_syms = [f"{b}/{q}" for b in SUPPORTED_BASES for q in ("EUR", "USDC", "USDT")] + ["BTC/CAD", "ETH/CAD", "SOL/CAD", "XRP/CAD"]
        if self._http:
            try:
                r = await self._http.get("https://api.kraken.com/0/public/AssetPairs")
                if r.status_code == 200:
                    valid = {
                        str(m.get("wsname") or "").replace("XBT/", "BTC/").replace("XDG/", "DOGE/")
                        for m in (r.json().get("result") or {}).values()
                    }
                    found = sorted(valid & SUPPORTED_SYMBOL_SET)
                    if found:
                        live_syms = found
            except Exception:
                pass

        while self._running:
            try:
                async with websockets.connect(url, compression=None, max_size=2**18, ping_interval=25, ping_timeout=15, open_timeout=8) as ws:
                    self._ws_status["Kraken"] = "live"
                    await ws.send(json.dumps({"method": "subscribe", "params": {"channel": "ticker", "symbol": live_syms}}))
                    async for raw in ws:
                        if not self._running:
                            break
                        msg = json.loads(raw)
                        if msg.get("channel") == "ticker" and isinstance(msg.get("data"), list):
                            for row in msg["data"]:
                                sym = str(row.get("symbol") or "").replace("XBT/", "BTC/").replace("XDG/", "DOGE/")
                                if sym in SUPPORTED_SYMBOL_SET:
                                    self._update_quote(
                                        sym, "Kraken",
                                        bid=row.get("bid"), ask=row.get("ask"), last=row.get("last"),
                                        bid_size=row.get("bid_qty"), ask_size=row.get("ask_qty"),
                                        feed_type="WS",
                                    )
            except asyncio.CancelledError:
                break
            except Exception:
                self._ws_status["Kraken"] = "reconnecting"
                await asyncio.sleep(3)

    async def _okx_ws_loop(self) -> None:
        url = "wss://ws.okx.com:8443/ws/v5/public"
        args = [
            {"channel": "tickers", "instId": f"{b}-{q}"}
            for b in SUPPORTED_BASES
            for q in ("EUR", "USDC", "USDT")
        ]
        while self._running:
            try:
                async with websockets.connect(url, compression=None, max_size=2**18, ping_interval=25, ping_timeout=15, open_timeout=8) as ws:
                    self._ws_status["OKX"] = "live"
                    await ws.send(json.dumps({"op": "subscribe", "args": args}))
                    async for raw in ws:
                        if not self._running:
                            break
                        if raw == "pong":
                            continue
                        msg = json.loads(raw)
                        data = msg.get("data")
                        if isinstance(data, list):
                            for row in data:
                                sym = str(row.get("instId") or "").replace("-", "/")
                                if sym in SUPPORTED_SYMBOL_SET:
                                    self._update_quote(
                                        sym, "OKX",
                                        bid=float(row.get("bidPx") or 0),
                                        ask=float(row.get("askPx") or 0),
                                        last=float(row.get("last") or 0),
                                        bid_size=float(row.get("bidSz") or 0),
                                        ask_size=float(row.get("askSz") or 0),
                                        feed_type="WS",
                                    )
            except asyncio.CancelledError:
                break
            except Exception:
                self._ws_status["OKX"] = "reconnecting"
                await asyncio.sleep(3)

    async def _bybit_ws_loop(self) -> None:
        url = "wss://stream.bybit.com/v5/public/spot"
        pmap = {f"{b}{q}": f"{b}/{q}" for b in SUPPORTED_BASES for q in ("EUR", "USDC", "USDT")}
        valid_pairs = list(pmap.keys())
        if self._http:
            try:
                r = await self._http.get("https://api.bybit.com/v5/market/tickers", params={"category": "spot"})
                if r.status_code == 200:
                    avail = {row.get("symbol") for row in (r.json().get("result") or {}).get("list") or []}
                    found = [p for p in valid_pairs if p in avail]
                    if found:
                        valid_pairs = found
            except Exception:
                pass

        tob: dict[str, list[float]] = {}
        while self._running:
            try:
                async with websockets.connect(url, compression=None, max_size=2**18, ping_interval=None, open_timeout=8) as ws:
                    self._ws_status["Bybit EU"] = "live"
                    args = [f"orderbook.1.{p}" for p in valid_pairs]
                    for i in range(0, len(args), 10):
                        await ws.send(json.dumps({"op": "subscribe", "args": args[i : i + 10]}))

                    async def _pinger() -> None:
                        while self._running:
                            await asyncio.sleep(20)
                            await ws.send('{"op":"ping"}')

                    pt = asyncio.create_task(_pinger())
                    try:
                        async for raw in ws:
                            if not self._running:
                                break
                            msg = json.loads(raw)
                            topic = str(msg.get("topic") or "")
                            if not topic.startswith("orderbook.1."):
                                continue
                            sym = pmap.get(topic.split(".")[-1])
                            if not sym:
                                continue
                            data = msg.get("data") or {}
                            bids = data.get("b") or []
                            asks = data.get("a") or []
                            cur = tob.get(sym)
                            if cur is None:
                                cur = [0.0, 0.0, 0.0, 0.0]
                                tob[sym] = cur
                            if bids and float(bids[0][1]) > 0:
                                cur[0] = float(bids[0][0])
                                cur[2] = float(bids[0][1])
                            if asks and float(asks[0][1]) > 0:
                                cur[1] = float(asks[0][0])
                                cur[3] = float(asks[0][1])
                            if cur[0] > 0 and cur[1] > 0:
                                self._update_quote(
                                    sym, "Bybit EU",
                                    bid=cur[0], ask=cur[1], bid_size=cur[2], ask_size=cur[3],
                                    feed_type="WS",
                                )
                    finally:
                        pt.cancel()
            except asyncio.CancelledError:
                break
            except Exception:
                self._ws_status["Bybit EU"] = "reconnecting"
                await asyncio.sleep(3)

    async def _bitvavo_ws_loop(self) -> None:
        url = "wss://ws.bitvavo.com/v2/"
        markets = [f"{b}-{q}" for b in SUPPORTED_BASES for q in ("EUR", "USDC")]
        if self._http:
            try:
                r = await self._http.get("https://api.bitvavo.com/v2/ticker/book")
                if r.status_code == 200:
                    avail = {row.get("market") for row in r.json()}
                    found = [m for m in markets if m in avail]
                    if found:
                        markets = found
            except Exception:
                pass

        sub = json.dumps({"action": "subscribe", "channels": [{"name": "ticker24h", "markets": markets}]})
        while self._running:
            try:
                async with websockets.connect(url, compression=None, max_size=2**18, ping_interval=25, ping_timeout=15, open_timeout=8) as ws:
                    self._ws_status["Bitvavo"] = "live"
                    await ws.send(sub)
                    async for raw in ws:
                        if not self._running:
                            break
                        msg = json.loads(raw)
                        if msg.get("event") == "ticker24h" and isinstance(msg.get("data"), list):
                            for row in msg["data"]:
                                sym = str(row.get("market") or "").replace("-", "/")
                                if sym in SUPPORTED_SYMBOL_SET:
                                    b = float(row.get("bid") or 0)
                                    a = float(row.get("ask") or 0)
                                    if b > 0 and a > 0:
                                        self._update_quote(
                                            sym, "Bitvavo",
                                            bid=b, ask=a, last=float(row.get("last") or 0),
                                            bid_size=float(row.get("bidSize") or 0),
                                            ask_size=float(row.get("askSize") or 0),
                                            feed_type="WS",
                                        )
            except asyncio.CancelledError:
                break
            except Exception:
                self._ws_status["Bitvavo"] = "reconnecting"
                await asyncio.sleep(3)

    async def _coinbase_ws_loop(self) -> None:
        url = "wss://ws-feed.exchange.coinbase.com"
        pids = [f"{b}-{q}" for b in SUPPORTED_BASES for q in ("EUR", "USDC", "USDT")]
        if self._http:
            try:
                r = await self._http.get("https://api.exchange.coinbase.com/products")
                if r.status_code == 200:
                    avail = {x.get("id") for x in r.json() if x.get("status") == "online"}
                    found = [p for p in pids if p in avail]
                    if found:
                        pids = found
            except Exception:
                pass

        sub = json.dumps({"type": "subscribe", "product_ids": pids, "channels": ["ticker"]})
        while self._running:
            try:
                async with websockets.connect(url, compression=None, max_size=2**18, ping_interval=25, ping_timeout=15, open_timeout=8) as ws:
                    self._ws_status["Coinbase"] = "live"
                    await ws.send(sub)
                    async for raw in ws:
                        if not self._running:
                            break
                        msg = json.loads(raw)
                        if msg.get("type") == "ticker":
                            sym = str(msg.get("product_id") or "").replace("-", "/")
                            if sym in SUPPORTED_SYMBOL_SET:
                                b = float(msg.get("best_bid") or 0)
                                a = float(msg.get("best_ask") or 0)
                                if b > 0 and a > 0:
                                    self._update_quote(
                                        sym, "Coinbase",
                                        bid=b, ask=a, last=float(msg.get("price") or 0),
                                        bid_size=float(msg.get("best_bid_size") or 0),
                                        ask_size=float(msg.get("best_ask_size") or 0),
                                        feed_type="WS",
                                    )
            except asyncio.CancelledError:
                break
            except Exception:
                self._ws_status["Coinbase"] = "reconnecting"
                await asyncio.sleep(3)

    # -------------------------------------------------------------------------
    # SINGLE COMBINED LOW-RAM BATCH REST POLLER (Bitstamp + Bitpanda + Crypto.com)
    # -------------------------------------------------------------------------
    async def _poll_bitstamp_once(self) -> None:
        if not self._http:
            return
        r = await self._http.get("https://www.bitstamp.net/api/v2/ticker/")
        if r.status_code != 200:
            return
        hits = 0
        for row in r.json():
            pair = str(row.get("pair") or "").upper()
            if pair in SUPPORTED_SYMBOL_SET:
                self._update_quote(
                    pair, "Bitstamp",
                    bid=float(row.get("bid") or 0),
                    ask=float(row.get("ask") or 0),
                    last=float(row.get("last") or 0),
                    feed_type="REST",
                )
                hits += 1
        if hits:
            self._ws_status["Bitstamp"] = "live"

    async def _poll_bitpanda_once(self) -> None:
        if not self._http:
            return
        r_ot, r_bp = await asyncio.gather(
            self._http.get("https://api.onetrading.com/fast/v1/market-ticker"),
            self._http.get("https://api.bitpanda.com/v1/ticker"),
            return_exceptions=True,
        )
        hits = 0
        if isinstance(r_ot, httpx.Response) and r_ot.status_code == 200:
            cmap = {f"{b}_USDC": f"{b}/USDC" for b in SUPPORTED_BASES}
            for row in r_ot.json():
                sym = cmap.get(row.get("instrument_code"))
                if sym:
                    b = float(row.get("highest_bid") or 0)
                    a = float(row.get("lowest_ask") or 0)
                    if b > 0 and a > 0:
                        self._update_quote(
                            sym, "Bitpanda",
                            bid=b, ask=a, last=float(row.get("last_price") or 0),
                            feed_type="REST", note="One Trading (Bitpanda Pro)",
                        )
                        hits += 1
        if isinstance(r_bp, httpx.Response) and r_bp.status_code == 200:
            data = r_bp.json()
            if isinstance(data, dict):
                for base in SUPPORTED_BASES:
                    eur_raw = (data.get(base) or {}).get("EUR")
                    if eur_raw:
                        mid = float(eur_raw)
                        if mid > 0:
                            self._update_quote(
                                f"{base}/EUR", "Bitpanda",
                                bid=mid * 0.999, ask=mid * 1.001, last=mid,
                                feed_type="REST", note="Bitpanda EUR Ticker",
                            )
                            hits += 1
        if hits:
            self._ws_status["Bitpanda"] = "live"

    async def _poll_cryptocom_once(self) -> None:
        if not self._http:
            return
        r = await self._http.get("https://api.crypto.com/exchange/v1/public/get-tickers")
        if r.status_code != 200:
            return
        hits = 0
        for row in (r.json().get("result") or {}).get("data") or []:
            sym = str(row.get("i") or "").replace("_", "/")
            if sym in SUPPORTED_SYMBOL_SET:
                b = float(row.get("b") or 0)
                a = float(row.get("k") or 0)
                lst = float(row.get("a") or 0)
                if b > 0 and a > 0:
                    self._update_quote(sym, "Crypto.com", bid=b, ask=a, last=lst, feed_type="REST")
                    hits += 1
        if hits:
            self._ws_status["Crypto.com"] = "live"

    async def _batch_rest_poll_loop(self) -> None:
        while self._running:
            await asyncio.sleep(3.5)
            if not self._running:
                break
            await asyncio.gather(
                self._poll_bitstamp_once(),
                self._poll_bitpanda_once(),
                self._poll_cryptocom_once(),
                return_exceptions=True,
            )

    # -------------------------------------------------------------------------
    # QUANTITATIVE ARBITRAGE SNAPSHOT (RAM, < 0.4ms)
    # -------------------------------------------------------------------------
    def _compute_pair_core(
        self, sym: str, fee_mode: str, trade_amount: float = 1000.0
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
        base, quote = sym.split("/")
        quote_sign = "€" if quote == "EUR" else ("C$" if quote == "CAD" else "$")
        net_fee = NETWORK_TRANSFER_FEE.get(base, {"USD": 1.5, "EUR": 1.4, "CAD": 2.0})[
            "EUR" if quote == "EUR" else ("CAD" if quote == "CAD" else "USD")
        ]
        now = time.time()
        book = self._books.get(sym, {})

        def _leg_fee_pct(ex_name: str) -> float:
            if fee_mode == "vip":
                return 0.10
            if fee_mode == "exchange":
                return float((EXCHANGE_META.get(ex_name) or {}).get("takerFeePct", 0.20))
            return 0.20

        live_rows: list[dict[str, Any]] = []
        unavailable_rows: list[dict[str, Any]] = []

        for ex_name, meta in EXCHANGE_META.items():
            if ex_name == "eToro":
                unavailable_rows.append(
                    {
                        "exchange": "eToro",
                        "id": "etoro",
                        "regulator": meta["regulator"],
                        "status": "closed_api",
                        "feedType": "CLOSED",
                        "bid": None,
                        "ask": None,
                        "last": None,
                        "takerFeePct": meta["takerFeePct"],
                        "noteHu": "MiCA engedélyes (CySEC), de zárt broker rendszer — nincs publikus orderbook API",
                        "noteEn": "MiCA licensed (CySEC), closed broker platform — no public orderbook API",
                    }
                )
                continue

            q = book.get(ex_name)
            age_ms = int((now - q[5]) * 1000) if q else None
            if q and age_ms is not None and age_ms < 120000:
                b, a, lst, bsz, asz, _, ftype, note = q
                live_rows.append(
                    {
                        "exchange": ex_name,
                        "id": meta["id"],
                        "regulator": meta["regulator"],
                        "status": "live",
                        "feedType": ftype,
                        "bid": _round_px(b),
                        "ask": _round_px(a),
                        "last": _round_px(lst),
                        "spreadPct": round(((a - b) / a) * 100.0, 4),
                        "bidSize": round(bsz, 4) if bsz else None,
                        "askSize": round(asz, 4) if asz else None,
                        "takerFeePct": _leg_fee_pct(ex_name),
                        "exchangeStdFeePct": meta["takerFeePct"],
                        "ageMs": age_ms,
                        "note": note,
                    }
                )
            else:
                if quote not in meta["quotes"]:
                    reason_hu = f"Nem listáz {quote} párt ({'/'.join(sorted(meta['quotes']))} támogatott)"
                    reason_en = f"No {quote} market (supports {'/'.join(sorted(meta['quotes']))})"
                else:
                    reason_hu = f"Nincs aktív {sym} könyv ezen a tőzsdén"
                    reason_en = f"No active {sym} orderbook on this exchange"
                unavailable_rows.append(
                    {
                        "exchange": ex_name,
                        "id": meta["id"],
                        "regulator": meta["regulator"],
                        "status": "unsupported_pair",
                        "feedType": meta["feedType"],
                        "bid": None,
                        "ask": None,
                        "last": None,
                        "takerFeePct": _leg_fee_pct(ex_name),
                        "noteHu": reason_hu,
                        "noteEn": reason_en,
                    }
                )

        arb_opp: dict[str, Any] = {
            "status": "NONE",
            "buyExchange": None,
            "buyAsk": None,
            "sellExchange": None,
            "sellBid": None,
            "tradeAmount": round(trade_amount, 2),
            "grossSpreadAbs": 0.0,
            "grossSpreadPct": 0.0,
            "totalFeesAbs": 0.0,
            "totalFeesPct": 0.0,
            "networkFeeAbs": net_fee,
            "netProfitAbs": 0.0,
            "netProfitPct": 0.0,
            "quote": quote,
            "quoteSymbol": quote_sign,
            "base": base,
            "feeMode": fee_mode,
        }

        if len(live_rows) >= 2:
            cheapest = min(live_rows, key=lambda r: r["ask"])
            best_sell = max(live_rows, key=lambda r: r["bid"])
            if best_sell["exchange"] == cheapest["exchange"]:
                others = [r for r in live_rows if r["exchange"] != cheapest["exchange"]]
                if others:
                    best_sell = max(others, key=lambda r: r["bid"])

            min_ask = cheapest["ask"]
            max_bid = best_sell["bid"]
            notional = max(100.0, float(trade_amount))
            units = notional / min_ask if min_ask > 0 else 0.0

            gross_pct = ((max_bid - min_ask) / min_ask) * 100.0 if min_ask > 0 else 0.0
            gross_trade_abs = (max_bid - min_ask) * units

            buy_fee_abs = notional * (cheapest["takerFeePct"] / 100.0)
            sell_fee_abs = (max_bid * units) * (best_sell["takerFeePct"] / 100.0)
            total_fees_abs = buy_fee_abs + sell_fee_abs + net_fee
            total_fees_pct = (total_fees_abs / notional) * 100.0

            net_trade_abs = gross_trade_abs - total_fees_abs
            net_pct = (net_trade_abs / notional) * 100.0

            arb_opp.update(
                {
                    "status": "ACTIVE" if net_trade_abs > 0 else "NONE",
                    "buyExchange": cheapest["exchange"],
                    "buyAsk": min_ask,
                    "sellExchange": best_sell["exchange"],
                    "sellBid": max_bid,
                    "tradeAmount": round(notional, 2),
                    "grossSpreadAbs": round(gross_trade_abs, 2),
                    "grossSpreadPct": round(gross_pct, 4),
                    "totalFeesAbs": round(total_fees_abs, 2),
                    "totalFeesPct": round(total_fees_pct, 4),
                    "networkFeeAbs": round(net_fee, 2),
                    "netProfitAbs": round(net_trade_abs, 2),
                    "netProfitPct": round(net_pct, 4),
                }
            )

            for r in live_rows:
                diff_abs = r["ask"] - min_ask
                diff_pct = (diff_abs / min_ask) * 100.0 if min_ask > 0 else 0.0
                r["diffFromCheapestAbs"] = _round_px(diff_abs)
                r["diffFromCheapestPct"] = round(diff_pct, 4)
                r["isCheapestAsk"] = r["exchange"] == cheapest["exchange"]
                r["isHighestBid"] = r["exchange"] == best_sell["exchange"]

            live_rows.sort(key=lambda r: r["ask"])

        return live_rows, unavailable_rows, arb_opp

    def get_snapshot(
        self, symbol: str = "BTC/EUR", fee_mode: str = "standard", trade_amount: float = 1000.0
    ) -> dict[str, Any]:
        self._touch()
        sym = normalize_symbol(symbol)
        base, quote = sym.split("/")
        quote_sign = "€" if quote == "EUR" else ("C$" if quote == "CAD" else "$")

        live_rows, unavailable_rows, arb_opp = self._compute_pair_core(sym, fee_mode, trade_amount=trade_amount)

        pair_matrix: list[dict[str, Any]] = []
        for b in SUPPORTED_BASES:
            p_sym = f"{b}/{quote}"
            p_live, _, p_opp = self._compute_pair_core(p_sym, fee_mode, trade_amount=trade_amount)
            pair_matrix.append(
                {
                    "symbol": p_sym,
                    "base": b,
                    "quote": quote,
                    "liveCount": len(p_live),
                    "status": p_opp["status"],
                    "grossSpreadPct": p_opp["grossSpreadPct"],
                    "netProfitPct": p_opp["netProfitPct"],
                    "buyExchange": p_opp["buyExchange"],
                    "sellExchange": p_opp["sellExchange"],
                }
            )
        pair_matrix.sort(key=lambda x: (-1 if x["status"] == "ACTIVE" else 0, -x["netProfitPct"] if x["liveCount"] >= 2 else -999))

        ws_live_count = sum(1 for v in self._ws_status.values() if v == "live")
        return {
            "ok": True,
            "micaOnly": True,
            "symbol": sym,
            "base": base,
            "quote": quote,
            "quoteSymbol": quote_sign,
            "feeMode": fee_mode,
            "tradeAmount": round(trade_amount, 2),
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "wsLiveCount": ws_live_count,
            "wsTotalCount": len(self._ws_status),
            "exchanges": live_rows + unavailable_rows,
            "liveCount": len(live_rows),
            "arbitrage_opportunity": arb_opp,
            "pairMatrix": pair_matrix,
        }

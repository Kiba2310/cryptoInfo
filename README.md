# Terminal Alpha — Live Crypto, Macro & MiCA Quantitative Terminal Dashboard

100%-ban élő piaci, on-chain, derivatív, makrogazdasági és EU MiCA tőzsdei adatforrásokra épülő (**0 mock adat**) privát kripto & makró terminal dashboard, beépített **0–100 pontos intézményi portfólió scoring motorral**, **Top 50 Altcoin Screenerrel** és **On-Demand EU MiCA Árbitrázs Scannerrel**.

**Technológiai stack:**
- **Frontend:** React 19, Vite 8, Tailwind CSS v4, Recharts 3, TradingView Lightweight Charts v5, Lucide Icons
- **Backend:** Python 3.12, FastAPI, Uvicorn, HTTPX, WebSockets (`websockets`), Pandas, Requests, SQLite (`backend/terminal_alpha.db`)

---

## 1. Fő nézet — `Terminal` oldal (`src/TerminalDashboard.jsx`)

### Felső navigáció, élő Ticker Tape & Makró/Kripto Piaci Sáv
- **Oldalváltó (`Terminal` | `Portfólió`)**: azonnali váltás a piaci terminál és a 3-füles Portfólió központ között.
- **Valós idejű Binance WebSocket Ticker Tape** (`wss://stream.binance.com:9443/stream`): másodpercenkénti élő árak (`BTC`, `ETH`, `SOL`, `BNB`, `XRP`, `DOGE`, `AVAX`, `LINK`) és 24h %-os változás azonnali zöld/piros villanással (0 API kulcs, 0 CoinGecko kvóta).
- **Globális szűrők**: `All`, `Macro Only`, `Crypto Only`, `High Impact`.
- **Globális `HU | EN` nyelvválasztó** (`localStorage`: `ta_lang_v1`): egy kattintással vált magyar és angol nyelv között az egész alkalmazásban (Terminal + Portfólió + hírek + szakszó-magyarázók).
- **Global & Macro Stats Strip**: élő `Total Mcap`, `24h Vol`, `BTC.D`, `ETH.D`, `ETH/BTC`, `Active Coins`, `BTC Funding`, `S&P 500`, `DXY`, `Gold`, `VIX`, `MSTR`, `COIN` — mindegyiknél interaktív **`(i)` szakszó-magyarázóval**.

### Bal oldalsáv (25%)
- **Market Sentiment (CoinMarketCap Fear & Greed)**: `Napi | Heti (7D) | Havi (30D) | Évi (365D)` nézetváltó, napi összehasonlító (`Tegnap / 7D / 30D / 1Y átl.`) és élő Recharts AreaChart (`Min / Átlag / Max`).
- **Élő Coin Kereső, Watchlist (`★`) & OHLC Gyertyadiagram**:
  - Valós idejű CoinGecko kereső (**21 000+ coin**), csillaggal menthető **`★ Watchlist`** (`localStorage`), plusz `Top` és `Top 10 Stablecoins` gyorsválasztó.
  - **`Vonal | OHLC`** váltó: CoinGecko `24H / 7D / 30D` Recharts görbe vagy natív **TradingView Lightweight Charts** gyertyadiagram (`15m / 1H / 4H / 1D`, Binance Spot Klines).
- **Data Feeds státusz kártya**: az összes adatforrás kapcsolati állapota.

### Fő panel (75%) — 6 dedikált fül & Jobb oldali Élő Új Hírek Rendszer
- **Jobb oldali Élő Új Hírek & Értesítés Napló** (globálisan aktív a `Terminal` és a `Portfólió` oldalon is):
  - Figyeli mind a 4 hírforrást (`Forex Factory`, `𝕏 Whale/Lookonchain/DefiLlama`, `LunarCrush`, `CoinDesk RSS`).
  - Új hír érkezésekor a jobb felső sarokban 18 mp-ig látható értesítési kártya jelenik meg pontos **fül-címkével**, **szerzővel/forrással**, **időponttal** és 1-kattintásos **`Ugrás a hírhez →`** gombbal.
  - A jobb alsó **`Új hírek`** gomb és lenyíló napló megőrzi a munkamenet utolsó 20 riasztását; az érintett füleken `+N` olvasatlan jelvény is megjelenik.
  - Web Audio hangjelzés + böngésző push értesítés + `Teszt` gomb.
- **7 fül:**
  1. `Smart Event Calendar` — Forex Factory (makró) + CoinMarketCal v2 (kripto), devizaszűrők, `Csak közelgők` alapértelmezett, időrendváltó (`↑ Közelgők elöl / ↓ Legkésőbbi elöl`), Jargon Buster + lenyíló specifikációk.
  2. `Forex Factory Hírek` — Python scraper High & Medium eseményei 60 mp-es figyeléssel.
  3. `𝕏 Whale · Lookonchain · DefiLlama` — 3×10 = 30 élő on-chain/bálna poszt SQLite-cache-elt `HU | EN` fordítással.
  4. `LunarCrush` — 15 kripto hír, 15 top social poszt sentimenttel, Top 12 Galaxy Score / AltRank táblázat.
  5. `DeFi · Makró · Futures` (`src/TerminalProPanels.jsx`) — 30D BTC vs. DXY/S&P 500/Gold korreláció, Binance Futures Funding & OI, DeFiLlama 1N/7N/30N Stablecoin Flows & Top 12 Chains TVL.
  6. `CoinDesk` — hivatalos CoinDesk RSS (20 cikk, SQLite-cache-elt HU fordítás).
  7. `TipRanks Hírek` (`backend/news_engine.py`) — szabványos Google News RSS szindikáció (`tipranks.com/news`), 25 legfrissebb kriptó/tech/ETF/makró cikk témacímkékkel és 15 perces SQLite cache-sel.

---

## 2. `Portfólió` oldal — 3 Intézményi Al-fül (100% Forint `Ft` tőkekezelés)

Minden saját tőke-, tárca-, profit-rotációs és kötésméret-érték **szabadon szerkeszthető magyar forint (`Ft`) beviteli mezőben** adható meg (előre megadott preset gombok nélkül, `localStorage`-ban mentve), élő Yahoo Finance **`/api/fx/huf`** (`EUR/HUF`, `USD/HUF`, `CAD/HUF`) átváltással.

### Al-fül 1: `Fő Portfólió (Alpha Motor)` (`src/DynamicPortfolioPage.jsx`, `backend/scoring_engine.py`)
- **0–100 pontos, 5 súlyozott pilléres kvantitatív motor**:
  1. **Trend & Struktúra (30 pt)** — Binance Spot 250D Klines (`BTC`, `ETH`, `SOL`), Pandas `SMA_20/50/200`, `MACD (12,26,9)`, `Bollinger (20,2) + Squeeze`, `ATR (14)`, `RSI (14)` + **Binance Spot ±2% Orderbook Bid/Ask Imbalance**.
  2. **Tőkeáttétel & Derivátumok (20 pt)** — Binance Futures 8h `Funding Rate` + 24h `Open Interest` változás.
  3. **On-Chain Likviditás (20 pt)** — DeFiLlama 1N/7N/30N nettó stablecoin áramlás.
  4. **Makró Környezet (15 pt)** — Yahoo Finance 14N `DXY` trend, `VIX`, `S&P 500`.
  5. **Hangulat & Kontra (15 pt)** — CMC `Fear & Greed`, LunarCrush, CoinDesk RSS kontra-logika.
- **Omnichannel Event & Shock Pajzs (0–100)**: összefésüli a Forex Factory, Macro (`VIX`/`DXY`), CoinMarketCal, CoinDesk, LunarCrush, Whale Alert, Lookonchain és DeFiLlama riasztásait; magas kockázatnál automatikusan visszafogja a **Konfidencia %-ot** és az **Altcoin sáv súlyát**, és listázza az **Aktív Piaci Katalizátorokat**.
- **Binance Spot Orderbook Likviditás (±2% Depth)**: 60 mp-es SQLite cache (`BTCUSDT`, `ETHUSDT`), Bid/Ask USD falak és imbalance sáv.
- **ATR-alapú Végrehajtási Terv**: `BTC`, `ETH`, `SOL` 3-lépcsős DCA beszállók (`40% Spot / 30% -1×ATR / 30% -2×ATR`, **Ft** részletekkel), technikai invalidáció (`Stop-Loss`), `TP1 / TP2` célárak és pontos `R:R` arány.
- **Alpha Score vs. BTC Validációs Grafikon**: `scoring_history` SQLite tábla, automatikus 4 óránkénti + kézi pillanatkép mentés, Recharts Dual-Axis `ComposedChart`.
- **Jelenlegi Tárcám & Élő Rebalance Kalkulátor** (`ta_user_holdings_huf_v1`): szabad `BTC / ETH / SOL / PEPE / USDT (Ft)` mezők, **`Tárcám összege legyen a tőke`** szinkron és pontos forint alapú vételi/eladási műveletek.
- **Adatalapú Indoklás Kártyák — `Szakmai` / `Konyhanyelv` váltógomb**: minden kártyán független kapcsoló a kvantitatív elemzői és a közérthető magyar (valamint angol) megfogalmazás között.

### Al-fül 2: `Top 50 Altcoin Screener & Profit-Rotátor` (`src/AltcoinScreenerPanel.jsx`)
- **Spot-only (0 tőkeáttétel)** szűrés a piaci kapitalizáció szerinti **Top 50 nem-stablecoin** altcoinra (automatikus `$1` peg & wrapped token kiszűréssel).
- **4 kvantitatív szűrő (0–100 Altcoin Alpha Score)**: `ALT/BTC` relatív erő (35 pt), `Vol/Mcap` likviditás (25 pt), párhuzamos Binance Spot `RSI/SMA20/ATR` momentum (25 pt), LunarCrush + DeFiLlama katalizátorok (15 pt).
- **Makró Kapuőr (`Market Regime Gatekeeper`)**: `Medve / Risk-Off` rezsimben vagy `VIX > 30` felett `BLOCKED` státusz + USDT megtartás javaslat (Watchlist móddal).
- **Forint alapú Profit-Rotációs Kalkulátor** (`ta_alt_profit_huf_v1`): szabad `Realizált Profit Visszaforgatása (Ft)` mező → automatikus `55% Large Cap (Top 10–20) / 35% Mid Cap (Top 21–50) / 10% High Beta` szétosztás és 2-lépcsős ATR Spot Limit / SL / TP / `R:R` szintek.

### Al-fül 3: `🇪🇺 MiCA Árbitrázs Scanner` (`src/MicaArbitragePanel.jsx`, `backend/arbitrage_engine.py`)
- **Kizárólag hivatalos EU MiCA (CASP) engedéllyel rendelkező tőzsdék** felügyeleti jelvénnyel:
  - `Kraken` (`MiCA · CBI (IE)`, WS), `OKX` (`MiCA · MFSA (MT)`, WS), `Bybit EU` (`MiCA · FMA (AT)`, WS), `Coinbase` (`MiCA · CSSF (LU)`, WS), `Bitvavo` (`MiCA · AFM (NL)`, WS), `Bitstamp` (`MiCA · CSSF (LU)`, Batch REST), `Bitpanda` (`MiCA · FMA (AT)`, Batch REST), `Crypto.com` (`MiCA · MFSA (MT)`, Batch REST), `eToro` (`MiCA · CySEC (CY)`, zárt broker státusz).
- **Top 12 coin × 4 deviza (`48` pár)**: `BTC`, `ETH`, `SOL`, `XRP`, `BNB`, `DOGE`, `ADA`, `AVAX`, `LINK`, `LTC`, `DOT`, `SUI` × `EUR (MiCA)`, `CAD (C$)`, `USDC`, `USDT`.
- **Ultra-Low Latency & Low-RAM architektúra**:
  - **On-Demand (Lazy) WebSocket életciklus**: indításkor alszik (`0 WS`, `0 MB` extra RAM), csak a fül megnyitásakor ébred fel, **45 mp tétlenség után automatikusan elalszik** (`gc.collect()`).
  - `compression=None` WS-ek, kompakt `tuple` tárolás, `0 SQLite I/O` tickeken, **500 ms SSE push** (`/api/arbitrage/stream`), frontend **Page Visibility Auto-Pause** + izolált `React.memo` komponensek.
- **Mikro-skálázott Recharts BarChart** (`domain={[dataMin - 0.1%, dataMax + 0.1%]}`), **Top 12 Élő Spread Radar**, **Flash Alert Banner (`useRef`)**, szabad **`Kötés (Ft)`** mező (`ta_arb_trade_huf_v1`) élő HUF nyereség/díj kijelzéssel.

---

## 3. Interaktív `(i)` Szakszó-magyarázó Rendszer (`src/GlossaryInfo.jsx`)
- **43 kétnyelvű (`HU | EN`) fogalom** (`position: fixed` pozicionálással, sosem vágódik le) az egész dashboardon: `MCAP`, `VOL24H`, `BTCD`, `ETHD`, `ETHBTC`, `SPX`, `DXY`, `VIX`, `GOLD`, `MSTR`, `COIN`, `FG`, `OHLC`, `TVL`, `STABLEFLOW`, `FUNDING`, `OI`, `GALAXY`, `ALTRANK`, `SOCDOM`, `SMA20/50/200`, `MACD`, `RSI`, `ATR`, `BB_SQUEEZE`, `ALPHA_SCORE`, `CONFIDENCE`, `CORR`, `SHOCK_INDEX`, `ORDERBOOK_IMB`, `DCA_ZONES`, `INVALIDATION`, `RR_RATIO`, `REBALANCE`, `ALT_BTC`, `VOL_MCAP`, `MID_CAP`, `GATEKEEPER`, `ARBITRAGE_SPREAD`, `TOP_OF_BOOK`, `TAKER_FEE`.

---

## 4. Projekt struktúra

| Fájl | Szerep |
| --- | --- |
| `backend/server.py` | FastAPI + SQLite (`backend/terminal_alpha.db`: `feed_cache`, `translations`, `scoring_history`) + háttér-ütemező + SSE stream + éles `dist/` kiszolgálás (`:8000`) |
| `backend/scoring_engine.py` | 0–100 5-pilléres Alpha Motor, Omnichannel Shock Pajzs, Binance ±2% Orderbook, ATR DCA/SL/TP/R:R, Szakmai/Konyhanyelv generátor + Top 50 Altcoin Screener |
| `backend/arbitrage_engine.py` | Szigorúan EU MiCA CASP On-Demand RAM-only Multi-Exchange WebSocket & SSE Árbitrázs Motor (Top 12 × EUR/CAD/USDC/USDT, 45 mp auto-sleep) |
| `backend/news_engine.py` | Szabványos Google News RSS szindikáció (`xml.etree.ElementTree`) a `TipRanks Hírek` fülhöz |
| `backend/requirements.txt` | Python függőségek (`fastapi`, `uvicorn`, `httpx`, `websockets`, `yfinance`, `pandas`, `requests`) |
| `scripts/forexfactory_scraper.py` | Önálló CLI Python scraper Forex Factory High & Medium eseményekhez |
| `src/TerminalDashboard.jsx` | Fő SPA (Navbar, WebSocket Ticker, Makró sáv, Sentiment, Watchlist/OHLC, 6 fül, jobb oldali élő hír-riasztások & napló) |
| `src/TerminalProPanels.jsx` | TradingView Lightweight Charts OHLC + `DeFi · Makró · Futures` fül |
| `src/DynamicPortfolioPage.jsx` | 3-füles Portfólió oldal (Fő Alpha Motor, Radar, Donut, Shock Pajzs, Orderbook, ATR DCA, History grafikon, Forint Tőke & Rebalance) |
| `src/AltcoinScreenerPanel.jsx` | Top 50 Altcoin Screener, Makró Kapuőr & Forint Profit-Rotációs Kalkulátor |
| `src/MicaArbitragePanel.jsx` | Izolált, `React.memo` + SSE + Page Visibility Auto-Pause EU MiCA Árbitrázs UI + Mikro-skálázott BarChart + Top 12 Spread Radar |
| `src/GlossaryInfo.jsx` | 43 kétnyelvű `(i)` szakszó-tooltip komponens |
| `vite.config.js` | Vite dev konfiguráció (`/api` proxy → `127.0.0.1:8000`, `backend/` és `scripts/` kizárva a fájlfigyelésből) |

---

## 5. Backend végpontok & SQLite cache (`backend/server.py`)

| Végpont | Forrás | Frissítés / Cache |
| --- | --- | --- |
| `/api/arbitrage/stream` | EU MiCA 8 élő tőzsde (5 WS + 3 Batch REST) | **SSE élő (500 ms)** · RAM-only · On-Demand (45s sleep) |
| `/api/arbitrage/scanner` | EU MiCA pillanatkép (`?symbol=BTC/EUR&fee_mode=standard&trade_amount=...`) | Azonnali RAM (< 1 ms) |
| `/api/binance/futures` | Binance Futures (`Funding Rate` & `Open Interest`) | **2 perc** (SQLite) |
| `/api/binance/klines` | Binance Spot OHLC gyertyák | **60 mp** (SQLite) |
| `/api/x/feed` | Whale Alert (10) · Lookonchain (10) · DefiLlama (10) | **3 perc** (SQLite) |
| `/api/lunarcrush/intel` | LunarCrush (`News`, `Posts`, `Galaxy Score`) | **5 perc** (SQLite) |
| `/api/coindesk/rss` | CoinDesk Official RSS (20 hír + HU fordítás) | **5 perc** (SQLite) |
| `/api/news/tipranks` | TipRanks Hírek (Google News RSS + HU fordítás) | **15 perc** (SQLite) |
| `/api/portfolio-scoring` | 5-pilléres Alpha Motor + Shock + Orderbook + ATR DCA | **60 mp** (SQLite, `?refresh=1&snapshot=1`) |
| `/api/portfolio-scoring/history` | Alpha Score vs. BTC történet (`scoring_history`) | 4 óránkénti auto-mentés + kézi snapshot |
| `/api/portfolio-scoring/altcoin-screener` | Top 50 nem-stablecoin Altcoin Screener | **10 perc** (SQLite, `?refresh=1`) |
| `/api/coingecko/markets` | CoinGecko Top 85 Markets (`24h,7d,30d`) | **8 perc** (kvóta-optimalizált) |
| `/api/coinmarketcal/events` | CoinMarketCal v2 | **10 perc** |
| `/api/macro/quotes` | Yahoo Finance (`S&P 500`, `DXY`, `Gold`, `VIX`, `MSTR`, `COIN`) | **10 perc** |
| `/api/ff-calendar`, `/api/ff-scraper` | Forex Factory JSON | **15 perc** |
| `/api/defillama/onchain` | DeFiLlama (Top 12 Chains TVL + 1N/7N/30N Stablecoin Flows) | **15 perc** |
| `/api/cmc/fear-greed` | CoinMarketCap Fear & Greed (aktuális) | **15 perc** (kvóta-optimalizált) |
| `/api/coingecko/global` | CoinGecko Global | **20 perc** (kvóta-optimalizált) |
| `/api/fx/huf` | Yahoo Finance (`USDHUF`, `EURHUF`, `CADHUF`) | **30 perc** (SQLite) |
| `/api/macro/correlation` | Yahoo Finance 30D BTC vs. Makró Korreláció | **30 perc** |
| `/api/coingecko/stablecoins`, `/api/cmc/fear-greed/history` | Top 10 Stablecoins & 365D F&G | **60 perc** (kvóta-optimalizált) |
| `/api/health` | SQLite cache kulcsok állapota és kora | Azonnali |

---

## 6. API kulcsok (`.env`) & Futtatás

```env
COINGECKO_API_KEY=...
COINMARKETCAP_API_KEY=...
COINMARKETCAL_API_KEY=...
LUNARCRUSH_API_KEY=...
```
*(A Binance, OKX, Kraken, Bybit EU, Coinbase, Bitvavo, Bitstamp, Bitpanda, Crypto.com, DeFiLlama, Yahoo Finance, CoinDesk RSS, Forex Factory és Whale Alert / Lookonchain feedek **API kulcs nélkül, ingyenesen** működnek.)*

```bash
# 1) Python backend (FastAPI + SQLite + háttér-ütemező + On-Demand MiCA WS)
pip install -r backend/requirements.txt
python backend/server.py          # http://127.0.0.1:8000 (API + éles dist/ build)

# 2) Frontend (fejlesztői mód + éles build)
npm install
npm run dev                       # http://localhost:5173 (Vite dev server, /api -> :8000)
npm run build                     # dist/ -> a Python backend automatikusan kiszolgálja
```

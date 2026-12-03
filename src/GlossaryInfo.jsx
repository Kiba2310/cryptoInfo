import React, { useRef, useState } from "react";
import { Info } from "lucide-react";

const GLOSSARY = {
  MCAP: {
    hu: {
      title: "Total Market Cap (Teljes piaci kapitalizáció)",
      body: "Az összes forgalomban lévő kriptovaluta együttes dollárértéke (árfolyam × forgalomban lévő kínálat). A piac teljes méretét és a tőkebeáramlás irányát mutatja.",
    },
    en: {
      title: "Total Market Cap",
      body: "Combined USD value of all circulating cryptocurrencies (price × circulating supply). Tracks overall market size and capital inflows.",
    },
  },
  VOL24H: {
    hu: {
      title: "24h Volume (24 órás forgalom)",
      body: "Az elmúlt 24 órában világszerte lebonyolított összes kripto kereskedési volumen. A növekvő volumen erősíti a trendek hitelességét; alacsony volumennél gyakoribbak a fals kitörések.",
    },
    en: {
      title: "24h Trading Volume",
      body: "Total USD value traded across crypto markets in the last 24 hours. Rising volume confirms trend conviction; thin volume increases fakeout risk.",
    },
  },
  BTCD: {
    hu: {
      title: "BTC.D (Bitcoin Dominancia)",
      body: "A Bitcoin részesedése a teljes kriptopiac kapitalizációjából (%). Ha a BTC.D emelkedik, a tőke a biztonságosabb Bitcoinba áramlik; ha csökken, az altcoinok felülteljesítenek (Altseason).",
    },
    en: {
      title: "BTC Dominance (BTC.D)",
      body: "Bitcoin's share of total crypto market cap (%). Rising BTC.D signals defensive rotation into BTC; falling BTC.D signals capital rotating into altcoins.",
    },
  },
  ETHD: {
    hu: {
      title: "ETH.D (Ethereum Dominancia)",
      body: "Az Ethereum részesedése a teljes kriptopiacból (%). A DeFi és az altcoin ökoszisztéma relatív erejének fontos indikátora.",
    },
    en: {
      title: "ETH Dominance (ETH.D)",
      body: "Ethereum's share of total crypto market cap (%). A key barometer of DeFi and broader altcoin strength.",
    },
  },
  ETHBTC: {
    hu: {
      title: "ETH/BTC Arány",
      body: "Megmutatja, hány BTC-t ér 1 ETH. Emelkedő ETH/BTC arány általában kockázatvállaló (risk-on) hangulatot és altcoin erőt jelez.",
    },
    en: {
      title: "ETH/BTC Ratio",
      body: "Price of 1 ETH denominated in BTC. A rising ETH/BTC pair typically signals risk-on appetite and altcoin outperformance.",
    },
  },
  SPX: {
    hu: {
      title: "S&P 500 Index",
      body: "Az 500 legnagyobb amerikai tőzsdei vállalat indexe. A kriptopiac közepes-erős pozitív korrelációt mutat vele — ha az S&P 500 esik, a kriptó is gyakran nyomás alá kerül.",
    },
    en: {
      title: "S&P 500 Index",
      body: "Benchmark index of the 500 largest US public companies. Crypto often correlates positively with SPX during macro risk-on/risk-off shifts.",
    },
  },
  DXY: {
    hu: {
      title: "DXY (US Dollár Index)",
      body: "Az amerikai dollár erejét méri 6 fő devizával szemben. Általában fordított korrelációban áll a Bitcoinnal: erősödő DXY = ellenszél a kriptónak; gyengülő DXY = hátszél.",
    },
    en: {
      title: "DXY (US Dollar Index)",
      body: "Measures USD strength against 6 major currencies. Typically inversely correlated with BTC: rising DXY = headwind for crypto; falling DXY = tailwind.",
    },
  },
  VIX: {
    hu: {
      title: "VIX (Volatilitási / Félelem Index)",
      body: "Az amerikai részvénypiac (S&P 500 opciók) várható volatilitását méri. 18 alatt nyugodt (Risk-On), 25 felett feszült, pánik-közeli (Risk-Off) piaci környezetet jelez.",
    },
    en: {
      title: "VIX (CBOE Volatility Index)",
      body: "Measures expected S&P 500 volatility from options pricing. Below 18 = calm Risk-On; above 25 = elevated stress / Risk-Off.",
    },
  },
  GOLD: {
    hu: {
      title: "Arany (Gold Futures)",
      body: "Hagyományos menedékeszköz és infláció-fedezet. A Bitcoin „digitális arany” narratívája miatt a traderek gyakran vetik össze az arany mozgásával.",
    },
    en: {
      title: "Gold Futures",
      body: "Traditional safe-haven and inflation hedge. Frequently compared against Bitcoin's 'digital gold' macro narrative.",
    },
  },
  MSTR: {
    hu: {
      title: "MSTR (Strategy / MicroStrategy)",
      body: "A világ legnagyobb vállalati Bitcoin-tulajdonosa. Részvénye gyakran magas bétájú, tőzsdei BTC-proxyként mozog.",
    },
    en: {
      title: "MSTR (Strategy / MicroStrategy)",
      body: "Largest corporate Bitcoin holder. Often trades as a high-beta equity proxy for Bitcoin.",
    },
  },
  COIN: {
    hu: {
      title: "COIN (Coinbase Global)",
      body: "A legnagyobb amerikai tőzsdén jegyzett kriptotőzsde részvénye. Az intézményi és lakossági kripto-aktivitás részvénypiaci barométere.",
    },
    en: {
      title: "COIN (Coinbase Global)",
      body: "Largest US publicly traded crypto exchange. Acts as an equity barometer for crypto trading volume and sentiment.",
    },
  },
  FG: {
    hu: {
      title: "Fear & Greed Index (0–100)",
      body: "A kriptopiac érzelmi állapotát méri (0 = Extrém félelem, 100 = Extrém mohóság). Kontraindikátorként használják: extrém félelemnél gyakori a lokális alj, extrém mohóságnál a korrekció.",
    },
    en: {
      title: "Fear & Greed Index (0–100)",
      body: "Measures crypto market emotion (0 = Extreme Fear, 100 = Extreme Greed). Used as a contrarian gauge: extreme fear often marks accumulation zones; extreme greed warns of pullbacks.",
    },
  },
  OHLC: {
    hu: {
      title: "OHLC Gyertyadiagram (Open-High-Low-Close)",
      body: "Minden gyertya 4 árat mutat egy adott időegységben: Nyitó (Open), Legmagasabb (High), Legalacsonyabb (Low) és Záró (Close) ár. Zöld = emelkedő, Piros = eső gyertya; a kanócok a likviditási leszúrásokat mutatják.",
    },
    en: {
      title: "OHLC Candlestick Chart",
      body: "Each candle displays Open, High, Low, and Close prices for a time interval. Green = bullish close; Red = bearish close; wicks reveal intraday rejections.",
    },
  },
  TVL: {
    hu: {
      title: "TVL (Total Value Locked)",
      body: "A decentralizált pénzügyi (DeFi) protokollokban és blokkláncokon lekötött kriptoeszközök teljes dollárértéke. A növekvő TVL erősödő ökoszisztéma-bizalmat és tőkebeáramlást jelez.",
    },
    en: {
      title: "TVL (Total Value Locked)",
      body: "Total USD value of crypto assets locked in DeFi protocols on a blockchain. Rising TVL reflects growing capital commitment and ecosystem trust.",
    },
  },
  STABLEFLOW: {
    hu: {
      title: "Stablecoin Flows (Stablecoin tőkeáramlás)",
      body: "A forgalomban lévő stablecoinok (pl. USDT, USDC) nettó növekedése vagy csökkenése. Pozitív áramlás = új pénz (vételi erő) érkezik a kriptopiacra; negatív = tőkekivonás.",
    },
    en: {
      title: "Stablecoin Flows",
      body: "Net minting or redemption of stablecoins (USDT, USDC, etc.). Positive inflows mean fresh dry powder entering crypto; outflows signal capital leaving.",
    },
  },
  FUNDING: {
    hu: {
      title: "Funding Rate (Finanszírozási ráta)",
      body: "A határidős (perpetual futures) piacokon 8 óránként fizetett díj a long és short pozíciók között. Magas pozitív érték (>0.03%) túlzsúfolt longokat és likvidálási veszélyt jelez; negatív érték short-túlsúlyt mutat.",
    },
    en: {
      title: "Perpetual Funding Rate",
      body: "Periodic 8h fee exchanged between longs and shorts on perpetual futures. High positive (>0.03%) signals overcrowded longs & flush risk; negative signals short dominance.",
    },
  },
  OI: {
    hu: {
      title: "Open Interest (Nyitott kötésállomány)",
      body: "Az összes aktív, még le nem zárt határidős (futures) pozíció összértéke dollárban. A gyorsan növekvő OI magas tőkeáttételt és közelgő nagy volatilitást vetít előre.",
    },
    en: {
      title: "Open Interest (OI)",
      body: "Total USD value of all active, unsettled futures contracts. Rapidly rising OI signals building leverage and heightened volatility risk.",
    },
  },
  GALAXY: {
    hu: {
      title: "Galaxy Score™ (LunarCrush, 0–100)",
      body: "Kombinált mutató, amely egy coin árfolyam-teljesítményét, piaci hangulatát, social volumenét és korrelációját méri. 60–70 felett erős piaci + közösségi lendületet jelez.",
    },
    en: {
      title: "Galaxy Score™ (0–100)",
      body: "LunarCrush composite score combining price action, social sentiment, social volume, and market correlation.",
    },
  },
  ALTRANK: {
    hu: {
      title: "AltRank™ (LunarCrush)",
      body: "Relatív rangsor az összes kriptovaluta között árfolyam-teljesítmény és közösségi aktivitás alapján. Minél kisebb a szám (pl. #1, #5), annál erősebb a coin relatív lendülete.",
    },
    en: {
      title: "AltRank™",
      body: "Relative rank across all cryptocurrencies combining price performance vs BTC and social engagement. Lower numbers (#1, #5) indicate stronger momentum.",
    },
  },
  SOCDOM: {
    hu: {
      title: "Social Dominance (%)",
      body: "Megmutatja, hogy az összes kriptós közösségi említés hány százaléka szól erről a coinról. Hirtelen megugrás gyakran narratíva-váltást vagy lokális csúcsot jelez.",
    },
    en: {
      title: "Social Dominance (%)",
      body: "Percentage share of all crypto social discussions mentioning this asset. Sudden spikes often signal narrative catalysts or local euphoria.",
    },
  },
  SMA20: {
    hu: {
      title: "SMA 20 (20 napos mozgóátlag)",
      body: "Az elmúlt 20 nap záróárainak átlaga. A rövid távú trend és dinamikus támasz/ellenállás fő szintje.",
    },
    en: {
      title: "SMA 20 (20-Day Simple Moving Average)",
      body: "Average closing price over the last 20 days. Tracks short-term trend and dynamic support/resistance.",
    },
  },
  SMA50: {
    hu: {
      title: "SMA 50 (50 napos mozgóátlag)",
      body: "Az elmúlt 50 nap záróárainak átlaga. A középtávú trendirány kulcsfontosságú intézményi szintje.",
    },
    en: {
      title: "SMA 50 (50-Day Simple Moving Average)",
      body: "Average closing price over the last 50 days. Key medium-term institutional trend benchmark.",
    },
  },
  SMA200: {
    hu: {
      title: "SMA 200 (200 napos mozgóátlag)",
      body: "A hosszú távú bika- és medvepiac klasszikus vízválasztója. Felette hosszú távú bikapiac, alatta medvepiaci struktúra érvényesül.",
    },
    en: {
      title: "SMA 200 (200-Day Simple Moving Average)",
      body: "Classic long-term bull/bear market dividing line. Above = macro uptrend; below = macro downtrend.",
    },
  },
  MACD: {
    hu: {
      title: "MACD (12, 26, 9)",
      body: "Trendkövető lendület (momentum) indikátor. Ha a MACD vonal a Signal vonal fölé keresztez, bika trendfordulót; ha alá, medve lendületet jelez.",
    },
    en: {
      title: "MACD (12, 26, 9)",
      body: "Moving Average Convergence Divergence momentum indicator. Bullish when MACD crosses above Signal; bearish when below.",
    },
  },
  RSI: {
    hu: {
      title: "RSI (14 napos Relative Strength Index)",
      body: "0–100 közötti momentum oszcillátor. 70 felett túlvett (korrekció veszélye), 30 alatt túladott (potenciális felpattanási / beszállási zóna).",
    },
    en: {
      title: "RSI (14-Day Relative Strength Index)",
      body: "0–100 momentum oscillator. Above 70 = overbought (pullback risk); below 30 = oversold (potential bounce/accumulation zone).",
    },
  },
  ATR: {
    hu: {
      title: "ATR (Average True Range · Volatilitás)",
      body: "Az elmúlt 14 nap átlagos napi áringadozása (a teljes ár %-ában). Magas ATR (%) = heves kilengések, rövidebb taktikai időtáv és szűkebb kockázatkezelés szükséges.",
    },
    en: {
      title: "ATR (Average True Range)",
      body: "Average daily price range over 14 days (as % of price). High ATR% means elevated volatility requiring tighter risk control.",
    },
  },
  BB_SQUEEZE: {
    hu: {
      title: "Bollinger Squeeze (Szalagszűkülés)",
      body: "Amikor a Bollinger szalagok extrém szűkre zárulnak, az alacsony volatilitást jelez — ezt szinte mindig hirtelen, nagy irányú kitörés vagy letörés követi.",
    },
    en: {
      title: "Bollinger Band Squeeze",
      body: "Occurs when Bollinger Bands tighten to multi-month lows, signaling compressed volatility that typically precedes an explosive breakout.",
    },
  },
  ALPHA_SCORE: {
    hu: {
      title: "Alpha Score (0–100)",
      body: "5 független adatforrás (Trend 30pt, Derivátumok 20pt, Likviditás 20pt, Makró 15pt, Hangulat 15pt) súlyozott összpontszáma. Minél magasabb, annál kedvezőbb a kockázatvállalási környezet.",
    },
    en: {
      title: "Alpha Score (0–100)",
      body: "Weighted composite score across 5 pillars (Trend 30, Derivatives 20, Liquidity 20, Macro 15, Sentiment 15). Higher scores support larger risk-on allocation.",
    },
  },
  CONFIDENCE: {
    hu: {
      title: "Konfidencia (%)",
      body: "Megmutatja, mennyire értenek egyet az egyes pillérek. Magas (>75%) = minden adatforrás egy irányba mutat; alacsony (<55%) = ellentmondásos szignálok (pl. technikai gyengeség kontra túladott hangulat).",
    },
    en: {
      title: "Model Confidence (%)",
      body: "Measures agreement across all 5 pillars. High (>75%) = strong consensus; low (<55%) = diverging signals across technicals, macro, and sentiment.",
    },
  },
  CORR: {
    hu: {
      title: "Normalizált Korreláció (30D %)",
      body: "Minden eszköz 0%-ról indul a 30 napos időszak elején, így közvetlenül látható, hogy a BTC együtt mozog-e az S&P 500-zal vagy ellentétesen a Dollár Indexszel (DXY).",
    },
    en: {
      title: "Normalized 30D Correlation (%)",
      body: "Rebases all assets to 0% at the start of the 30-day window so you can visually compare BTC's co-movement with DXY, S&P 500, and Gold.",
    },
  },
  SHOCK_INDEX: {
    hu: {
      title: "Event & Shock Kockázati Index (0–100)",
      body: "Összefésüli a Forex Factory (FOMC/CPI/NFP), CoinMarketCal, CoinDesk RSS, LunarCrush, Whale Alert, Lookonchain, DeFiLlama és VIX/DXY élő riasztásait. Magas érték (>60) automatikusan visszafogja a konfidenciát és az altcoin kitettséget.",
    },
    en: {
      title: "Event & Shock Risk Index (0–100)",
      body: "Fuses live signals from Forex Factory, CoinMarketCal, CoinDesk RSS, LunarCrush, Whale Alert, Lookonchain, DeFiLlama, and VIX/DXY. Elevated shock risk automatically reduces confidence and altcoin exposure.",
    },
  },
  ORDERBOOK_IMB: {
    hu: {
      title: "Orderbook Bid/Ask Imbalance (±2%)",
      body: "A Binance spot ajánlati könyvében az aktuális ár ±2%-os sávjában lévő vételi (Bid) és eladási (Ask) megbízások USD összértékének aránya. Erős vételi fal (>+30%) támaszt, erős eladási fal rövid távú ellenállást jelez.",
    },
    en: {
      title: "Orderbook Bid/Ask Imbalance (±2%)",
      body: "Ratio of USD bid walls vs ask walls within ±2% of mid-price on Binance Spot orderbook. Strong bid imbalance (>+30%) signals dip support; heavy ask walls signal overhead resistance.",
    },
  },
  DCA_ZONES: {
    hu: {
      title: "3-Lépcsős ATR DCA Limit Zónák",
      body: "A tőkét nem egyetlen áron, hanem 3 részletben (40% piaci, 30% -1×ATR, 30% -2×ATR) osztja szét a napi volatilitás alapján, csökkentve a rossz időzítés kockázatát.",
    },
    en: {
      title: "3-Step ATR DCA Limit Zones",
      body: "Splits entry capital across 3 tranches (40% spot, 30% at -1×ATR, 30% at -2×ATR) calibrated to daily volatility to improve average entry price.",
    },
  },
  INVALIDATION: {
    hu: {
      title: "Technikai Invalidáció (Stop-Loss)",
      body: "Az alsó Bollinger szalag és 1.5×ATR alapján számolt árfolyamszint, amely alatt az adott technikai felállás érvénytelenné válik.",
    },
    en: {
      title: "Technical Invalidation (Stop-Loss)",
      body: "Price threshold derived from the lower Bollinger Band minus 1.5×ATR, below which the current technical setup is invalidated.",
    },
  },
  RR_RATIO: {
    hu: {
      title: "Risk / Reward (R:R) Arány",
      body: "A célárig várható nyereség és a stop-loss szintig vállalt kockázat aránya (pl. 1 : 2.5 azt jelenti, hogy 1 egység kockázatra 2.5 egység potenciális hozam jut).",
    },
    en: {
      title: "Risk / Reward (R:R) Ratio",
      body: "Ratio of potential upside to target versus downside to invalidation stop (e.g., 1 : 2.5 means 2.5 units of target gain per 1 unit of risk).",
    },
  },
  REBALANCE: {
    hu: {
      title: "Portfólió Rebalance",
      body: "A jelenlegi egyenleged összevetése a mai Alpha Score célallokációjával: pontosan megmutatja, melyik eszközből hány dollárnyit érdemes venni vagy eladni az egyensúly helyreállításához.",
    },
    en: {
      title: "Portfolio Rebalance",
      body: "Compares your current holdings against today's target Alpha Score allocation and computes exact USD buy/sell actions per asset.",
    },
  },
  ALT_BTC: {
    hu: {
      title: "ALT/BTC Relatív Erő (%)",
      body: "Megmutatja, hány százalékkal teljesített jobban vagy rosszabbul egy altcoin a Bitcoinhoz képest. Csak akkor érdemes altcoinba rotálni, ha nemcsak dollárban, hanem BTC párban is felülteljesít (ALT/BTC > 0%).",
    },
    en: {
      title: "ALT/BTC Relative Strength (%)",
      body: "Measures how much an altcoin outperformed or underperformed Bitcoin over the same window. Positive ALT/BTC (> 0%) signals genuine relative leadership.",
    },
  },
  VOL_MCAP: {
    hu: {
      title: "Vol / Mcap Likviditási Arány (%)",
      body: "A 24 órás kereskedési forgalom és a teljes piaci kapitalizáció aránya. 8% felett élénk intézményi/kereskedői likviditást jelez; 2% alatt vékony, nehezen kereskedhető (halott) likviditás.",
    },
    en: {
      title: "Vol / Mcap Liquidity Ratio (%)",
      body: "24h trading volume divided by market cap. Above 8% signals strong active liquidity; below 2% signals thin, illiquid trading conditions.",
    },
  },
  MID_CAP: {
    hu: {
      title: "Large Cap · Mid Cap · High Beta",
      body: "Kockázati sávok piaci méret és szektor alapján: Large Cap (Top 10–20) a stabilabb altcoin gerinc (55%), Mid Cap (Top 21–50) a növekedési motor (35%), High Beta (AI, RWA, Gaming, Meme) a magasabb volatilitású narratíva sáv (10%).",
    },
    en: {
      title: "Large Cap · Mid Cap · High Beta",
      body: "Risk tiers by market cap & sector: Large Cap (Top 10–20, 55%), Mid Cap (Top 21–50 growth engine, 35%), and High Beta narratives (AI/RWA/Gaming/Meme, 10%).",
    },
  },
  GATEKEEPER: {
    hu: {
      title: "Makró Kapuőr (Market Regime Gatekeeper)",
      body: "Összeköti az Altcoin Screenert a fő Alpha Motor Piaci Rezsimjével és a VIX félelemindexszel. Medve / Risk-Off rezsimben vagy VIX > 30 felett BLOCKED jelzést ad, és a realizált profit USDT-ben tartását javasolja.",
    },
    en: {
      title: "Market Regime Gatekeeper",
      body: "Links the Altcoin Screener to the main Alpha Engine regime and VIX. When in Bear / Risk-Off or VIX > 30, sets gate to BLOCKED and favors holding realized profits in USDT.",
    },
  },
  ARBITRAGE_SPREAD: {
    hu: {
      title: "Bruttó vs. Nettó Árbitrázs Spread",
      body: "A bruttó spread a legdrágább tőzsde vételi ára (Max Bid) és a legolcsóbb tőzsde eladási ára (Min Ask) közötti különbség. A nettó profit ebből levonja mindkét tőzsde Taker díját és a hálózati utalási költséget — csak > 0% esetén aktív lehetőség.",
    },
    en: {
      title: "Gross vs. Net Arbitrage Spread",
      body: "Gross spread is Max Bid minus Min Ask across exchanges. Net profit subtracts both taker fees plus network withdrawal cost — only positive net profit triggers ACTIVE.",
    },
  },
  TOP_OF_BOOK: {
    hu: {
      title: "Top of Book (Bids[0] / Asks[0])",
      body: "Az ajánlati könyv legelső, azonnal végrehajtható vételi (legmagasabb Bid) és eladási (legalacsonyabb Ask) ára. WebSocket streamen ezredmásodperces késleltetéssel érkezik a memóriába.",
    },
    en: {
      title: "Top of Book (Bids[0] / Asks[0])",
      body: "The highest immediate Bid and lowest immediate Ask at the top of an exchange orderbook, streamed directly over WebSockets into RAM.",
    },
  },
  TAKER_FEE: {
    hu: {
      title: "Taker Fee (Azonnali végrehajtási díj)",
      body: "Az a kereskedési jutalék, amelyet akkor fizetsz, ha piaci áron azonnal kiütöd az ajánlati könyvet (vétel az Ask-on, eladás a Bid-en). Árbitrázsnál mindkét lábon (2×) jelentkezik.",
    },
    en: {
      title: "Taker Fee",
      body: "Exchange fee paid when immediately crossing the orderbook (buying Ask, selling Bid). Arbitrage pays this on both legs (2×).",
    },
  },
};

export default function GlossaryInfo({ term, lang = "hu", className = "" }) {
  const entry = GLOSSARY[term];
  const btnRef = useRef(null);
  const [pos, setPos] = useState(null);

  if (!entry) return null;
  const copy = entry[lang === "en" ? "en" : "hu"] || entry.hu;

  const open = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const tipWidth = 276;
    const left = Math.max(12, Math.min(r.left + r.width / 2 - tipWidth / 2, window.innerWidth - tipWidth - 12));
    const showAbove = r.bottom + 150 > window.innerHeight;
    setPos({
      left,
      top: showAbove ? r.top - 8 : r.bottom + 8,
      above: showAbove,
    });
  };

  const close = () => setPos(null);

  return (
    <span
      ref={btnRef}
      tabIndex={0}
      role="button"
      aria-label={copy.title}
      onMouseEnter={open}
      onMouseLeave={close}
      onFocus={open}
      onBlur={close}
      onClick={(e) => {
        e.stopPropagation();
        pos ? close() : open();
      }}
      className={`inline-flex shrink-0 cursor-help items-center justify-center rounded-full text-slate-500 transition-colors hover:text-cyan-300 focus-visible:text-cyan-300 focus-visible:outline-none ${className}`}
    >
      <Info className="h-3 w-3" />
      {pos && (
        <span
          role="tooltip"
          style={{
            position: "fixed",
            left: pos.left,
            top: pos.top,
            width: 276,
            transform: pos.above ? "translateY(-100%)" : "none",
            zIndex: 9999,
          }}
          className="pointer-events-none rounded-xl border border-cyan-400/25 bg-slate-900/98 p-3 text-left font-sans shadow-2xl shadow-black/80"
        >
          <span className="block text-[11px] font-semibold text-cyan-300">{copy.title}</span>
          <span className="mt-1 block text-[11px] font-normal leading-relaxed text-slate-300">{copy.body}</span>
        </span>
      )}
    </span>
  );
}

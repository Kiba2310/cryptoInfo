/**
 * ============================================================================
 *  TERMINAL ALPHA — Live Crypto & Macro Terminal Dashboard
 * ============================================================================
 *  100% live API data (zero mock data). All API keys stay server-side in .env
 *  via vite.config.js cached proxy routes:
 *    - /api/coingecko/markets    -> Ticker Tape, BTC 7D chart, ETH/BTC
 *    - /api/coingecko/global     -> Market Stats Strip (Mcap, 24h Vol, BTC.D, ETH.D)
 *    - /api/cmc/fear-greed       -> Market Sentiment (Fear & Greed Index)
 *    - /api/coinmarketcal/events -> Crypto events in Smart Event Calendar
 *    - /api/ff-calendar          -> Macro events in Smart Event Calendar
 * ============================================================================
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  ExternalLink,
  Flame,
  Gauge,
  Globe,
  Inbox,
  Info,
  Layers,
  Lightbulb,
  Newspaper,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  Volume2,
  X,
} from "lucide-react";
import { CandlestickChart, OnChainMacroTab } from "./TerminalProPanels.jsx";
import DynamicPortfolioPage from "./DynamicPortfolioPage.jsx";
import GlossaryInfo from "./GlossaryInfo.jsx";

/* ============================================================================
 * 1) LIVE API ROUTES & UI CONSTANTS
 * ========================================================================== */
const FF_CALENDAR_URL = "/api/ff-calendar";
const FF_SCRAPER_URL = "/api/ff-scraper";
const X_FEED_URL = "/api/x/feed";
const CG_MARKETS_URL = "/api/coingecko/markets";
const CG_GLOBAL_URL = "/api/coingecko/global";
const CG_STABLECOINS_URL = "/api/coingecko/stablecoins";
const CG_SEARCH_URL = "/api/coingecko/search";
const CG_COIN_CHART_URL = "/api/coingecko/coin-chart";
const CMC_FG_URL = "/api/cmc/fear-greed";
const CMC_FG_HIST_URL = "/api/cmc/fear-greed/history";
const CMCAL_EVENTS_URL = "/api/coinmarketcal/events";
const LUNARCRUSH_URL = "/api/lunarcrush/intel";
const BINANCE_FUTURES_URL = "/api/binance/futures";
const DEFILLAMA_ONCHAIN_URL = "/api/defillama/onchain";
const MACRO_QUOTES_URL = "/api/macro/quotes";
const MACRO_CORR_URL = "/api/macro/correlation";
const COINDESK_RSS_URL = "/api/coindesk/rss";
const TIPRANKS_NEWS_URL = "/api/news/tipranks";

const WATCHLIST_KEY = "ta_watchlist_v1";
const DEFAULT_WATCHLIST = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  { id: "ethereum", symbol: "ETH", name: "Ethereum" },
  { id: "solana", symbol: "SOL", name: "Solana" },
];

const TOP_COIN_PRESETS = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
  { id: "ethereum", symbol: "ETH", name: "Ethereum" },
  { id: "solana", symbol: "SOL", name: "Solana" },
  { id: "binancecoin", symbol: "BNB", name: "BNB" },
  { id: "ripple", symbol: "XRP", name: "XRP" },
  { id: "chainlink", symbol: "LINK", name: "Chainlink" },
];

function buildFfDayUrl(isoDate) {
  if (!isoDate) return "https://www.forexfactory.com/calendar";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "https://www.forexfactory.com/calendar";
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  return `https://www.forexfactory.com/calendar?day=${months[d.getUTCMonth()]}${d.getUTCDate()}.${d.getUTCFullYear()}`;
}

function translateFgLabel(label, lang = "hu") {
  if (lang === "en") return label || "Neutral";
  const k = String(label || "").toLowerCase();
  if (k.includes("extreme fear")) return "Extrém félelem";
  if (k.includes("extreme greed")) return "Extrém mohóság";
  if (k.includes("fear")) return "Félelem";
  if (k.includes("greed")) return "Mohóság";
  if (k.includes("neutral")) return "Semleges";
  return label || "Semleges";
}

/** Forex Factory-style indicator specifications (supports both "hu" and "en"). */
function inferForexFactorySpecs(title, country, lang = "hu") {
  const t = (title || "").toLowerCase();
  const ccy = country || "USD";
  const isUsd = ccy === "USD";
  const en = lang === "en";

  const frequency = /\b(m\/m|monthly)\b/.test(t)
    ? en ? "Released monthly" : "Havonta jelenik meg"
    : /\b(q\/q|quarterly)\b/.test(t)
      ? en ? "Released quarterly" : "Negyedévente jelenik meg"
      : /\b(y\/y|ytd\/y)\b/.test(t)
        ? en ? "Released monthly (YoY)" : "Havonta (éves bázison)"
        : /\b(claims|weekly)\b/.test(t)
          ? en ? "Released weekly" : "Hetente jelenik meg"
          : /\b(speaks|speech|press conference|testifies)\b/.test(t)
            ? en ? "Scheduled event" : "Ütemezett esemény"
            : en ? "Scheduled release" : "Ütemezett közlés";

  if (/\b(cpi|pce|ppi|inflation|price index)\b/.test(t)) {
    return en
      ? {
        measures: `Change in the price of goods and services (${ccy} inflation benchmark).`,
        usualEffect: `'Actual' greater than 'Forecast' is good for ${ccy}.`,
        cryptoEffect: isUsd ? "Hotter print = hawkish Fed / higher yields (Bearish BTC); cooler print = Bullish BTC." : `Moves ${ccy} yields and global FX liquidity.`,
        frequency,
        whyTradersCare: "Consumer & producer prices account for a majority of overall inflation, which directly steers central bank interest-rate decisions.",
      }
      : {
        measures: `A termékek és szolgáltatások árszínvonalának változása (${ccy} inflációs mutató).`,
        usualEffect: `Ha a tényadat magasabb a vártnál, az általában erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: isUsd
          ? "Magasabb adat = szigorúbb Fed / emelkedő hozamok (Medvés a BTC-re); alacsonyabb adat = Bikás a BTC-re."
          : `Mozgatja a(z) ${ccy} kötvényhozamokat és a globális devizapiaci likviditást.`,
        frequency,
        whyTradersCare: "A fogyasztói és termelői árak adják az infláció fő részét, ami közvetlenül meghatározza a jegybanki kamatdöntéseket.",
      };
  }
  if (/\b(retail sales)\b/.test(t)) {
    return en
      ? {
        measures: `Change in the total value of sales at the retail level in ${ccy}.`,
        usualEffect: `'Actual' greater than 'Forecast' is good for ${ccy}.`,
        cryptoEffect: isUsd ? "Stronger spending lifts yields & DXY (mixed/bearish BTC); weak print raises cut bets." : `Key growth signal for ${ccy}.`,
        frequency,
        whyTradersCare: "It's the primary gauge of consumer spending, which accounts for the majority of overall economic activity.",
      }
      : {
        measures: `A kiskereskedelmi forgalom összértékének változása (${ccy}).`,
        usualEffect: `Ha a tényadat magasabb a vártnál, az általában erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: isUsd
          ? "Erősebb fogyasztás = magasabb hozamok és DXY (vegyes/medvés a BTC-re); gyengébb adat = nagyobb kamatvágási esély."
          : `Kulcsfontosságú növekedési indikátor a(z) ${ccy} gazdaságban.`,
        frequency,
        whyTradersCare: "A lakossági fogyasztás elsődleges mérőszáma, amely a teljes gazdasági aktivitás legnagyobb részét adja.",
      };
  }
  if (/\b(unemployment claims|jobless claims)\b/.test(t)) {
    return en
      ? {
        measures: `Number of individuals who filed for unemployment insurance for the first time during the past week (${ccy}).`,
        usualEffect: `'Actual' less than 'Forecast' is good for ${ccy}.`,
        cryptoEffect: isUsd ? "Higher claims = softer labor market -> more Fed cuts priced (Bullish BTC)." : `Timely labor check for ${ccy}.`,
        frequency: "Released weekly (Thursdays)",
        whyTradersCare: "Although generally viewed as a lagging indicator, the number of unemployed people is an important signal of overall economic health.",
      }
      : {
        measures: `Az elmúlt héten első alkalommal munkanélküli segélyért folyamodók száma (${ccy}).`,
        usualEffect: `Ha a tényadat alacsonyabb a vártnál, az erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: isUsd
          ? "Magasabb segélyigénylés = hűlő munkaerőpiac → több beárazott Fed kamatvágás (Bikás a BTC-re)."
          : `Heti friss kép a(z) ${ccy} munkaerőpiac állapotáról.`,
        frequency: "Hetente (csütörtökönként)",
        whyTradersCare: "Bár késleltetett indikátornak tekintik, a munkanélküliek száma fontos jelzés a gazdaság általános egészségéről.",
      };
  }
  if (/\b(non-farm|nonfarm|payroll|employment change|unemployment rate|wage|earnings)\b/.test(t)) {
    const inverse = t.includes("unemployment rate");
    return en
      ? {
        measures: inverse
          ? `Percentage of the total work force that is unemployed and actively seeking employment (${ccy}).`
          : `Change in employment / average wages paid to workers in ${ccy}.`,
        usualEffect: inverse ? `'Actual' less than 'Forecast' is good for ${ccy}.` : `'Actual' greater than 'Forecast' is good for ${ccy}.`,
        cryptoEffect: isUsd ? "Stronger labor/wages = fewer Fed cuts (Bearish BTC); softer print = Bullish BTC." : `Directly impacts ${ccy} rate expectations.`,
        frequency,
        whyTradersCare: "Job creation and wage growth are leading indicators of consumer spending and inflation pressure.",
      }
      : {
        measures: inverse
          ? `A munkanélküliek aránya a teljes aktív munkaerőhöz viszonyítva (${ccy}).`
          : `A foglalkoztatottság vagy az átlagbérek változása (${ccy}).`,
        usualEffect: inverse
          ? `Ha a tényadat alacsonyabb a vártnál, az erősíti a(z) ${ccy} devizát.`
          : `Ha a tényadat magasabb a vártnál, az erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: isUsd
          ? "Erősebb munkaerőpiac/bérek = kevesebb kamatvágás (Medvés a BTC-re); gyengébb adat = Bikás a BTC-re."
          : `Közvetlenül befolyásolja a(z) ${ccy} kamatvárakozásokat.`,
        frequency,
        whyTradersCare: "A munkahelyteremtés és a bérnövekedés a lakossági fogyasztás és az inflációs nyomás legfontosabb előrejelzői.",
      };
  }
  if (/\b(gdp)\b/.test(t)) {
    return en
      ? {
        measures: `Change in the inflation-adjusted value of all goods and services produced by the ${ccy} economy.`,
        usualEffect: `'Actual' greater than 'Forecast' is good for ${ccy}.`,
        cryptoEffect: "Broadest measure of economic activity; sharp misses trigger risk-off moves.",
        frequency: "Released quarterly",
        whyTradersCare: "It's the broadest measure of economic activity and the primary gauge of the economy's health.",
      }
      : {
        measures: `A(z) ${ccy} gazdaság által megtermelt összes termék és szolgáltatás inflációval korrigált értékének változása.`,
        usualEffect: `Ha a tényadat magasabb a vártnál, az erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: "A gazdasági aktivitás legszélesebb mérőszáma; komoly negatív meglepetésnél risk-off eladás indulhat.",
        frequency: "Negyedévente jelenik meg",
        whyTradersCare: "Ez a gazdasági aktivitás legátfogóbb mérőszáma és a gazdaság egészségének elsődleges indikátora.",
      };
  }
  if (/\b(pmi|ism|manufacturing|services|business)\b/.test(t)) {
    return en
      ? {
        measures: `Diffusion index based on surveyed purchasing managers in the ${ccy} sector. Above 50.0 indicates expansion; below indicates contraction.`,
        usualEffect: `'Actual' greater than 'Forecast' is good for ${ccy}.`,
        cryptoEffect: "Leading growth signal; strong beats lift yields, while sub-50 readings spark slowdown fears.",
        frequency,
        whyTradersCare: "Businesses react quickly to market conditions, and purchasing managers hold the most current insight into the company's view of the economy.",
      }
      : {
        measures: `Beszerzési menedzserek felmérésén alapuló diffúziós index (${ccy}). 50,0 felett növekedést, alatta zsugorodást jelez.`,
        usualEffect: `Ha a tényadat magasabb a vártnál, az erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: "Előremutató növekedési jelzés; erős adat emeli a hozamokat, 50 alatti érték lassulási félelmeket kelt.",
        frequency,
        whyTradersCare: "A vállalatok gyorsan reagálnak a piaci változásokra, a beszerzési menedzserek pedig a legfrissebb képpel rendelkeznek.",
      };
  }
  if (/\b(speaks|speech|testifies|press conference|gov|chairman|president)\b/.test(t)) {
    return en
      ? {
        measures: `Public remarks by a senior ${ccy} central bank official or policymaker.`,
        usualEffect: `More hawkish than expected is good for ${ccy}.`,
        cryptoEffect: "Hawkish tone (higher-for-longer rates) = Bearish BTC; dovish tone = Bullish BTC.",
        frequency: "Scheduled event",
        whyTradersCare: "As head or member of the central bank, their comments often drop subtle clues regarding future monetary policy and interest rates.",
      }
      : {
        measures: `Magas rangú ${ccy} jegybanki vezető vagy döntéshozó nyilvános beszéde / nyilatkozata.`,
        usualEffect: `A vártnál szigorúbb (hawkish) hangvétel erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: "Szigorú (hawkish) hangnem = Medvés a BTC-re; laza (dovish) hangnem = Bikás a BTC-re.",
        frequency: "Ütemezett esemény",
        whyTradersCare: "A jegybanki vezetők megjegyzései gyakran utalnak a jövőbeli monetáris politikára és kamatpályára.",
      };
  }
  if (/\b(rate decision|monetary policy|official bank rate|cash rate|fomc)\b/.test(t)) {
    return en
      ? {
        measures: `Central bank interest rate decision and policy statement for ${ccy}.`,
        usualEffect: `'Actual' greater than 'Forecast' (or hawkish statement) is good for ${ccy}.`,
        cryptoEffect: "Rate cuts / dovish guidance inject liquidity expectations (Bullish BTC); hawkish surprises = Bearish BTC.",
        frequency: "8 times per year",
        whyTradersCare: "Short-term interest rates are the paramount factor in currency valuation and global liquidity pricing.",
      }
      : {
        measures: `A(z) ${ccy} jegybank alapkamat-döntése és monetáris politikai közleménye.`,
        usualEffect: `A vártnál magasabb kamat (vagy szigorú közlemény) erősíti a(z) ${ccy} devizát.`,
        cryptoEffect: "Kamatvágás / dovish iránymutatás = likviditás-várakozás nő (Bikás a BTC-re); szigorú meglepetés = Medvés.",
        frequency: "Évente 8 alkalommal",
        whyTradersCare: "A rövid távú kamatok jelentik a devizaértékelés és a globális likviditásárazás legfőbb tényezőjét.",
      };
  }
  return en
    ? {
      measures: `Scheduled ${ccy} macroeconomic indicator reported on Forex Factory.`,
      usualEffect: `'Actual' greater than 'Forecast' is generally good for ${ccy}.`,
      cryptoEffect: "Deviations from consensus forecast can cause short-term FX, yield, and crypto volatility.",
      frequency,
      whyTradersCare: "Traders compare the released figure against consensus forecast to reprice growth and central bank rate expectations.",
    }
    : {
      measures: `Ütemezett ${ccy} makrogazdasági mutató a Forex Factory naptárából.`,
      usualEffect: `Ha a tényadat magasabb a vártnál, az általában pozitív a(z) ${ccy} számára.`,
      cryptoEffect: "A konszenzustól való eltérés rövid távú volatilitást okozhat a deviza-, kötvény- és kriptopiacon.",
      frequency,
      whyTradersCare: "A traderek a megjelenő adatot az előrejelzéssel összevetve árazzák újra a növekedési és kamatvárakozásokat.",
    };
}

const FF_CACHE_KEY = "ta_ff_calendar_cache_v1";
const ALERT_PREFS_KEY = "ta_ff_alert_prefs_v1";
const LANG_PREFS_KEY = "ta_lang_v1";

/** Crisp 2-tone Web Audio chime (no external audio file needed). */
function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [880, 1174.66]; // A5 -> D6
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.16, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.35);
    });
    setTimeout(() => ctx.close().catch(() => { }), 800);
  } catch {
    // ignore audio autoplay restrictions
  }
}

function sendBrowserNotification(title, body) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission === "granted") {
    try {
      new Notification(title, { body, tag: `ff-alert-${Date.now()}` });
    } catch {
      // ignore notification errors
    }
  }
}
const TICKER_SYMBOLS = ["BTC", "ETH", "SOL", "BNB", "XRP", "DOGE", "AVAX", "LINK"];

const FILTERS = [
  { id: "all", label: "All", icon: Layers, active: "bg-cyan-500/15 text-cyan-300 ring-cyan-400/40" },
  { id: "macro", label: "Macro Only", icon: Globe, active: "bg-sky-500/15 text-sky-300 ring-sky-400/40" },
  { id: "crypto", label: "Crypto Only", icon: Coins, active: "bg-violet-500/15 text-violet-300 ring-violet-400/40" },
  { id: "high", label: "High Impact", icon: Flame, active: "bg-amber-500/15 text-amber-300 ring-amber-400/40" },
];

const IMPACT_STYLE = {
  high: { label: "High", cls: "bg-rose-500/10 text-rose-400 ring-rose-500/30", dot: "bg-rose-400 animate-pulse" },
  medium: { label: "Med", cls: "bg-amber-500/10 text-amber-300 ring-amber-500/30", dot: "bg-amber-400" },
  low: { label: "Low", cls: "bg-slate-500/10 text-slate-400 ring-slate-500/30", dot: "bg-slate-400" },
};

const BIAS_TEXT = {
  bullish: "text-emerald-400",
  bearish: "text-rose-400",
  volatile: "text-amber-300",
  neutral: "text-slate-300",
};

const BIAS_DOT = {
  bullish: "bg-emerald-400",
  bearish: "bg-rose-400",
  volatile: "bg-amber-400",
  neutral: "bg-slate-400",
};

const ASSET_STYLE = {
  BTC: { bg: "#F7931A", glyph: "₿" },
  ETH: { bg: "#627EEA", glyph: "Ξ" },
  SOL: { bg: "linear-gradient(135deg,#9945FF 0%,#14F195 100%)", glyph: "◎" },
  BNB: { bg: "#F3BA2F", glyph: "B", fg: "#111827" },
  XRP: { bg: "#1f2937", glyph: "✕" },
  DOGE: { bg: "#C2A633", glyph: "Ð" },
  AVAX: { bg: "#E84142", glyph: "A" },
  LINK: { bg: "#2A5ADA", glyph: "⬡" },
  ARB: { bg: "#213147", glyph: "A", fg: "#28A0F0" },
  SUI: { bg: "#4DA2FF", glyph: "S" },
  STX: { bg: "#5546FF", glyph: "S" },
  POL: { bg: "#8247E5", glyph: "P" },
  MNT: { bg: "#111827", glyph: "M" },
};

const CURRENCY_TO_REGION = {
  USD: "US",
  EUR: "EU",
  GBP: "GB",
  JPY: "JP",
  CNY: "CN",
  CAD: "CA",
  AUD: "AU",
  NZD: "NZ",
};

const REGION_BADGE_COLORS = {
  GB: { bg: "#1d4ed8", fg: "#f8fafc" },
  JP: { bg: "#e2e8f0", fg: "#be123c" },
  CN: { bg: "#b91c1c", fg: "#fde047" },
  CA: { bg: "#dc2626", fg: "#ffffff" },
  AU: { bg: "#1e3a8a", fg: "#93c5fd" },
  NZ: { bg: "#0f172a", fg: "#e2e8f0" },
};

/* ============================================================================
 * 2) HELPERS & NORMALIZERS
 * ========================================================================== */
const applyFilter = (items, filter) =>
  items.filter((item) => {
    if (filter === "macro") return item.category === "macro";
    if (filter === "crypto") return item.category === "crypto";
    if (filter === "high") return item.impact === "high";
    return true;
  });

const fmtTimeUTC = (iso, withSeconds = false) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    timeZone: "UTC",
  });

const fmtDayUTC = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });

const dayKeyUTC = (iso) => new Date(iso).toISOString().slice(0, 10);

const fmtPrice = (p) => {
  if (!Number.isFinite(p)) return "—";
  if (p >= 1000) return p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (p >= 10) return p.toFixed(2);
  if (p >= 0.01) return p.toFixed(4);
  return p.toPrecision(4);
};

const fmtPct = (v, digits = 2) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;

function fmtUsdLarge(n) {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${n.toLocaleString("en-US")}`;
}

function downsampleSeries(prices, targetCount = 42) {
  if (!Array.isArray(prices) || prices.length === 0) return [];
  if (prices.length <= targetCount) return prices;
  const step = (prices.length - 1) / (targetCount - 1);
  return Array.from({ length: targetCount }, (_, i) => prices[Math.round(i * step)]);
}

const formatCountdown = (iso, now) => {
  const diff = new Date(iso).getTime() - now.getTime();
  if (diff <= 0) return null;
  const mins = Math.floor(diff / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `in ${d}d ${h}h`;
  if (h > 0) return `in ${h}h ${m}m`;
  return `in ${m}m`;
};

const groupEventsByDay = (events, sortDir = "asc") => {
  const dir = sortDir === "desc" ? -1 : 1;
  const map = new Map();
  [...events]
    .sort((a, b) => (new Date(a.datetime) - new Date(b.datetime)) * dir)
    .forEach((e) => {
      const key = dayKeyUTC(e.datetime);
      if (!map.has(key)) map.set(key, { key, label: fmtDayUTC(e.datetime), items: [] });
      map.get(key).items.push(e);
    });
  return [...map.values()];
};

function inferMacroJargon(title, country, lang = "hu") {
  const t = (title || "").toLowerCase();
  const isUsd = country === "USD";
  const en = lang === "en";
  const ccy = country || (en ? "Macro" : "Makró");

  if (/\b(cpi|pce|ppi|inflation|price index)\b/.test(t)) {
    return en
      ? {
        summary: `Inflation gauge for ${ccy}. Hotter prints push bond yields higher and delay rate cuts.`,
        scenarios: [
          { condition: "Higher than expected", effect: isUsd ? "Bearish for BTC (hawkish Fed)" : `Bullish ${ccy} / Hawkish`, bias: isUsd ? "bearish" : "volatile" },
          { condition: "Lower than expected", effect: isUsd ? "Bullish for BTC (cuts priced)" : `Dovish ${ccy} / Risk-on`, bias: "bullish" },
        ],
      }
      : {
        summary: `${ccy} inflációs mutató. A vártnál magasabb adat emeli a kötvényhozamokat és késlelteti a kamatvágásokat.`,
        scenarios: [
          { condition: "Magasabb a vártnál", effect: isUsd ? "Medvés a BTC-re (szigorú Fed)" : `Erősödő ${ccy} / Hawkish`, bias: isUsd ? "bearish" : "volatile" },
          { condition: "Alacsonyabb a vártnál", effect: isUsd ? "Bikás a BTC-re (kamatvágás)" : `Gyengülő ${ccy} / Risk-on`, bias: "bullish" },
        ],
      };
  }
  if (/\b(unemployment claims|jobless claims)\b/.test(t)) {
    return en
      ? {
        summary: `Weekly unemployment filings (${ccy}). Rising claims signal a cooling labor market.`,
        scenarios: [
          { condition: "Higher than expected", effect: isUsd ? "Bullish for BTC (more cuts)" : `Bearish ${ccy}`, bias: isUsd ? "bullish" : "neutral" },
          { condition: "Lower than expected", effect: isUsd ? "Bearish for BTC (tight labor)" : `Bullish ${ccy}`, bias: isUsd ? "bearish" : "neutral" },
        ],
      }
      : {
        summary: `Heti munkanélküli segélyigénylések (${ccy}). Az emelkedés hűlő munkaerőpiacra utal.`,
        scenarios: [
          { condition: "Magasabb a vártnál", effect: isUsd ? "Bikás a BTC-re (több vágás)" : `Gyengülő ${ccy}`, bias: isUsd ? "bullish" : "neutral" },
          { condition: "Alacsonyabb a vártnál", effect: isUsd ? "Medvés a BTC-re (feszes piac)" : `Erősödő ${ccy}`, bias: isUsd ? "bearish" : "neutral" },
        ],
      };
  }
  if (/\b(non-farm|nonfarm|payroll|employment change|unemployment rate|wage|earnings)\b/.test(t)) {
    return en
      ? {
        summary: `Labor market release for ${ccy}. Directly reprices central bank rate expectations and DXY.`,
        scenarios: [
          { condition: "Stronger jobs / wages", effect: isUsd ? "Bearish for BTC (higher yields)" : `Bullish ${ccy}`, bias: isUsd ? "bearish" : "volatile" },
          { condition: "Softer labor print", effect: isUsd ? "Bullish for BTC (dovish)" : `Bearish ${ccy}`, bias: "bullish" },
        ],
      }
      : {
        summary: `${ccy} munkaerőpiaci adat. Közvetlenül újraárazza a jegybanki kamatpályát és a DXY-t.`,
        scenarios: [
          { condition: "Erősebb foglalkoztatás / bérek", effect: isUsd ? "Medvés a BTC-re (magasabb hozam)" : `Erősödő ${ccy}`, bias: isUsd ? "bearish" : "volatile" },
          { condition: "Gyengébb munkaerőpiaci adat", effect: isUsd ? "Bikás a BTC-re (dovish)" : `Gyengülő ${ccy}`, bias: "bullish" },
        ],
      };
  }
  if (/\b(fomc|rate decision|monetary policy|official bank rate|cash rate|policy rate)\b/.test(t)) {
    return en
      ? {
        summary: `Central bank policy event for ${ccy}. Forward guidance and tone often move markets more than the headline rate.`,
        scenarios: [
          { condition: "Hawkish tone", effect: "Bearish for BTC & risk assets", bias: "bearish" },
          { condition: "Dovish guidance", effect: "Bullish for BTC & liquidity", bias: "bullish" },
        ],
      }
      : {
        summary: `${ccy} jegybanki kamatdöntés. A közlemény hangvétele sokszor jobban mozgatja a piacot, mint maga a kamatszint.`,
        scenarios: [
          { condition: "Szigorú (hawkish) hangvétel", effect: "Medvés a BTC-re és kockázatos eszközökre", bias: "bearish" },
          { condition: "Laza (dovish) iránymutatás", effect: "Bikás a BTC-re és likviditásra", bias: "bullish" },
        ],
      };
  }
  if (/\b(speaks|speech|testifies|press conference|president|gov|chair)\b/.test(t)) {
    return en
      ? {
        summary: `Policy commentary from ${ccy} officials. Traders watch for shifts in inflation concern or rate-path guidance.`,
        scenarios: [
          { condition: "Hawkish remarks", effect: "Bearish for BTC (risk-off)", bias: "bearish" },
          { condition: "Dovish remarks", effect: "Bullish for BTC (risk-on)", bias: "bullish" },
        ],
      }
      : {
        summary: `${ccy} jegybanki vezető nyilatkozata. A traderek az inflációs és kamatpályával kapcsolatos utalásokat figyelik.`,
        scenarios: [
          { condition: "Szigorú megjegyzések", effect: "Medvés a BTC-re (risk-off)", bias: "bearish" },
          { condition: "Laza megjegyzések", effect: "Bikás a BTC-re (risk-on)", bias: "bullish" },
        ],
      };
  }
  if (/\b(gdp|pmi|ism|retail sales|industrial production|manufacturing|services)\b/.test(t)) {
    return en
      ? {
        summary: `Growth & activity indicator for ${ccy}. Strong beats lift yields; sharp misses spark recession fears.`,
        scenarios: [
          { condition: "Above forecast", effect: `Bullish ${ccy} · Mixed for BTC`, bias: "volatile" },
          { condition: "Below forecast", effect: `Bearish ${ccy} · Growth scare`, bias: "bearish" },
        ],
      }
      : {
        summary: `${ccy} növekedési és aktivitási mutató. Az erős adat emeli a hozamokat, a nagy csalódás recessziós félelmet kelt.`,
        scenarios: [
          { condition: "Előrejelzés felett", effect: `Erősödő ${ccy} · Vegyes a BTC-re`, bias: "volatile" },
          { condition: "Előrejelzés alatt", effect: `Gyengülő ${ccy} · Lassulási félelem`, bias: "bearish" },
        ],
      };
  }
  return en
    ? {
      summary: `Scheduled ${ccy} macroeconomic release from Forex Factory. Surprises vs forecast can trigger short-term volatility.`,
      scenarios: [
        { condition: "Surprise beat", effect: `Bullish ${ccy} · Watch DXY`, bias: "volatile" },
        { condition: "Surprise miss", effect: `Bearish ${ccy} · Yields softer`, bias: "neutral" },
      ],
    }
    : {
      summary: `Ütemezett ${ccy} makrogazdasági közlés a Forex Factory-ról. A várttól való eltérés rövid távú volatilitást okozhat.`,
      scenarios: [
        { condition: "Pozitív meglepetés", effect: `Erősödő ${ccy} · DXY figyelése`, bias: "volatile" },
        { condition: "Negatív meglepetés", effect: `Gyengülő ${ccy} · Hozamcsökkenés`, bias: "neutral" },
      ],
    };
}

function inferCryptoJargon(title, coinName, symbol, lang = "hu") {
  const t = (title || "").toLowerCase();
  const asset = symbol || coinName || "token";
  const en = lang === "en";

  if (/\b(unlock|vesting|cliff)\b/.test(t)) {
    return en
      ? {
        summary: `Scheduled supply unlock for ${coinName || asset}. Large unlocks often add short-term sell pressure.`,
        scenarios: [
          { condition: "Spot selling", effect: `Bearish for ${asset}`, bias: "bearish" },
          { condition: "Restaked / OTC absorbed", effect: "Neutral / relief bounce", bias: "neutral" },
        ],
      }
      : {
        summary: `Ütemezett token-feloldás (${coinName || asset}). A nagyobb feloldások gyakran rövid távú eladói nyomást okoznak.`,
        scenarios: [
          { condition: "Azonnali eladás spoton", effect: `Medvés a(z) ${asset} számára`, bias: "bearish" },
          { condition: "Újra-stake / OTC felszívás", effect: "Semleges / megkönnyebbülési pattanás", bias: "neutral" },
        ],
      };
  }
  if (/\b(upgrade|mainnet|fork|launch|release|v2|v3)\b/.test(t)) {
    return en
      ? {
        summary: `Protocol milestone for ${coinName || asset}. Often sees a "buy the rumor, sell the news" reaction.`,
        scenarios: [
          { condition: "Smooth rollout", effect: `Bullish for ${asset}`, bias: "bullish" },
          { condition: "Delay or profit-taking", effect: `Volatility / pullback (${asset})`, bias: "volatile" },
        ],
      }
      : {
        summary: `Protokoll mérföldkő (${coinName || asset}). Gyakori a "vedd a pletykát, add el a hírt" reakció.`,
        scenarios: [
          { condition: "Zökkenőmentes indulás", effect: `Bikás a(z) ${asset} számára`, bias: "bullish" },
          { condition: "Csúszás vagy profitrealizálás", effect: `Volatilitás / visszahúzás (${asset})`, bias: "volatile" },
        ],
      };
  }
  if (/\b(vote|governance|proposal|mip|sip|eip|bip)\b/.test(t)) {
    return en
      ? {
        summary: `Governance vote for ${coinName || asset}. Tokenomics or fee-switch proposals can reprice the token.`,
        scenarios: [
          { condition: "Value-accrual passes", effect: `Bullish for ${asset}`, bias: "bullish" },
          { condition: "Rejected / uncertainty", effect: "Bearish / wait-and-see", bias: "bearish" },
        ],
      }
      : {
        summary: `Közösségi szavazás (${coinName || asset}). A tokenomikai vagy díjmegosztási javaslatok átárazhatják a tokent.`,
        scenarios: [
          { condition: "Értéknövelő javaslat elfogadva", effect: `Bikás a(z) ${asset} számára`, bias: "bullish" },
          { condition: "Elutasítva / bizonytalanság", effect: "Medvés / kivárás", bias: "bearish" },
        ],
      };
  }
  if (/\b(staking|incentive|airdrop|claim|reward|burn)\b/.test(t)) {
    return en
      ? {
        summary: `Supply or yield catalyst for ${coinName || asset}. Affects circulating float and short-term flows.`,
        scenarios: [
          { condition: "Higher lockups / burn", effect: `Bullish for ${asset} (lower float)`, bias: "bullish" },
          { condition: "Airdrop / reward selling", effect: "Short-term sell pressure", bias: "bearish" },
        ],
      }
      : {
        summary: `Kínálati vagy hozam-katalizátor (${coinName || asset}). Hatással van a forgalomban lévő mennyiségre.`,
        scenarios: [
          { condition: "Nagyobb lekötés / égetés", effect: `Bikás a(z) ${asset} számára (kisebb kínálat)`, bias: "bullish" },
          { condition: "Airdrop / jutalom eladása", effect: "Rövid távú eladói nyomás", bias: "bearish" },
        ],
      };
  }
  return en
    ? {
      summary: `Scheduled crypto catalyst for ${coinName || asset} sourced live from CoinMarketCal.`,
      scenarios: [
        { condition: "Strong execution", effect: `Bullish for ${asset}`, bias: "bullish" },
        { condition: "Sell-the-news", effect: "Short-term volatility", bias: "volatile" },
      ],
    }
    : {
      summary: `Ütemezett kripto esemény (${coinName || asset}) élőben a CoinMarketCal-ról.`,
      scenarios: [
        { condition: "Sikeres megvalósítás", effect: `Bikás a(z) ${asset} számára`, bias: "bullish" },
        { condition: "Hírre történő eladás", effect: "Rövid távú volatilitás", bias: "volatile" },
      ],
    };
}

function normalizeForexFactoryEvent(raw, idx, now) {
  const country = (raw.country || "USD").toUpperCase();
  const rawImpact = (raw.impact || "Low").toLowerCase();
  const impact = rawImpact === "high" ? "high" : rawImpact === "medium" ? "medium" : "low";
  const dt = new Date(raw.date);
  const status = !Number.isNaN(dt.getTime()) && dt.getTime() <= now.getTime() ? "released" : "upcoming";

  return {
    id: `ff-${idx}-${country}-${raw.date}`,
    datetime: raw.date,
    title: raw.title,
    source: `Forex Factory · ${country}`,
    category: "macro",
    region: CURRENCY_TO_REGION[country] ?? country,
    currency: country,
    asset: null,
    impact,
    status,
    previous: raw.previous?.trim() ? raw.previous.trim() : null,
    forecast: raw.forecast?.trim() ? raw.forecast.trim() : null,
    actual: null,
    jargon: inferMacroJargon(raw.title, country),
    externalUrl: null,
  };
}

function normalizeCoinMarketCalEvent(raw, now) {
  const coin = raw.coins?.[0];
  const symbol = (coin?.symbol || "CRYPTO").toUpperCase();
  const coinName = coin?.name || symbol;
  const startDt = raw.date ? new Date(raw.date) : null;
  const endDt = raw.dateEnd ? new Date(raw.dateEnd) : null;
  // Ha egy több hetes/hónapos kampány már elkezdődött, de a záródátuma (dateEnd) a jövőben van,
  // a jövőbeli záródátumnál jelenítjük meg "upcoming"-ként, ne régi szeptemberi/októberi sorokként!
  const isOngoing =
    startDt && !Number.isNaN(startDt.getTime()) && startDt.getTime() <= now.getTime() &&
    endDt && !Number.isNaN(endDt.getTime()) && endDt.getTime() > now.getTime();
  const dtStr = isOngoing ? raw.dateEnd : (raw.date || raw.dateEnd || now.toISOString());
  const dt = new Date(dtStr);
  const status = !Number.isNaN(dt.getTime()) && dt.getTime() <= now.getTime() ? "released" : "upcoming";
  const score = typeof raw.impact === "number" ? raw.impact : null;
  const impact = score != null ? (score >= 7 ? "high" : score >= 4 ? "medium" : "low") : "medium";

  return {
    id: `cmcal-${raw.id}`,
    datetime: dtStr,
    title: `${symbol}: ${raw.title}${isOngoing ? " (Ends)" : ""}`,
    source: `CoinMarketCal${raw.displayedDate ? ` · ${raw.displayedDate}` : ""}`,
    category: "crypto",
    region: null,
    currency: null,
    asset: symbol,
    impact,
    status,
    previous: null,
    forecast: null,
    actual: null,
    jargon: inferCryptoJargon(raw.title, coinName, symbol),
    externalUrl: raw.url || null,
  };
}

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/* ============================================================================
 * 3) ROOT COMPONENT
 * ========================================================================== */
export default function TerminalDashboard() {
  const [page, setPage] = useState("terminal"); // "terminal" | "portfolio"
  const [filter, setFilter] = useState("all");
  const [activeTab, setActiveTab] = useState("calendar"); // "calendar" | "ff-news" | "x-feed" | "lunarcrush"
  const [expandedEventId, setExpandedEventId] = useState(null);
  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem(LANG_PREFS_KEY);
      if (saved === "en" || saved === "hu") return saved;
    } catch {
      // ignore
    }
    return "hu";
  });
  useEffect(() => {
    try {
      localStorage.setItem(LANG_PREFS_KEY, lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const [tickers, setTickers] = useState([]);
  const [btcChart, setBtcChart] = useState(null);
  const [globalStats, setGlobalStats] = useState([]);
  const [sentiment, setSentiment] = useState(null);
  const [sentimentHistory, setSentimentHistory] = useState([]);
  const [lunarCrush, setLunarCrush] = useState({ status: "loading", ok: false, fetchedAt: null, news: [], posts: [], coins: [] });
  const [coinDesk, setCoinDesk] = useState({ status: "loading", ok: false, fetchedAt: null, items: [] });
  const [tipRanks, setTipRanks] = useState({ status: "loading", ok: false, fetchedAt: null, items: [] });
  const [macroQuotes, setMacroQuotes] = useState({ status: "loading", items: [] });
  const [macroCorr, setMacroCorr] = useState({ status: "loading", points: [] });
  const [binanceFutures, setBinanceFutures] = useState({ status: "loading", items: [] });
  const [defillamaOnchain, setDefillamaOnchain] = useState({
    status: "loading",
    chains: [],
    stablecoins: [],
    totalStableMcap: 0,
    totalStable7dDelta: 0,
  });
  const [macroEvents, setMacroEvents] = useState([]);
  const [cryptoEvents, setCryptoEvents] = useState([]);

  // Dedicated Forex Factory High & Medium Scraper state
  const [ffScraper, setFfScraper] = useState({ status: "loading", engine: null, fetchedAt: null, events: [] });
  const seenFfKeysRef = useRef(null);

  // Dedicated X (@whale_alert & @lookonchain) feed state
  const [xFeed, setXFeed] = useState({ status: "loading", ok: false, httpStatus: null, reason: null, message: "", fetchedAt: null, posts: [] });
  const seenXIdsRef = useRef(null);
  const seenCoinDeskIdsRef = useRef(null);
  const seenTipRanksIdsRef = useRef(null);
  const seenLunarIdsRef = useRef(null);

  // Alert preferences (persisted in localStorage)
  const [alertPrefs, setAlertPrefs] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ALERT_PREFS_KEY) || "null");
      if (saved && typeof saved === "object") {
        return { sound: Boolean(saved.sound), notify: Boolean(saved.notify) };
      }
    } catch {
      // ignore
    }
    return { sound: false, notify: false };
  });
  const alertPrefsRef = useRef(alertPrefs);
  useEffect(() => {
    alertPrefsRef.current = alertPrefs;
    try {
      localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(alertPrefs));
    } catch {
      // ignore
    }
  }, [alertPrefs]);

  const [notifPermission, setNotifPermission] = useState(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported"
  );
  const [alertToasts, setAlertToasts] = useState([]);
  const [alertLog, setAlertLog] = useState([]);
  const [alertDrawerOpen, setAlertDrawerOpen] = useState(false);
  const [highlightedAlert, setHighlightedAlert] = useState(null); // { tab, itemId, subTarget, nonce }
  const highlightTimerRef = useRef(null);

  const TAB_META = useMemo(
    () => ({
      "ff-news": { hu: "Forex Factory Hírek", en: "Forex Factory News", color: "amber" },
      "x-feed": { hu: "𝕏 Whale · Lookonchain · DefiLlama", en: "𝕏 Whale · Lookonchain · DefiLlama", color: "cyan" },
      lunarcrush: { hu: "LunarCrush", en: "LunarCrush", color: "emerald" },
      coindesk: { hu: "CoinDesk RSS", en: "CoinDesk RSS", color: "orange" },
      tipranks: { hu: "TipRanks Hírek", en: "TipRanks News", color: "indigo" },
      calendar: { hu: "Smart Event Calendar", en: "Smart Event Calendar", color: "violet" },
    }),
    []
  );

  const triggerAlert = useCallback(
    ({ tab = "ff-news", author = "Forex Factory", headline, detail = "", impact = "High", url = null, itemId = null, subTarget = null }) => {
      const prefs = alertPrefsRef.current;
      const meta = TAB_META[tab] || TAB_META["ff-news"];
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        time: new Date().toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        tab,
        tabLabelHu: meta.hu,
        tabLabelEn: meta.en,
        color: meta.color,
        author,
        headline,
        detail,
        impact,
        url,
        itemId,
        subTarget,
        unread: true,
      };
      if (prefs.sound) playAlertChime();
      if (prefs.notify) {
        sendBrowserNotification(
          `Terminal Alpha · ${meta.hu} (${author})`,
          `${headline}${detail ? ` — ${detail}` : ""}`
        );
      }
      setAlertLog((prev) => [entry, ...prev].slice(0, 20));
      setAlertToasts((prev) => [entry, ...prev].slice(0, 4));
      setTimeout(() => {
        setAlertToasts((prev) => prev.filter((t) => t.id !== entry.id));
      }, 18000);
    },
    [TAB_META]
  );

  const jumpToAlert = useCallback((item) => {
    setPage("terminal");
    if (item.tab) setActiveTab(item.tab);
    setAlertLog((prev) => prev.map((a) => (a.id === item.id || a.tab === item.tab ? { ...a, unread: false } : a)));
    setAlertToasts((prev) => prev.filter((t) => t.id !== item.id));
    setAlertDrawerOpen(false);
    if (item.itemId) {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      setHighlightedAlert({
        tab: item.tab,
        itemId: item.itemId,
        subTarget: item.subTarget || null,
        nonce: Date.now(),
      });
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedAlert(null);
      }, 1100);
    }
  }, []);

  useEffect(() => {
    if (!highlightedAlert?.itemId) return undefined;
    const scrollTarget = () => {
      const nodes = document.querySelectorAll("[data-alert-item-id]");
      for (const el of nodes) {
        if (el.getAttribute("data-alert-item-id") === String(highlightedAlert.itemId)) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          return true;
        }
      }
      return false;
    };
    const t1 = setTimeout(scrollTarget, 90);
    const t2 = setTimeout(scrollTarget, 320);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [highlightedAlert]);

  const unreadByTab = useMemo(() => {
    const counts = {};
    for (const a of alertLog) {
      if (a.unread) counts[a.tab] = (counts[a.tab] || 0) + 1;
    }
    return counts;
  }, [alertLog]);

  const totalUnreadAlerts = useMemo(
    () => alertLog.reduce((sum, a) => sum + (a.unread ? 1 : 0), 0),
    [alertLog]
  );

  const handleSelectTab = useCallback((tabId) => {
    setActiveTab(tabId);
    setAlertLog((prev) => prev.map((a) => (a.tab === tabId ? { ...a, unread: false } : a)));
  }, []);

  const handleToggleSound = (checked) => {
    setAlertPrefs((p) => ({ ...p, sound: checked }));
    if (checked) playAlertChime();
  };

  const handleToggleNotify = async (checked) => {
    if (checked && typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        try {
          const perm = await Notification.requestPermission();
          setNotifPermission(perm);
          if (perm !== "granted") {
            setAlertPrefs((p) => ({ ...p, notify: false }));
            return;
          }
        } catch {
          return;
        }
      } else if (Notification.permission === "denied") {
        setNotifPermission("denied");
        setAlertPrefs((p) => ({ ...p, notify: false }));
        return;
      }
    }
    setAlertPrefs((p) => ({ ...p, notify: checked }));
  };

  const handleTestAlert = () => {
    if (activeTab === "x-feed" && xFeed.posts.length > 0) {
      const p = xFeed.posts[Math.min(1, xFeed.posts.length - 1)];
      triggerAlert({
        tab: "x-feed",
        author: p.authorName ? `${p.authorName} (@${p.username})` : `@${p.username}`,
        headline: (p.textHu || p.text || "").split("\n")[0].slice(0, 120),
        detail: "Teszt értesítés · kattints az Ugrás gombra",
        impact: "High",
        url: p.url || null,
        itemId: p.id,
        subTarget: (p.username || "").toLowerCase(),
      });
      return;
    }
    if (activeTab === "coindesk" && coinDesk.items.length > 0) {
      const c = coinDesk.items[0];
      triggerAlert({
        tab: "coindesk",
        author: c.category ? `CoinDesk · ${c.category}` : "CoinDesk",
        headline: (c.titleHu || c.title || "").slice(0, 120),
        detail: "Teszt értesítés · CoinDesk RSS",
        impact: "Medium",
        url: c.url || null,
        itemId: c.id,
      });
      return;
    }
    if (activeTab === "tipranks" && tipRanks.items.length > 0) {
      const tr = tipRanks.items[0];
      triggerAlert({
        tab: "tipranks",
        author: tr.topic ? `TipRanks · ${tr.topic}` : "TipRanks",
        headline: (tr.titleHu || tr.title || "").slice(0, 120),
        detail: "Teszt értesítés · TipRanks RSS",
        impact: "Medium",
        url: tr.url || null,
        itemId: tr.id,
      });
      return;
    }
    const sample = ffScraper.events[0];
    const headline = sample ? `${sample.country} · ${sample.title}` : "USD · High Impact Forex Factory Alert";
    const detail = sample ? `${sample.datetime_utc}${sample.forecast ? ` · Fcst ${sample.forecast}` : ""}` : "Teszt értesítés";
    const sampleKey = sample ? `${sample.iso_date}|${sample.country}|${sample.title}|${sample.status}` : null;
    triggerAlert({
      tab: "ff-news",
      author: sample ? `Forex Factory (${sample.country})` : "Forex Factory (USD)",
      headline,
      detail,
      impact: sample?.impact || "High",
      itemId: sampleKey,
    });
  };

  const [feeds, setFeeds] = useState({
    cg: "loading",
    cmc: "loading",
    cmcal: "loading",
    ff: "loading",
  });

  // 0) Dedicated Forex Factory High & Medium Python Scraper (/api/ff-scraper)
  const loadFfScraper = useCallback(
    async (signal, forceRefresh = false) => {
      setFfScraper((prev) => ({ ...prev, status: "loading" }));
      try {
        const url = forceRefresh ? `${FF_SCRAPER_URL}?refresh=1` : FF_SCRAPER_URL;
        const res = await fetch(url, { signal, cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const events = Array.isArray(json?.events) ? json.events : [];

        const makeKey = (e) => `${e.iso_date}|${e.country}|${e.title}|${e.status}`;
        const nextKeys = new Set(events.map(makeKey));

        if (seenFfKeysRef.current !== null) {
          const newlyAdded = events.filter((e) => !seenFfKeysRef.current.has(makeKey(e)));
          if (newlyAdded.length > 0) {
            const first = newlyAdded[0];
            triggerAlert({
              tab: "ff-news",
              author: `Forex Factory (${first.country})`,
              headline: `${first.country} · ${first.title}`,
              detail:
                newlyAdded.length > 1
                  ? `+${newlyAdded.length - 1} további hír · ${first.datetime_utc}`
                  : `${first.datetime_utc}${first.forecast ? ` · Fcst ${first.forecast}` : ""}`,
              impact: first.impact,
              itemId: makeKey(first),
            });
          }
        }
        seenFfKeysRef.current = nextKeys;

        setFfScraper({
          status: "live",
          engine: json?.engine || "python",
          fetchedAt: json?.fetchedAt || new Date().toISOString(),
          events,
        });
      } catch (err) {
        if (err?.name === "AbortError") return;
        setFfScraper((prev) => ({ ...prev, status: prev.events.length > 0 ? "live" : "error" }));
      }
    },
    [triggerAlert]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadFfScraper(controller.signal);
    const id = setInterval(() => loadFfScraper(undefined, false), 60000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadFfScraper]);

  // 0b) Dedicated X (@whale_alert & @lookonchain) feed (/api/x/feed)
  const loadXFeed = useCallback(
    async (signal, forceRefresh = false) => {
      setXFeed((prev) => ({ ...prev, status: "loading" }));
      try {
        const url = forceRefresh ? `${X_FEED_URL}?refresh=1` : X_FEED_URL;
        const res = await fetch(url, { signal, cache: "no-store" });
        const json = await res.json();
        const posts = Array.isArray(json?.posts) ? json.posts : [];

        if (json?.ok && posts.length > 0) {
          const nextIds = new Set(posts.map((p) => p.id));
          if (seenXIdsRef.current !== null) {
            const newlyAdded = posts.filter((p) => !seenXIdsRef.current.has(p.id));
            if (newlyAdded.length > 0) {
              const first = newlyAdded[0];
              const authorLabel = first.authorName ? `${first.authorName} (@${first.username})` : `@${first.username}`;
              triggerAlert({
                tab: "x-feed",
                author: authorLabel,
                headline: (first.textHu || first.text || "").split("\n")[0].slice(0, 120),
                detail: newlyAdded.length > 1 ? `+${newlyAdded.length - 1} további új poszt` : first.sourceLabel || "On-Chain / Social",
                impact: "High",
                url: first.url || null,
                itemId: first.id,
                subTarget: (first.username || "").toLowerCase(),
              });
            }
          }
          seenXIdsRef.current = nextIds;
        }

        setXFeed({
          status: json?.ok ? "live" : "error",
          ok: Boolean(json?.ok),
          httpStatus: json?.status ?? res.status,
          reason: json?.reason || null,
          message: json?.message || "",
          fetchedAt: json?.fetchedAt || new Date().toISOString(),
          posts,
        });
      } catch (err) {
        if (err?.name === "AbortError") return;
        setXFeed((prev) => ({ ...prev, status: "error", message: "Nem sikerült elérni az /api/x/feed végpontot." }));
      }
    },
    [triggerAlert]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadXFeed(controller.signal);
    const id = setInterval(() => loadXFeed(undefined, false), 120000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadXFeed]);

  // 1) Forex Factory weekly macro calendar
  const loadForexFactory = useCallback(async (signal, forceRefresh = false) => {
    setFeeds((f) => ({ ...f, ff: "loading" }));
    const applyPayload = (raw) => {
      const now = new Date();
      const mapped = raw
        .filter((e) => e && e.date && (e.impact || "").toLowerCase() !== "holiday")
        .map((e, i) => normalizeForexFactoryEvent(e, i, now));
      setMacroEvents(mapped);
      setFeeds((f) => ({ ...f, ff: "live" }));
    };

    try {
      const url = forceRefresh ? `${FF_CALENDAR_URL}?refresh=1` : FF_CALENDAR_URL;
      const res = await fetch(url, { signal, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json();
      if (!Array.isArray(raw)) throw new Error("Invalid payload");
      try {
        localStorage.setItem(FF_CACHE_KEY, JSON.stringify({ updatedAt: new Date().toISOString(), raw }));
      } catch {
        // ignore storage quota errors
      }
      applyPayload(raw);
    } catch (err) {
      if (err?.name === "AbortError") return;
      try {
        const cached = JSON.parse(localStorage.getItem(FF_CACHE_KEY) || "null");
        if (cached && Array.isArray(cached.raw)) {
          applyPayload(cached.raw);
          return;
        }
      } catch {
        // ignore corrupt cache
      }
      setFeeds((f) => ({ ...f, ff: "error" }));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadForexFactory(controller.signal);
    return () => controller.abort();
  }, [loadForexFactory]);

  // 2) CoinGecko markets (Ticker Tape + BTC 7D chart + ETH/BTC) & global stats
  useEffect(() => {
    let active = true;
    const loadCoinGecko = async () => {
      try {
        const [mRes, gRes] = await Promise.all([fetch(CG_MARKETS_URL), fetch(CG_GLOBAL_URL)]);
        const nextStats = [];

        if (gRes.ok) {
          const gJson = await gRes.json();
          const g = gJson?.data;
          if (active && g) {
            if (g.total_market_cap?.usd) {
              nextStats.push({
                label: "Total Mcap",
                value: fmtUsdLarge(g.total_market_cap.usd),
                change: typeof g.market_cap_change_percentage_24h_usd === "number" ? g.market_cap_change_percentage_24h_usd : null,
              });
            }
            if (g.total_volume?.usd) {
              nextStats.push({ label: "24h Vol", value: fmtUsdLarge(g.total_volume.usd), change: null });
            }
            if (typeof g.market_cap_percentage?.btc === "number") {
              nextStats.push({ label: "BTC.D", value: `${g.market_cap_percentage.btc.toFixed(1)}%`, change: null });
            }
            if (typeof g.market_cap_percentage?.eth === "number") {
              nextStats.push({ label: "ETH.D", value: `${g.market_cap_percentage.eth.toFixed(1)}%`, change: null });
            }
            if (typeof g.active_cryptocurrencies === "number") {
              nextStats.push({ label: "Active Coins", value: g.active_cryptocurrencies.toLocaleString("en-US"), change: null });
            }
          }
        }

        if (mRes.ok) {
          const coins = await mRes.json();
          if (active && Array.isArray(coins) && coins.length > 0) {
            const bySym = new Map(coins.map((c) => [(c.symbol || "").toUpperCase(), c]));
            const nextTickers = TICKER_SYMBOLS.map((sym) => bySym.get(sym))
              .filter(Boolean)
              .map((c) => ({
                symbol: c.symbol.toUpperCase(),
                name: c.name,
                price: c.current_price,
                change24h: c.price_change_percentage_24h ?? 0,
              }));
            setTickers(nextTickers);

            const btc = bySym.get("BTC");
            const eth = bySym.get("ETH");
            if (btc?.current_price && eth?.current_price) {
              nextStats.splice(4, 0, {
                label: "ETH/BTC",
                value: (eth.current_price / btc.current_price).toFixed(5),
                change: (eth.price_change_percentage_24h ?? 0) - (btc.price_change_percentage_24h ?? 0),
              });
            }
            if (btc && Array.isArray(btc.sparkline_in_7d?.price) && btc.sparkline_in_7d.price.length > 1) {
              setBtcChart({
                price: btc.current_price,
                change24h: btc.price_change_percentage_24h ?? 0,
                change7d: btc.price_change_percentage_7d_in_currency ?? 0,
                high24h: btc.high_24h,
                low24h: btc.low_24h,
                series: downsampleSeries(btc.sparkline_in_7d.price, 42).map((price, idx) => ({ idx, price })),
              });
            }
          }
        }

        if (active) {
          if (nextStats.length > 0) setGlobalStats(nextStats);
          setFeeds((f) => ({ ...f, cg: mRes.ok || gRes.ok ? "live" : "error" }));
        }
      } catch {
        if (active) setFeeds((f) => ({ ...f, cg: "error" }));
      }
    };

    loadCoinGecko();
    const id = setInterval(loadCoinGecko, 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  // 3) CoinMarketCap live Fear & Greed Index + 365D history
  useEffect(() => {
    let active = true;
    const loadFearGreed = async () => {
      try {
        const [latestRes, histRes] = await Promise.all([fetch(CMC_FG_URL), fetch(CMC_FG_HIST_URL)]);
        if (histRes.ok) {
          const hJson = await histRes.json();
          if (active && Array.isArray(hJson?.points)) setSentimentHistory(hJson.points);
        }
        if (!latestRes.ok) throw new Error(`HTTP ${latestRes.status}`);
        const json = await latestRes.json();
        const fg = json?.data;
        if (!active || typeof fg?.value !== "number") throw new Error("Invalid payload");
        const v = Math.max(0, Math.min(100, Math.round(fg.value)));
        setSentiment({
          bullish: v,
          bearish: 100 - v,
          fearGreedIndex: v,
          fearGreedLabel: fg.value_classification || "Neutral",
          updatedAt: fg.update_time || null,
        });
        setFeeds((f) => ({ ...f, cmc: "live" }));
      } catch {
        if (active) setFeeds((f) => ({ ...f, cmc: "error" }));
      }
    };

    loadFearGreed();
    const id = setInterval(loadFearGreed, 300000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  // 3b) LunarCrush Crypto Intel (news + social posts + Galaxy Score coins)
  const loadLunarCrush = useCallback(
    async (signal, forceRefresh = false) => {
      setLunarCrush((prev) => ({ ...prev, status: "loading" }));
      try {
        const url = forceRefresh ? `${LUNARCRUSH_URL}?refresh=1` : LUNARCRUSH_URL;
        const res = await fetch(url, { signal, cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const newsList = Array.isArray(json?.news) ? json.news : [];
        const postsList = Array.isArray(json?.posts) ? json.posts : [];

        const allItems = [...newsList, ...postsList].filter((it) => it && it.id);
        if (json?.ok && allItems.length > 0) {
          const nextIds = new Set(allItems.map((it) => it.id));
          if (seenLunarIdsRef.current !== null) {
            const newlyAdded = allItems.filter((it) => !seenLunarIdsRef.current.has(it.id));
            if (newlyAdded.length > 0) {
              const first = newlyAdded[0];
              const isPost = postsList.some((p) => p && p.id === first.id);
              triggerAlert({
                tab: "lunarcrush",
                author: first.creator || first.creatorHandle || "LunarCrush",
                headline: (first.titleHu || first.title || "").slice(0, 120),
                detail: newlyAdded.length > 1 ? `+${newlyAdded.length - 1} további LunarCrush hír` : "LunarCrush Intel",
                impact: "Medium",
                url: first.url || null,
                itemId: first.id,
                subTarget: isPost ? "posts" : "news",
              });
            }
          }
          seenLunarIdsRef.current = nextIds;
        }

        setLunarCrush({
          status: json?.ok ? "live" : "error",
          ok: Boolean(json?.ok),
          fetchedAt: json?.fetchedAt || new Date().toISOString(),
          news: newsList,
          posts: postsList,
          coins: Array.isArray(json?.coins) ? json.coins : [],
        });
      } catch (err) {
        if (err?.name === "AbortError") return;
        setLunarCrush((prev) => ({ ...prev, status: prev.ok ? "live" : "error" }));
      }
    },
    [triggerAlert]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadLunarCrush(controller.signal);
    const id = setInterval(() => loadLunarCrush(undefined, false), 300000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadLunarCrush]);

  // 3c) Pro Macro (Yahoo Finance), Binance Futures Funding/OI, DeFiLlama On-Chain
  const loadProFeeds = useCallback(async (signal, forceRefresh = false) => {
    const q = forceRefresh ? "?refresh=1" : "";
    try {
      const [mqRes, mcRes, bfRes, dlRes] = await Promise.allSettled([
        fetch(`${MACRO_QUOTES_URL}${q}`, { signal }),
        fetch(`${MACRO_CORR_URL}${q}`, { signal }),
        fetch(`${BINANCE_FUTURES_URL}${q}`, { signal }),
        fetch(`${DEFILLAMA_ONCHAIN_URL}${q}`, { signal }),
      ]);

      if (mqRes.status === "fulfilled" && mqRes.value.ok) {
        const j = await mqRes.value.json();
        setMacroQuotes({ status: j?.ok ? "live" : "error", items: Array.isArray(j?.items) ? j.items : [] });
      }
      if (mcRes.status === "fulfilled" && mcRes.value.ok) {
        const j = await mcRes.value.json();
        setMacroCorr({ status: j?.ok ? "live" : "error", points: Array.isArray(j?.points) ? j.points : [] });
      }
      if (bfRes.status === "fulfilled" && bfRes.value.ok) {
        const j = await bfRes.value.json();
        setBinanceFutures({ status: j?.ok ? "live" : "error", items: Array.isArray(j?.items) ? j.items : [] });
      }
      if (dlRes.status === "fulfilled" && dlRes.value.ok) {
        const j = await dlRes.value.json();
        setDefillamaOnchain({
          status: j?.ok ? "live" : "error",
          chains: Array.isArray(j?.chains) ? j.chains : [],
          stablecoins: Array.isArray(j?.stablecoins) ? j.stablecoins : [],
          totalStableMcap: j?.totalStableMcap || 0,
          totalStable7dDelta: j?.totalStable7dDelta || 0,
        });
      }
    } catch {
      // ignore abort
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadProFeeds(controller.signal);
    const id = setInterval(() => loadProFeeds(undefined, false), 180000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadProFeeds]);

  // 3d) CoinDesk Official RSS Feed
  const loadCoinDesk = useCallback(
    async (signal, forceRefresh = false) => {
      setCoinDesk((prev) => ({ ...prev, status: "loading" }));
      try {
        const url = forceRefresh ? `${COINDESK_RSS_URL}?refresh=1` : COINDESK_RSS_URL;
        const res = await fetch(url, { signal, cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const items = Array.isArray(json?.items) ? json.items : [];

        if (json?.ok && items.length > 0) {
          const nextIds = new Set(items.map((it) => it.id));
          if (seenCoinDeskIdsRef.current !== null) {
            const newlyAdded = items.filter((it) => !seenCoinDeskIdsRef.current.has(it.id));
            if (newlyAdded.length > 0) {
              const first = newlyAdded[0];
              triggerAlert({
                tab: "coindesk",
                author: first.category ? `CoinDesk · ${first.category}` : "CoinDesk",
                headline: (first.titleHu || first.title || "").slice(0, 120),
                detail: newlyAdded.length > 1 ? `+${newlyAdded.length - 1} további CoinDesk cikk` : first.pubDate || "CoinDesk RSS",
                impact: "Medium",
                url: first.url || null,
                itemId: first.id,
              });
            }
          }
          seenCoinDeskIdsRef.current = nextIds;
        }

        setCoinDesk({
          status: json?.ok ? "live" : "error",
          ok: Boolean(json?.ok),
          fetchedAt: json?.fetchedAt || new Date().toISOString(),
          items,
        });
      } catch (err) {
        if (err?.name === "AbortError") return;
        setCoinDesk((prev) => ({ ...prev, status: prev.ok ? "live" : "error" }));
      }
    },
    [triggerAlert]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadCoinDesk(controller.signal);
    const id = setInterval(() => loadCoinDesk(undefined, false), 300000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadCoinDesk]);

  // 3e) TipRanks News RSS (via Google News Syndication, 15-min SQLite cache)
  const loadTipRanks = useCallback(
    async (signal, forceRefresh = false) => {
      setTipRanks((prev) => ({ ...prev, status: "loading" }));
      try {
        const url = forceRefresh ? `${TIPRANKS_NEWS_URL}?refresh=1` : TIPRANKS_NEWS_URL;
        const res = await fetch(url, { signal, cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const items = Array.isArray(json?.items) ? json.items : [];

        if (json?.ok && items.length > 0) {
          const nextIds = new Set(items.map((it) => it.id));
          if (seenTipRanksIdsRef.current !== null) {
            const newlyAdded = items.filter((it) => !seenTipRanksIdsRef.current.has(it.id));
            if (newlyAdded.length > 0) {
              const first = newlyAdded[0];
              triggerAlert({
                tab: "tipranks",
                author: first.topic ? `TipRanks · ${first.topic}` : "TipRanks",
                headline: (first.titleHu || first.title || "").slice(0, 120),
                detail: newlyAdded.length > 1 ? `+${newlyAdded.length - 1} további TipRanks cikk` : first.pubDate || "TipRanks RSS",
                impact: "Medium",
                url: first.url || null,
                itemId: first.id,
              });
            }
          }
          seenTipRanksIdsRef.current = nextIds;
        }

        setTipRanks({
          status: json?.ok ? "live" : "error",
          ok: Boolean(json?.ok),
          fetchedAt: json?.fetchedAt || new Date().toISOString(),
          items,
        });
      } catch (err) {
        if (err?.name === "AbortError") return;
        setTipRanks((prev) => ({ ...prev, status: prev.ok ? "live" : "error" }));
      }
    },
    [triggerAlert]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadTipRanks(controller.signal);
    const id = setInterval(() => loadTipRanks(undefined, false), 900000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [loadTipRanks]);

  // 4) CoinMarketCal v2 live crypto events
  const loadCoinMarketCal = useCallback(async (signal, forceRefresh = false) => {
    setFeeds((f) => ({ ...f, cmcal: "loading" }));
    try {
      const url = forceRefresh ? `${CMCAL_EVENTS_URL}?refresh=1` : CMCAL_EVENTS_URL;
      const res = await fetch(url, { signal, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const list = json?.data;
      if (!Array.isArray(list)) throw new Error("Invalid payload");
      const now = new Date();
      setCryptoEvents(list.map((e) => normalizeCoinMarketCalEvent(e, now)));
      setFeeds((f) => ({ ...f, cmcal: "live" }));
    } catch (err) {
      if (err?.name === "AbortError") return;
      setFeeds((f) => ({ ...f, cmcal: "error" }));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadCoinMarketCal(controller.signal);
    return () => controller.abort();
  }, [loadCoinMarketCal]);

  const allEvents = useMemo(() => [...macroEvents, ...cryptoEvents], [macroEvents, cryptoEvents]);
  const filteredEvents = useMemo(() => applyFilter(allEvents, filter), [allEvents, filter]);

  const combinedStats = useMemo(() => {
    const macroItems = (macroQuotes.items || []).map((m) => ({
      label: m.label,
      value: `${m.isUsd ? "$" : ""}${m.price >= 1000 ? m.price.toLocaleString("en-US", { maximumFractionDigits: 1 }) : m.price.toFixed(2)}`,
      change: typeof m.change === "number" ? m.change : null,
    }));
    const btcFut = (binanceFutures.items || []).find((f) => f.symbol === "BTC");
    const fundingStat = btcFut
      ? [{ label: "BTC Funding", value: fmtPct(btcFut.fundingRatePct, 4), change: null }]
      : [];
    return [...globalStats, ...macroItems, ...fundingStat];
  }, [globalStats, macroQuotes.items, binanceFutures.items]);

  const handleRefreshCalendar = () => {
    loadForexFactory(undefined, true);
    loadCoinMarketCal(undefined, true);
  };

  return (
    <div className="ta-root relative min-h-screen bg-slate-950 text-slate-300 antialiased selection:bg-cyan-500/30 selection:text-white">
      <GlobalStyles />
      <BackgroundDecor />

      <div className="relative">
        <Navbar
          tickers={tickers}
          cgStatus={feeds.cg}
          filter={filter}
          onFilterChange={setFilter}
          lang={lang}
          onLangChange={setLang}
          page={page}
          onPageChange={setPage}
        />
        <MarketStatsStrip stats={combinedStats} loading={feeds.cg === "loading" && combinedStats.length === 0} lang={lang} />

        {page === "portfolio" ? (
          <DynamicPortfolioPage onBack={() => setPage("terminal")} lang={lang} />
        ) : (
          <>
            <main className="mx-auto grid max-w-[1800px] grid-cols-1 gap-4 px-3 py-4 sm:px-4 lg:grid-cols-4">
              {/* LEFT SIDEBAR — 25% (Live Market Sentiment + Live Coin/Stablecoin Chart + Live Feed Status) */}
              <div className="order-2 flex min-w-0 flex-col gap-4 lg:order-1 lg:col-span-1">
                <SentimentCard sentiment={sentiment} history={sentimentHistory} status={feeds.cmc} lang={lang} />
                <CoinChartCard initialBtc={btcChart} lang={lang} />
                <FeedStatusCard feeds={feeds} macroCount={macroEvents.length} cryptoCount={cryptoEvents.length} xFeed={xFeed} lunarCrush={lunarCrush} />
              </div>

              {/* MAIN — 75% (Tab switcher: Smart Event Calendar | Forex Factory High & Med) */}
              <div className="relative z-20 order-1 flex min-w-0 flex-col gap-3 lg:order-2 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.07] bg-slate-900/50 p-1.5 backdrop-blur-xl">
                  <div className="flex items-center gap-1.5" role="tablist" aria-label="Main view">
                    <button
                      role="tab"
                      aria-selected={activeTab === "calendar"}
                      onClick={() => handleSelectTab("calendar")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "calendar"
                          ? "bg-violet-500/15 text-violet-200 ring-1 ring-inset ring-violet-400/40 shadow-[0_0_16px_-6px_rgba(167,139,250,0.6)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      <span>Smart Event Calendar</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {filteredEvents.length}
                      </span>
                    </button>

                    <button
                      role="tab"
                      aria-selected={activeTab === "ff-news"}
                      onClick={() => handleSelectTab("ff-news")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "ff-news"
                          ? "bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-400/40 shadow-[0_0_16px_-6px_rgba(251,191,36,0.5)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <Newspaper className="h-3.5 w-3.5" />
                      <span>{lang === "hu" ? "Forex Factory Hírek" : "Forex Factory News"}</span>
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
                        {ffScraper.events.length}
                      </span>
                      {unreadByTab["ff-news"] > 0 && (
                        <span className="rounded-full bg-amber-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                          +{unreadByTab["ff-news"]}
                        </span>
                      )}
                    </button>

                    <button
                      role="tab"
                      aria-selected={activeTab === "x-feed"}
                      onClick={() => handleSelectTab("x-feed")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "x-feed"
                          ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/40 shadow-[0_0_16px_-6px_rgba(34,211,238,0.5)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <span className="font-mono text-xs font-bold leading-none">𝕏</span>
                      <span>Whale · Lookonchain · DefiLlama</span>
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                        {xFeed.ok ? xFeed.posts.length : "3"}
                      </span>
                      {unreadByTab["x-feed"] > 0 && (
                        <span className="rounded-full bg-cyan-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                          +{unreadByTab["x-feed"]}
                        </span>
                      )}
                    </button>

                    <button
                      role="tab"
                      aria-selected={activeTab === "lunarcrush"}
                      onClick={() => handleSelectTab("lunarcrush")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "lunarcrush"
                          ? "bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-400/40 shadow-[0_0_16px_-6px_rgba(52,211,153,0.5)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>LunarCrush</span>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                        {lunarCrush.news.length + lunarCrush.posts.length}
                      </span>
                      {unreadByTab.lunarcrush > 0 && (
                        <span className="rounded-full bg-emerald-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                          +{unreadByTab.lunarcrush}
                        </span>
                      )}
                    </button>

                    <button
                      role="tab"
                      aria-selected={activeTab === "onchain"}
                      onClick={() => handleSelectTab("onchain")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "onchain"
                          ? "bg-sky-500/15 text-sky-200 ring-1 ring-inset ring-sky-400/40 shadow-[0_0_16px_-6px_rgba(56,189,248,0.5)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      <span>{lang === "hu" ? "DeFi · Makró · Futures" : "DeFi · Macro · Futures"}</span>
                    </button>

                    <button
                      role="tab"
                      aria-selected={activeTab === "coindesk"}
                      onClick={() => handleSelectTab("coindesk")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "coindesk"
                          ? "bg-orange-500/15 text-orange-200 ring-1 ring-inset ring-orange-400/40 shadow-[0_0_16px_-6px_rgba(251,146,60,0.5)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <Newspaper className="h-3.5 w-3.5" />
                      <span>CoinDesk</span>
                      <span className="rounded bg-orange-500/15 px-1.5 py-0.5 font-mono text-[10px] text-orange-300">
                        {coinDesk.items.length}
                      </span>
                      {unreadByTab.coindesk > 0 && (
                        <span className="rounded-full bg-orange-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                          +{unreadByTab.coindesk}
                        </span>
                      )}
                    </button>

                    <button
                      role="tab"
                      aria-selected={activeTab === "tipranks"}
                      onClick={() => handleSelectTab("tipranks")}
                      className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${activeTab === "tipranks"
                          ? "bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-400/40 shadow-[0_0_16px_-6px_rgba(129,140,248,0.55)]"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                        }`}
                    >
                      <TrendingUp className="h-3.5 w-3.5" />
                      <span>{lang === "hu" ? "TipRanks Hírek" : "TipRanks News"}</span>
                      <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                        {tipRanks.items.length}
                      </span>
                      {unreadByTab.tipranks > 0 && (
                        <span className="rounded-full bg-indigo-400 px-1.5 py-0.2 font-mono text-[9px] font-bold text-slate-950">
                          +{unreadByTab.tipranks}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Global Alert Checkboxes (always visible & active across tabs) */}
                  <div className="flex flex-wrap items-center gap-3 px-2 text-[11px]">
                    <label className="flex cursor-pointer select-none items-center gap-1.5 text-slate-300 hover:text-white">
                      <input
                        type="checkbox"
                        checked={alertPrefs.sound}
                        onChange={(e) => handleToggleSound(e.target.checked)}
                        className="h-3.5 w-3.5 accent-cyan-400"
                      />
                      <Volume2 className={`h-3.5 w-3.5 ${alertPrefs.sound ? "text-cyan-300" : "text-slate-500"}`} />
                      <span>{lang === "hu" ? "Hangjelzés" : "Sound"}</span>
                    </label>

                    <label
                      className="flex cursor-pointer select-none items-center gap-1.5 text-slate-300 hover:text-white"
                      title={notifPermission === "denied" ? "Notifications blocked in browser" : "Instant desktop notification"}
                    >
                      <input
                        type="checkbox"
                        checked={alertPrefs.notify}
                        onChange={(e) => handleToggleNotify(e.target.checked)}
                        className="h-3.5 w-3.5 accent-amber-400"
                      />
                      <Bell className={`h-3.5 w-3.5 ${alertPrefs.notify ? "text-amber-300" : "text-slate-500"}`} />
                      <span>{lang === "hu" ? "Értesítés" : "Notify"}</span>
                    </label>

                    <button
                      type="button"
                      onClick={handleTestAlert}
                      className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[10px] font-medium text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                    >
                      {lang === "hu" ? "Teszt" : "Test"}
                    </button>
                  </div>
                </div>

                {activeTab === "calendar" ? (
                  <EventCalendar
                    events={filteredEvents}
                    expandedId={expandedEventId}
                    onToggle={(id) => setExpandedEventId((cur) => (cur === id ? null : id))}
                    feeds={feeds}
                    onRefresh={handleRefreshCalendar}
                    lang={lang}
                  />
                ) : activeTab === "ff-news" ? (
                  <ForexFactoryNewsTab
                    scraper={ffScraper}
                    alertPrefs={alertPrefs}
                    notifPermission={notifPermission}
                    onToggleSound={handleToggleSound}
                    onToggleNotify={handleToggleNotify}
                    onTestAlert={handleTestAlert}
                    onRefresh={() => loadFfScraper(undefined, true)}
                    highlightedId={highlightedAlert?.tab === "ff-news" ? highlightedAlert.itemId : null}
                    lang={lang}
                  />
                ) : activeTab === "x-feed" ? (
                  <XFeedTab
                    xFeed={xFeed}
                    onRefresh={() => loadXFeed(undefined, true)}
                    highlightedId={highlightedAlert?.tab === "x-feed" ? highlightedAlert.itemId : null}
                    highlightedAccount={highlightedAlert?.tab === "x-feed" ? highlightedAlert.subTarget : null}
                    lang={lang}
                  />
                ) : activeTab === "lunarcrush" ? (
                  <LunarCrushTab
                    lunarCrush={lunarCrush}
                    onRefresh={() => loadLunarCrush(undefined, true)}
                    highlightedId={highlightedAlert?.tab === "lunarcrush" ? highlightedAlert.itemId : null}
                    highlightedSubTab={highlightedAlert?.tab === "lunarcrush" ? highlightedAlert.subTarget : null}
                    lang={lang}
                  />
                ) : activeTab === "onchain" ? (
                  <OnChainMacroTab
                    defillama={defillamaOnchain}
                    futures={binanceFutures}
                    correlation={macroCorr}
                    onRefresh={() => loadProFeeds(undefined, true)}
                    lang={lang}
                  />
                ) : activeTab === "coindesk" ? (
                  <CoinDeskTab
                    coinDesk={coinDesk}
                    onRefresh={() => loadCoinDesk(undefined, true)}
                    highlightedId={highlightedAlert?.tab === "coindesk" ? highlightedAlert.itemId : null}
                    lang={lang}
                  />
                ) : (
                  <TipRanksTab
                    tipRanks={tipRanks}
                    onRefresh={() => loadTipRanks(undefined, true)}
                    highlightedId={highlightedAlert?.tab === "tipranks" ? highlightedAlert.itemId : null}
                    lang={lang}
                  />
                )}
              </div>
            </main>

            <footer className="mx-auto max-w-[1800px] px-4 pb-6 pt-2 text-[11px] text-slate-600">
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.04] pt-4">
                <span>Terminal Alpha · 100% live feeds: CoinGecko · CoinMarketCap · CoinMarketCal · Forex Factory · DeFiLlama · Binance</span>
                <span className="font-mono">All times UTC</span>
              </div>
            </footer>
          </>
        )}

        {/* RIGHT-SIDE LIVE NEW NEWS ALERTS (Visible across BOTH Terminal & Portfolio pages) */}
        {alertToasts.length > 0 && (
          <div className="fixed right-4 top-28 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2.5">
            {alertToasts.map((item) => {
              const colorCls =
                item.color === "cyan"
                  ? "border-cyan-400/40 text-cyan-300 bg-cyan-500/15"
                  : item.color === "orange"
                    ? "border-orange-400/40 text-orange-300 bg-orange-500/15"
                    : item.color === "emerald"
                      ? "border-emerald-400/40 text-emerald-300 bg-emerald-500/15"
                      : "border-amber-400/40 text-amber-300 bg-amber-500/15";
              const borderCard =
                item.color === "cyan"
                  ? "border-cyan-400/35"
                  : item.color === "orange"
                    ? "border-orange-400/35"
                    : item.color === "emerald"
                      ? "border-emerald-400/35"
                      : "border-amber-400/35";
              return (
                <div
                  key={item.id}
                  className={`ta-fade-in rounded-2xl border ${borderCard} bg-slate-900/95 p-3.5 shadow-2xl shadow-black/80 backdrop-blur-xl`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${colorCls}`}>
                        <Bell className="h-3 w-3" />
                        {lang === "hu" ? item.tabLabelHu : item.tabLabelEn}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">{item.time}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAlertToasts((prev) => prev.filter((t) => t.id !== item.id))}
                      aria-label="Bezárás"
                      className="rounded-lg p-0.5 text-slate-500 hover:bg-white/[0.06] hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-500">{lang === "hu" ? "Közzétette:" : "Posted by:"}</span>
                    <span className="truncate font-semibold text-white">{item.author}</span>
                  </div>

                  <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug text-slate-100">{item.headline}</p>
                  {item.detail && <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">{item.detail}</p>}

                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                    <button
                      type="button"
                      onClick={() => jumpToAlert(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 ring-1 ring-inset ring-cyan-400/30 transition-colors hover:bg-cyan-500/25"
                    >
                      <span>{lang === "hu" ? "Ugrás a hírhez →" : "Go to tab →"}</span>
                    </button>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-cyan-300"
                      >
                        <span>{lang === "hu" ? "Forrás" : "Source"}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* RIGHT-SIDE PERSISTENT LIVE NEWS LOG DOCK & DRAWER */}
        <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
          {alertDrawerOpen && (
            <div className="ta-fade-in w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-white/[0.1] bg-slate-900/98 shadow-2xl shadow-black/80 backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-cyan-300" />
                  <span className="text-xs font-bold text-white">
                    {lang === "hu" ? "Beérkezett új hírek naplója" : "Incoming Live News Log"}
                  </span>
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {alertLog.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {alertLog.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAlertLog([])}
                      className="rounded-lg px-2 py-0.5 text-[10px] text-slate-400 hover:bg-white/[0.06] hover:text-white"
                    >
                      {lang === "hu" ? "Törlés" : "Clear"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAlertDrawerOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {alertLog.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  {lang === "hu"
                    ? "Még nem érkezett új hír a munkamenet indulása óta. Amint csippan az oldal, itt pontosan látod, melyik fülön és ki tette fel."
                    : "No new items since session start. As soon as a new alert chimes, you will see the exact tab and author here."}
                </div>
              ) : (
                <ul className="ta-scroll max-h-80 divide-y divide-white/[0.05] overflow-y-auto">
                  {alertLog.map((item) => (
                    <li
                      key={item.id}
                      onClick={() => jumpToAlert(item)}
                      className={`cursor-pointer px-4 py-3 transition-colors hover:bg-white/[0.04] ${item.unread ? "bg-cyan-500/[0.04]" : ""
                        }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="font-semibold text-cyan-300">
                          {lang === "hu" ? item.tabLabelHu : item.tabLabelEn}
                        </span>
                        <span className="font-mono text-slate-500">{item.time}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold text-amber-200">
                        {lang === "hu" ? "Forrás / Ki tette fel:" : "Posted by:"} {item.author}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-200">{item.headline}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setAlertDrawerOpen((o) => !o)}
            className={`inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-semibold shadow-xl shadow-black/60 backdrop-blur-xl transition-all ${totalUnreadAlerts > 0
                ? "border-cyan-400/45 bg-slate-900/95 text-cyan-200 hover:bg-slate-800"
                : "border-white/[0.1] bg-slate-900/90 text-slate-300 hover:border-white/20 hover:text-white"
              }`}
          >
            <span className="relative flex h-2 w-2">
              {totalUnreadAlerts > 0 && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${totalUnreadAlerts > 0 ? "bg-cyan-400" : "bg-slate-600"}`} />
            </span>
            <Bell className="h-3.5 w-3.5" />
            <span>{lang === "hu" ? "Új hírek" : "Live Alerts"}</span>
            {totalUnreadAlerts > 0 ? (
              <span className="rounded-full bg-cyan-400 px-1.5 py-0.2 font-mono text-[10px] font-bold text-slate-950">
                {totalUnreadAlerts}
              </span>
            ) : alertLog.length > 0 ? (
              <span className="rounded bg-white/[0.08] px-1.5 py-0.2 font-mono text-[10px] text-slate-300">
                {alertLog.length}
              </span>
            ) : null}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4) LAYOUT PRIMITIVES
 * ========================================================================== */
function GlobalStyles() {
  return (
    <style>{`
      .ta-root { font-family: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
      .ta-root .font-mono { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; }
      @keyframes ta-marquee { from { transform: translate3d(0,0,0); } to { transform: translate3d(-50%,0,0); } }
      .ta-marquee { animation: ta-marquee 48s linear infinite; will-change: transform; }
      .ta-marquee:hover { animation-play-state: paused; }
      @keyframes ta-fade-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
      .ta-fade-in { animation: ta-fade-in .35s ease-out both; }
      @keyframes ta-alert-flash {
        0%, 100% { background-color: rgba(251, 191, 36, 0.14); box-shadow: inset 4px 0 0 rgba(251, 191, 36, 0.95), 0 0 22px -6px rgba(251, 191, 36, 0.55); }
        50% { background-color: rgba(34, 211, 238, 0.28); box-shadow: inset 5px 0 0 rgba(34, 211, 238, 1), 0 0 36px -4px rgba(34, 211, 238, 0.75); }
      }
      .ta-alert-flash {
        animation: ta-alert-flash 1s ease-in-out 1;
        outline: 2px solid rgba(251, 191, 36, 0.85);
        outline-offset: -2px;
        border-radius: 10px;
      }
      .ta-scroll { scrollbar-width: thin; scrollbar-color: rgba(148,163,184,.18) transparent; }
      .ta-scroll::-webkit-scrollbar { height: 6px; width: 6px; }
      .ta-scroll::-webkit-scrollbar-thumb { background: rgba(148,163,184,.18); border-radius: 999px; }
      @media (prefers-reduced-motion: reduce) {
        .ta-marquee, .ta-fade-in { animation: none !important; }
      }
    `}</style>
  );
}

function BackgroundDecor() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0"
      style={{
        background:
          "radial-gradient(600px circle at 25% -10%, rgba(34,211,238,0.08), transparent 65%), radial-gradient(520px circle at 90% 0%, rgba(124,58,237,0.08), transparent 60%), radial-gradient(480px circle at 10% 100%, rgba(16,185,129,0.05), transparent 60%)",
      }}
    />
  );
}

function Card({ title, subtitle, icon: Icon, iconClass = "bg-cyan-500/10 text-cyan-300 ring-cyan-500/25", actions, children, className = "" }) {
  return (
    <section
      className={`rounded-2xl border border-white/[0.07] bg-slate-900/80 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset,0_24px_48px_-24px_rgba(0,0,0,0.7)] transition-colors duration-300 hover:border-white/[0.1] ${className}`}
    >
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ${iconClass}`}>
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold tracking-tight text-slate-100">{title}</h2>
            {subtitle && <p className="truncate text-[11px] text-slate-500">{subtitle}</p>}
          </div>
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

function LivePulse({ label = "LIVE", color = "emerald" }) {
  const dot = color === "rose" ? "bg-rose-500" : "bg-emerald-400";
  const text = color === "rose" ? "text-rose-400" : "text-emerald-400";
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.18em] ${text}`}>
      <span className="relative flex h-1.5 w-1.5">
        <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${dot}`} />
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${dot}`} />
      </span>
      {label}
    </span>
  );
}

function EmptyState({ text = "No items match the active filter." }) {
  return (
    <div className="ta-fade-in flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <Inbox className="h-6 w-6 text-slate-600" />
      <p className="text-xs text-slate-500">{text}</p>
    </div>
  );
}

/* ============================================================================
 * 5) BADGES, LOGOS, FLAGS
 * ========================================================================== */
function ImpactBadge({ impact }) {
  const s = IMPACT_STYLE[impact] ?? IMPACT_STYLE.low;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

function CategoryTag({ category }) {
  const isMacro = category === "macro";
  const Icon = isMacro ? Globe : Coins;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${isMacro ? "bg-sky-500/10 text-sky-300" : "bg-violet-500/10 text-violet-300"
        }`}
    >
      <Icon className="h-2.5 w-2.5" />
      {category}
    </span>
  );
}

function AssetLogo({ symbol, size = 20 }) {
  const s = ASSET_STYLE[symbol] ?? { bg: "#334155", glyph: (symbol ?? "?").slice(0, 1) };
  return (
    <span
      className="inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold leading-none ring-1 ring-white/10"
      style={{
        width: size,
        height: size,
        background: s.bg,
        color: s.fg ?? "#fff",
        fontSize: size * (s.glyph.length > 1 ? 0.36 : 0.55),
      }}
    >
      {s.glyph}
    </span>
  );
}

function USFlag() {
  return (
    <svg viewBox="0 0 30 20" className="h-full w-full" aria-label="United States">
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }).map((_, i) => (
        <rect key={i} y={(i * 2 * 20) / 13} width="30" height={20 / 13} fill="#B22234" />
      ))}
      <rect width="12" height={(7 * 20) / 13} fill="#3C3B6E" />
      {[2, 5, 8].map((x) => [2.2, 5.4, 8.6].map((y) => <circle key={`${x}-${y}`} cx={x + 0.5} cy={y - 0.2} r="0.6" fill="#fff" />))}
    </svg>
  );
}

function EUFlag() {
  return (
    <svg viewBox="0 0 30 20" className="h-full w-full" aria-label="European Union">
      <rect width="30" height="20" fill="#003399" />
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (i * Math.PI) / 6;
        return <circle key={i} cx={15 + 6 * Math.sin(a)} cy={10 - 6 * Math.cos(a)} r="0.95" fill="#FFCC00" />;
      })}
    </svg>
  );
}

function EventIcon({ event }) {
  if (event.category !== "macro") {
    return (
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.03] ring-1 ring-white/[0.06]">
        <AssetLogo symbol={event.asset} size={18} />
      </span>
    );
  }

  const r = event.region;
  const badge = REGION_BADGE_COLORS[r] ?? { bg: "#334155", fg: "#e2e8f0" };

  return (
    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.03] ring-1 ring-white/[0.06]">
      {r === "US" || r === "EU" ? (
        <span className="inline-flex h-[13px] w-[20px] overflow-hidden rounded-[2px] shadow ring-1 ring-white/20">
          {r === "EU" ? <EUFlag /> : <USFlag />}
        </span>
      ) : (
        <span
          className="inline-flex h-[15px] min-w-[22px] items-center justify-center rounded-[3px] px-1 font-mono text-[9px] font-bold tracking-tight ring-1 ring-white/15"
          style={{ background: badge.bg, color: badge.fg }}
          title={event.currency || r}
        >
          {r || "FX"}
        </span>
      )}
    </span>
  );
}

/* ============================================================================
 * 6) NAVBAR & LIVE STATS STRIP
 * ========================================================================== */
function Navbar({ tickers, cgStatus, filter, onFilterChange, lang, onLangChange, page, onPageChange }) {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-slate-950/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-4 gap-y-2.5 px-3 py-2.5 sm:px-4">
        {/* Logo + Page Switcher */}
        <div className="order-1 flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => onPageChange("terminal")}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-violet-600 shadow-[0_0_20px_-4px_rgba(34,211,238,0.6)]">
              <Activity className="h-4 w-4 text-slate-950" strokeWidth={2.75} />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight text-white">
                Terminal <span className="bg-gradient-to-r from-cyan-300 to-violet-400 bg-clip-text text-transparent">Alpha</span>
              </div>
              <div className="text-[9px] font-semibold uppercase tracking-[0.25em] text-slate-500">Institutional</div>
            </div>
          </button>

          <nav className="flex items-center gap-1 rounded-xl border border-white/[0.06] bg-slate-900/60 p-1 text-[11px]">
            <button
              type="button"
              onClick={() => onPageChange("terminal")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${page === "terminal" ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/35" : "text-slate-400 hover:text-slate-200"
                }`}
            >
              Terminal
            </button>
            <button
              type="button"
              onClick={() => onPageChange("portfolio")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${page === "portfolio" ? "bg-violet-500/20 text-violet-200 ring-1 ring-inset ring-violet-400/40" : "text-slate-400 hover:text-slate-200"
                }`}
            >
              {lang === "hu" ? "Portfólió" : "Portfolio"}
            </button>
          </nav>
        </div>

        {/* Ticker tape */}
        <div className="order-3 flex w-full min-w-0 items-center gap-3 lg:order-2 lg:w-auto lg:flex-1">
          <span className="hidden h-6 w-px bg-white/10 lg:block" />
          {cgStatus === "live" ? (
            <LivePulse />
          ) : (
            <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
              {cgStatus === "loading" ? "SYNC…" : "OFFLINE"}
            </span>
          )}
          <TickerTape items={tickers} status={cgStatus} />
        </div>

        {/* Filters + HU/EN toggle + clock */}
        <div className="order-2 ml-auto flex min-w-0 items-center gap-2.5 lg:order-3">
          <FilterBar value={filter} onChange={onFilterChange} />
          <div
            role="group"
            aria-label="Language"
            className="flex shrink-0 items-center rounded-xl border border-white/[0.06] bg-slate-900/60 p-1 font-mono text-[11px]"
          >
            {["hu", "en"].map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLangChange(code)}
                className={`rounded-lg px-2 py-1 font-semibold uppercase transition-colors ${lang === code
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-400/40"
                    : "text-slate-400 hover:text-slate-200"
                  }`}
              >
                {code}
              </button>
            ))}
          </div>
          <UtcClock />
        </div>
      </div>
    </header>
  );
}

function TickerTape({ items, status }) {
  const [tickers, setTickers] = useState([]);
  const [wsLive, setWsLive] = useState(false);

  // Seed / fallback from CoinGecko markets
  useEffect(() => {
    if (!items.length) return;
    setTickers((prev) => {
      const prevMap = new Map(prev.map((p) => [p.symbol, p]));
      return items.map((t) => {
        const existing = prevMap.get(t.symbol);
        if (existing && wsLive) return existing;
        const oldPrice = existing?.price;
        const dir = oldPrice == null || oldPrice === t.price ? 0 : t.price > oldPrice ? 1 : -1;
        return { ...t, dir };
      });
    });
  }, [items, wsLive]);

  // Direct Binance Public WebSocket for real-time price updates (0 API key)
  useEffect(() => {
    let ws;
    let reconnectTimer;
    let alive = true;
    const pending = new Map();

    const flushTimer = setInterval(() => {
      if (pending.size === 0) return;
      const updates = new Map(pending);
      pending.clear();
      setTickers((prev) => {
        const base =
          prev.length > 0
            ? prev
            : TICKER_SYMBOLS.map((sym) => ({ symbol: sym, name: sym, price: 0, change24h: 0, dir: 0 }));
        return base.map((t) => {
          const u = updates.get(t.symbol);
          if (!u) return t;
          const dir = t.price ? (u.price > t.price ? 1 : u.price < t.price ? -1 : t.dir) : 0;
          return { ...t, price: u.price, change24h: u.change24h, dir };
        });
      });
    }, 600);

    const connect = () => {
      if (!alive) return;
      const streams = TICKER_SYMBOLS.map((s) => `${s.toLowerCase()}usdt@ticker`).join("/");
      try {
        ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
        ws.onopen = () => {
          if (alive) setWsLive(true);
        };
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            const d = msg?.data;
            if (!d?.s || !d?.c) return;
            const sym = String(d.s).replace(/USDT$/, "");
            const price = parseFloat(d.c);
            const change24h = parseFloat(d.P);
            if (Number.isFinite(price)) {
              pending.set(sym, { price, change24h: Number.isFinite(change24h) ? change24h : 0 });
            }
          } catch {
            // ignore malformed frame
          }
        };
        ws.onclose = () => {
          if (alive) {
            setWsLive(false);
            reconnectTimer = setTimeout(connect, 4000);
          }
        };
        ws.onerror = () => {
          try {
            ws?.close();
          } catch {
            // ignore
          }
        };
      } catch {
        // fallback stays on CoinGecko
      }
    };

    connect();
    return () => {
      alive = false;
      clearInterval(flushTimer);
      clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  if (tickers.length === 0) {
    return (
      <div className="flex-1 truncate font-mono text-[11px] text-slate-500">
        {status === "error" ? "CoinGecko feed unavailable." : "Loading live market prices from CoinGecko…"}
      </div>
    );
  }

  const loop = [...tickers, ...tickers];

  return (
    <div className="relative min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,#000_5%,#000_95%,transparent)]">
      <div className="ta-marquee flex w-max items-center py-1">
        {loop.map((t, i) => {
          const up = t.change24h >= 0;
          return (
            <div key={`${t.symbol}-${i}`} className="flex shrink-0 items-center gap-2 pr-7" aria-hidden={i >= tickers.length}>
              <AssetLogo symbol={t.symbol} size={16} />
              <span className="text-xs font-semibold text-slate-200">{t.symbol}</span>
              <span
                className={`font-mono text-xs transition-colors duration-700 ${t.dir > 0 ? "text-emerald-300" : t.dir < 0 ? "text-rose-300" : "text-slate-300"
                  }`}
              >
                ${fmtPrice(t.price)}
              </span>
              <span className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold ${up ? "text-emerald-400" : "text-rose-400"}`}>
                {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {fmtPct(t.change24h)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FilterBar({ value, onChange }) {
  return (
    <div
      role="tablist"
      aria-label="Filter feed"
      className="ta-scroll flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-slate-900/60 p-1"
    >
      <span className="hidden shrink-0 items-center gap-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 md:flex">
        <SlidersHorizontal className="h-3 w-3" />
        Filter by
      </span>
      {FILTERS.map((f) => {
        const active = value === f.id;
        const Icon = f.icon;
        return (
          <button
            key={f.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(f.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ring-1 ring-inset transition-all duration-200 ${active ? `${f.active} shadow-[0_0_16px_-6px_currentColor]` : "text-slate-400 ring-transparent hover:bg-white/[0.04] hover:text-slate-200"
              }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">{f.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function UtcClock() {
  const now = useNow(1000);
  return (
    <div className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-slate-900/60 px-2.5 py-1.5 xl:flex">
      <Clock className="h-3.5 w-3.5 text-slate-500" />
      <span className="font-mono text-[11px] text-slate-300">{fmtTimeUTC(now.toISOString(), true)}</span>
      <span className="text-[10px] font-semibold text-slate-500">UTC</span>
    </div>
  );
}

const STAT_GLOSSARY_MAP = {
  "Total Mcap": "MCAP",
  "24h Vol": "VOL24H",
  "BTC.D": "BTCD",
  "ETH.D": "ETHD",
  "ETH/BTC": "ETHBTC",
  "S&P 500": "SPX",
  DXY: "DXY",
  Gold: "GOLD",
  VIX: "VIX",
  MSTR: "MSTR",
  COIN: "COIN",
  "BTC Funding": "FUNDING",
};

function MarketStatsStrip({ stats, loading, lang = "hu" }) {
  return (
    <div className="border-b border-white/[0.04] bg-slate-950/40">
      <div className="ta-scroll mx-auto flex max-w-[1800px] items-center gap-6 overflow-x-auto px-3 py-2 sm:px-4">
        {stats.length === 0 ? (
          <span className="font-mono text-[11px] text-slate-500">
            {loading ? "Syncing global crypto metrics from CoinGecko…" : "Global metrics unavailable."}
          </span>
        ) : (
          stats.map((s) => (
            <div key={s.label} className="flex shrink-0 items-center gap-1.5 text-[11px]">
              <span className="uppercase tracking-wider text-slate-500">{s.label}</span>
              {STAT_GLOSSARY_MAP[s.label] && <GlossaryInfo term={STAT_GLOSSARY_MAP[s.label]} lang={lang} />}
              <span className="font-mono text-slate-200">{s.value}</span>
              {s.change != null && (
                <span className={`font-mono ${s.change >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{fmtPct(s.change)}</span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 7) LEFT SIDEBAR — Live Market Sentiment (CMC), Live BTC 7D Chart (CG), Feeds
 * ========================================================================== */
function SentimentCard({ sentiment, history = [], status, lang = "hu" }) {
  const en = lang === "en";
  const rawId = useId();
  const gradId = `fg-grad-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const [range, setRange] = useState("daily"); // "daily" | "weekly" | "monthly" | "yearly"

  const stats = useMemo(() => {
    if (!history.length) return null;
    const avg = (arr) => (arr.length ? Math.round(arr.reduce((s, p) => s + p.value, 0) / arr.length) : null);
    return {
      yesterday: history.length >= 2 ? history[history.length - 2] : history[history.length - 1],
      avg7: avg(history.slice(-7)),
      avg30: avg(history.slice(-30)),
      avg365: avg(history),
    };
  }, [history]);

  const chartSlice = useMemo(() => {
    if (!history.length) return [];
    if (range === "weekly") return history.slice(-7);
    if (range === "monthly") return history.slice(-30);
    if (range === "yearly") {
      // Downsample 365 days to ~60 points for a smooth curve
      const step = Math.max(1, Math.floor(history.length / 60));
      return history.filter((_, idx) => idx % step === 0 || idx === history.length - 1);
    }
    return [];
  }, [history, range]);

  const sliceSummary = useMemo(() => {
    if (!chartSlice.length) return null;
    const vals = chartSlice.map((p) => p.value);
    return {
      avg: Math.round(vals.reduce((s, v) => s + v, 0) / vals.length),
      min: Math.min(...vals),
      max: Math.max(...vals),
    };
  }, [chartSlice]);

  const idxVal = sentiment?.fearGreedIndex ?? 50;
  const stroke = idxVal >= 60 ? "#34d399" : idxVal <= 40 ? "#fb7185" : "#fbbf24";

  return (
    <Card
      title={
        <span className="inline-flex items-center gap-1.5">
          Market Sentiment <GlossaryInfo term="FG" lang={lang} />
        </span>
      }
      subtitle="CoinMarketCap · Fear & Greed"
      icon={Gauge}
      iconClass="bg-amber-500/10 text-amber-300 ring-amber-500/25"
      actions={status === "live" ? <LivePulse label="LIVE" color="emerald" /> : null}
    >
      <div className="p-4">
        {!sentiment ? (
          <p className="font-mono text-xs text-slate-500">
            {status === "error" ? "CoinMarketCap Fear & Greed unavailable." : "Loading live Fear & Greed Index…"}
          </p>
        ) : (
          <>
            {/* Range tabs: Napi | Heti | Havi | Évi */}
            <div className="mb-3 grid grid-cols-4 gap-1 rounded-lg border border-white/[0.06] bg-slate-950/60 p-0.5 text-[10px]">
              {[
                { id: "daily", label: en ? "Daily" : "Napi" },
                { id: "weekly", label: en ? "Weekly" : "Heti" },
                { id: "monthly", label: en ? "Monthly" : "Havi" },
                { id: "yearly", label: en ? "Yearly" : "Évi" },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setRange(t.id)}
                  className={`rounded-md py-1 font-semibold transition-colors ${range === t.id ? "bg-amber-500/20 text-amber-200" : "text-slate-500 hover:text-slate-200"
                    }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="mb-3 flex items-baseline justify-between">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-3xl font-bold text-slate-100">{sentiment.fearGreedIndex}</span>
                <span className="font-mono text-xs text-slate-500">/ 100</span>
              </div>
              <span
                className={`rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${sentiment.fearGreedIndex >= 60
                    ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
                    : sentiment.fearGreedIndex <= 40
                      ? "bg-rose-500/10 text-rose-300 ring-rose-500/30"
                      : "bg-amber-500/10 text-amber-300 ring-amber-500/30"
                  }`}
              >
                {translateFgLabel(sentiment.fearGreedLabel, lang)}
              </span>
            </div>

            {range === "daily" ? (
              <>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-800/80">
                  <div
                    className="h-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.7)] transition-all duration-700"
                    style={{ width: `${sentiment.bullish}%` }}
                  />
                  <div className="h-full bg-rose-500 transition-all duration-700" style={{ width: `${sentiment.bearish}%` }} />
                </div>

                <div className="mt-2 flex justify-between font-mono text-[11px] font-semibold">
                  <span className="text-emerald-400">▲ Greed {sentiment.bullish}%</span>
                  <span className="text-rose-400">Fear {sentiment.bearish}% ▼</span>
                </div>

                {stats && (
                  <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-white/[0.05] pt-3 text-center">
                    <div className="rounded-lg bg-white/[0.03] px-1.5 py-1.5">
                      <div className="text-[9px] uppercase text-slate-500">{en ? "Yday" : "Tegnap"}</div>
                      <div className="mt-0.5 font-mono text-xs font-semibold text-slate-200">{stats.yesterday?.value ?? "—"}</div>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] px-1.5 py-1.5">
                      <div className="text-[9px] uppercase text-slate-500">{en ? "7D avg" : "7D átl."}</div>
                      <div className="mt-0.5 font-mono text-xs font-semibold text-slate-200">{stats.avg7 ?? "—"}</div>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] px-1.5 py-1.5">
                      <div className="text-[9px] uppercase text-slate-500">{en ? "30D avg" : "30D átl."}</div>
                      <div className="mt-0.5 font-mono text-xs font-semibold text-slate-200">{stats.avg30 ?? "—"}</div>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] px-1.5 py-1.5">
                      <div className="text-[9px] uppercase text-slate-500">{en ? "1Y avg" : "1Y átl."}</div>
                      <div className="mt-0.5 font-mono text-xs font-semibold text-slate-200">{stats.avg365 ?? "—"}</div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="h-28 w-full">
                  {chartSlice.length === 0 ? (
                    <div className="flex h-full items-center justify-center font-mono text-[11px] text-slate-500">
                      {en ? "Loading history…" : "Historikus adat betöltése…"}
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartSlice} margin={{ top: 6, right: 2, bottom: 2, left: 2 }}>
                        <defs>
                          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
                            <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="date" hide />
                        <YAxis hide domain={[0, 100]} />
                        <ChartTooltip
                          cursor={{ stroke: "rgba(148,163,184,0.3)", strokeDasharray: "2 2" }}
                          content={({ active, payload }) =>
                            active && payload?.[0] ? (
                              <div className="rounded-lg border border-white/10 bg-slate-900/95 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 shadow-xl">
                                <div className="font-semibold">
                                  {payload[0].value} / 100 · {translateFgLabel(payload[0].payload.label, lang)}
                                </div>
                                <div className="text-[9px] text-slate-400">{payload[0].payload.date}</div>
                              </div>
                            ) : null
                          }
                        />
                        <Area type="monotone" dataKey="value" stroke={stroke} strokeWidth={2} fill={`url(#${gradId})`} isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {sliceSummary && (
                  <div className="mt-2 grid grid-cols-3 gap-1.5 border-t border-white/[0.05] pt-2.5 text-center text-[10px]">
                    <div>
                      <div className="uppercase text-slate-500">Min</div>
                      <div className="mt-0.5 font-mono text-xs text-rose-400">{sliceSummary.min}</div>
                    </div>
                    <div>
                      <div className="uppercase text-slate-500">{en ? "Avg" : "Átlag"}</div>
                      <div className="mt-0.5 font-mono text-xs text-slate-200">{sliceSummary.avg}</div>
                    </div>
                    <div>
                      <div className="uppercase text-slate-500">Max</div>
                      <div className="mt-0.5 font-mono text-xs text-emerald-400">{sliceSummary.max}</div>
                    </div>
                  </div>
                )}
              </>
            )}

            {sentiment.updatedAt && (
              <div className="mt-2.5 border-t border-white/[0.05] pt-2 font-mono text-[10px] text-slate-500">
                Updated {fmtTimeUTC(sentiment.updatedAt, true)} UTC
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function CoinChartCard({ initialBtc, lang = "hu" }) {
  const en = lang === "en";
  const rawId = useId();
  const gradId = `coin-grad-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;

  const [selected, setSelected] = useState({ id: "bitcoin", symbol: "BTC", name: "Bitcoin" });
  const [chartType, setChartType] = useState("line"); // "line" | "candles"
  const [days, setDays] = useState("7"); // "1" | "7" | "30"
  const [candleInterval, setCandleInterval] = useState("1h"); // "15m" | "1h" | "4h" | "1d"
  const [presetMode, setPresetMode] = useState("top"); // "top" | "stables" | "watchlist"
  const [stablecoins, setStablecoins] = useState([]);
  const [watchlist, setWatchlist] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || "null");
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {
      // ignore
    }
    return DEFAULT_WATCHLIST;
  });

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist));
    } catch {
      // ignore
    }
  }, [watchlist]);

  const isStarred = (coinId) => watchlist.some((c) => c.id === coinId);
  const toggleWatchlist = (coin) => {
    setWatchlist((prev) =>
      prev.some((c) => c.id === coin.id)
        ? prev.filter((c) => c.id !== coin.id)
        : [{ id: coin.id, symbol: coin.symbol, name: coin.name }, ...prev]
    );
  };

  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  const [chartState, setChartState] = useState({ loading: false, data: null, error: null });

  // Load Top 10 Stablecoins once from CoinGecko
  useEffect(() => {
    let active = true;
    fetch(CG_STABLECOINS_URL)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (!active || !Array.isArray(list)) return;
        setStablecoins(
          list.slice(0, 10).map((c) => ({
            id: c.id,
            symbol: (c.symbol || "").toUpperCase(),
            name: c.name,
            price: c.current_price,
          }))
        );
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, []);

  // Load selected coin's live chart & stats from CoinGecko
  useEffect(() => {
    // Use already-loaded BTC 7D data immediately while fetching fresh details
    if (selected.id === "bitcoin" && days === "7" && initialBtc && !chartState.data) {
      setChartState({
        loading: false,
        error: null,
        data: {
          id: "bitcoin",
          symbol: "BTC",
          name: "Bitcoin",
          price: initialBtc.price,
          change24h: initialBtc.change24h,
          rangeChange: initialBtc.change7d,
          high24h: initialBtc.high24h,
          low24h: initialBtc.low24h,
          marketCap: null,
          series: initialBtc.series.map((p) => ({ ts: null, price: p.price })),
        },
      });
    }

    const controller = new AbortController();
    setChartState((prev) => ({ ...prev, loading: true, error: null }));

    fetch(`${CG_COIN_CHART_URL}?id=${encodeURIComponent(selected.id)}&days=${days}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json) => {
        const rawPrices = Array.isArray(json?.prices) ? json.prices : [];
        const step = rawPrices.length > 48 ? (rawPrices.length - 1) / 47 : 1;
        const series =
          rawPrices.length > 48
            ? Array.from({ length: 48 }, (_, i) => {
              const pt = rawPrices[Math.round(i * step)];
              return { ts: pt[0], price: pt[1] };
            })
            : rawPrices.map((pt) => ({ ts: pt[0], price: pt[1] }));

        setChartState({
          loading: false,
          error: null,
          data: {
            id: json.id,
            symbol: json.symbol || selected.symbol,
            name: json.name || selected.name,
            price: json.price,
            change24h: json.change24h,
            rangeChange: json.rangeChange,
            high24h: json.high24h,
            low24h: json.low24h,
            marketCap: json.marketCap,
            series,
          },
        });
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setChartState((prev) => ({ ...prev, loading: false, error: "Nem sikerült betölteni a grafikont." }));
        }
      });

    return () => controller.abort();
  }, [selected.id, selected.symbol, selected.name, days]);

  // Debounced CoinGecko search for ANY coin
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      fetch(`${CG_SEARCH_URL}?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : { coins: [] }))
        .then((json) => {
          setSearchResults(Array.isArray(json?.coins) ? json.coins : []);
          setSearching(false);
        })
        .catch((err) => {
          if (err?.name !== "AbortError") setSearching(false);
        });
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const d = chartState.data;
  const pct = d?.rangeChange ?? d?.change24h ?? 0;
  const up = pct >= 0;
  const stroke = up ? "#34d399" : "#fb7185";
  const presets = presetMode === "stables" ? stablecoins : presetMode === "watchlist" ? watchlist : TOP_COIN_PRESETS;

  const fmtCoinPrice = (p) => {
    if (!Number.isFinite(p)) return "—";
    if (p >= 1000) return p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (p >= 2) return p.toFixed(2);
    if (p >= 0.5) return p.toFixed(4);
    if (p >= 0.001) return p.toFixed(5);
    return p.toPrecision(4);
  };

  return (
    <Card
      title={`${d?.name || selected.name} · ${chartType === "candles" ? candleInterval.toUpperCase() : days === "1" ? "24H" : `${days}D`}`}
      subtitle={en ? "CoinGecko · Binance OHLC · Watchlist" : "CoinGecko · Binance OHLC · Watchlist"}
      icon={Activity}
      iconClass="bg-amber-500/10 text-amber-300 ring-amber-500/25"
      actions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleWatchlist({ id: selected.id, symbol: d?.symbol || selected.symbol, name: d?.name || selected.name })}
            title={isStarred(selected.id) ? (en ? "Remove from Watchlist" : "Eltávolítás a Watchlistből") : en ? "Add to Watchlist" : "Hozzáadás a Watchlisthez"}
            className={`flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.06] transition-colors ${isStarred(selected.id) ? "bg-amber-500/15 text-amber-300" : "text-slate-500 hover:text-amber-300"
              }`}
          >
            <Star className={`h-3.5 w-3.5 ${isStarred(selected.id) ? "fill-amber-300" : ""}`} />
          </button>

          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.06] bg-slate-950/60 p-0.5 text-[10px]">
            <button
              onClick={() => setChartType("line")}
              className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${chartType === "line" ? "bg-cyan-500/20 text-cyan-200" : "text-slate-500 hover:text-slate-200"
                }`}
            >
              {en ? "Line" : "Vonal"}
            </button>
            <button
              onClick={() => setChartType("candles")}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold transition-colors ${chartType === "candles" ? "bg-amber-500/20 text-amber-200" : "text-slate-500 hover:text-slate-200"
                }`}
            >
              OHLC <GlossaryInfo term="OHLC" lang={lang} />
            </button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3 p-4">
        {/* Live CoinGecko search input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={query}
            onFocus={() => setShowDropdown(true)}
            onBlur={() => setTimeout(() => setShowDropdown(false), 180)}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowDropdown(true);
            }}
            placeholder={en ? "Search any coin (e.g. PEPE, SUI, USDC)…" : "Bármilyen coin keresése (pl. PEPE, SUI, USDC)…"}
            className="w-full rounded-xl border border-white/[0.08] bg-slate-950/70 py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 outline-none transition-colors focus:border-cyan-400/50"
          />
          {showDropdown && (searching || searchResults.length > 0) && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-slate-900/95 p-1 shadow-2xl">
              {searching ? (
                <div className="px-3 py-2 font-mono text-[11px] text-slate-400">
                  {en ? "Searching CoinGecko…" : "Keresés a CoinGecko-n…"}
                </div>
              ) : (
                searchResults.map((c) => (
                  <div
                    key={c.id}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-white/[0.06]"
                  >
                    <button
                      type="button"
                      onMouseDown={() => {
                        setSelected({ id: c.id, symbol: c.symbol, name: c.name });
                        setQuery("");
                        setShowDropdown(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {c.thumb && <img src={c.thumb} alt={c.symbol} className="h-4 w-4 rounded-full" />}
                      <span className="font-semibold text-slate-100">{c.symbol}</span>
                      <span className="truncate text-slate-400">{c.name}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {c.rank && <span className="font-mono text-[10px] text-slate-500">#{c.rank}</span>}
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          toggleWatchlist({ id: c.id, symbol: c.symbol, name: c.name });
                        }}
                        className={`rounded p-0.5 ${isStarred(c.id) ? "text-amber-300" : "text-slate-500 hover:text-amber-300"}`}
                      >
                        <Star className={`h-3.5 w-3.5 ${isStarred(c.id) ? "fill-amber-300" : ""}`} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Preset mode switcher: Top Coins | Watchlist | Top 10 Stablecoins */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px]">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPresetMode("top")}
                className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${presetMode === "top"
                    ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/35"
                    : "text-slate-500 hover:text-slate-300"
                  }`}
              >
                Top
              </button>
              <button
                onClick={() => setPresetMode("watchlist")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition-colors ${presetMode === "watchlist"
                    ? "bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-400/35"
                    : "text-slate-500 hover:text-slate-300"
                  }`}
              >
                <Star className="h-2.5 w-2.5 fill-current" />
                Watchlist ({watchlist.length})
              </button>
              <button
                onClick={() => setPresetMode("stables")}
                className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${presetMode === "stables"
                    ? "bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-400/35"
                    : "text-slate-500 hover:text-slate-300"
                  }`}
              >
                Stablecoins
              </button>
            </div>

            {/* Timeframe buttons (Line: 24H/7D/30D | Candles: 15m/1H/4H/1D) */}
            <div className="flex items-center gap-0.5 font-mono">
              {chartType === "line"
                ? [
                  { id: "1", label: "24H" },
                  { id: "7", label: "7D" },
                  { id: "30", label: "30D" },
                ].map((tf) => (
                  <button
                    key={tf.id}
                    onClick={() => setDays(tf.id)}
                    className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${days === tf.id ? "bg-white/10 text-cyan-200" : "text-slate-500 hover:text-slate-200"
                      }`}
                  >
                    {tf.label}
                  </button>
                ))
                : [
                  { id: "15m", label: "15m" },
                  { id: "1h", label: "1H" },
                  { id: "4h", label: "4H" },
                  { id: "1d", label: "1D" },
                ].map((tf) => (
                  <button
                    key={tf.id}
                    onClick={() => setCandleInterval(tf.id)}
                    className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${candleInterval === tf.id ? "bg-white/10 text-amber-200" : "text-slate-500 hover:text-slate-200"
                      }`}
                  >
                    {tf.label}
                  </button>
                ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {presets.map((c) => {
              const active = selected.id === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelected({ id: c.id, symbol: c.symbol, name: c.name })}
                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${active
                      ? "bg-amber-500/20 text-amber-200 ring-1 ring-inset ring-amber-400/40"
                      : "bg-white/[0.03] text-slate-400 hover:bg-white/[0.07] hover:text-slate-200"
                    }`}
                >
                  {c.symbol}
                </button>
              );
            })}
          </div>
        </div>

        {/* Price + Chart */}
        {!d ? (
          <p className="py-6 text-center font-mono text-xs text-slate-500">
            {chartState.error || (en ? "Loading live chart…" : "Élő grafikon betöltése…")}
          </p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-100">${fmtCoinPrice(d.price)}</span>
                <span className="font-mono text-[11px] text-slate-500">{d.symbol}</span>
              </div>
              <span className={`font-mono text-xs font-semibold ${up ? "text-emerald-400" : "text-rose-400"}`}>
                {fmtPct(pct, 2)}
              </span>
            </div>

            {chartType === "candles" ? (
              <CandlestickChart symbol={d.symbol || selected.symbol} interval={candleInterval} height={190} lang={lang} />
            ) : (
              <div className={`h-32 w-full transition-opacity ${chartState.loading ? "opacity-50" : "opacity-100"}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={d.series} margin={{ top: 6, right: 2, bottom: 2, left: 2 }}>
                    <defs>
                      <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={stroke} stopOpacity={0.3} />
                        <stop offset="100%" stopColor={stroke} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="ts" hide />
                    <YAxis hide domain={["dataMin", "dataMax"]} />
                    <ChartTooltip
                      cursor={{ stroke: "rgba(148,163,184,0.3)", strokeDasharray: "2 2" }}
                      content={({ active, payload }) =>
                        active && payload?.[0] ? (
                          <div className="rounded-lg border border-white/10 bg-slate-900/95 px-2.5 py-1.5 font-mono text-[11px] text-slate-100 shadow-xl">
                            <div>${fmtCoinPrice(payload[0].value)}</div>
                            {payload[0].payload?.ts && (
                              <div className="text-[9px] text-slate-400">
                                {new Date(payload[0].payload.ts).toLocaleString("en-GB", {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  timeZone: "UTC",
                                })}{" "}
                                UTC
                              </div>
                            )}
                          </div>
                        ) : null
                      }
                    />
                    <Area type="monotone" dataKey="price" stroke={stroke} strokeWidth={2} fill={`url(#${gradId})`} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 border-t border-white/[0.05] pt-2.5 text-[10px]">
              <div>
                <div className="uppercase tracking-widest text-slate-500">24h Low</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-300">${fmtCoinPrice(d.low24h)}</div>
              </div>
              <div className="text-center">
                <div className="uppercase tracking-widest text-slate-500">24h High</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-300">${fmtCoinPrice(d.high24h)}</div>
              </div>
              <div className="text-right">
                <div className="uppercase tracking-widest text-slate-500">Mcap</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-300">{fmtUsdLarge(d.marketCap)}</div>
              </div>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function FeedStatusCard({ feeds, macroCount, cryptoCount, xFeed, lunarCrush }) {
  const rows = [
    { name: "CoinGecko", detail: "Spot & Global", status: feeds.cg },
    { name: "CoinMarketCap", detail: "Fear & Greed (365D)", status: feeds.cmc },
    { name: "CoinMarketCal", detail: `${cryptoCount} crypto ev.`, status: feeds.cmcal },
    { name: "Forex Factory", detail: `${macroCount} macro ev.`, status: feeds.ff },
    {
      name: "Whale · Lookonchain · DefiLlama",
      detail: xFeed?.ok ? `${xFeed.posts.length} posts` : "Live Feed",
      status: xFeed?.ok ? "live" : "embed",
    },
    {
      name: "LunarCrush",
      detail: lunarCrush?.ok ? `${lunarCrush.news.length} news · ${lunarCrush.coins.length} buzz` : "Social & News",
      status: lunarCrush?.status || "loading",
    },
  ];

  const badge = (s) => {
    if (s === "live") return { label: "LIVE", cls: "bg-emerald-500/10 text-emerald-400 ring-emerald-500/25" };
    if (s === "embed") return { label: "WIDGET", cls: "bg-cyan-500/10 text-cyan-300 ring-cyan-500/25" };
    if (s === "loading") return { label: "SYNC", cls: "bg-cyan-500/10 text-cyan-300 ring-cyan-500/25" };
    return { label: "ERR", cls: "bg-rose-500/10 text-rose-400 ring-rose-500/25" };
  };

  return (
    <Card title="Data Feeds" subtitle="Server-proxied · .env keys" icon={Radio} iconClass="bg-cyan-500/10 text-cyan-300 ring-cyan-500/25">
      <ul className="divide-y divide-white/[0.04]">
        {rows.map((r) => {
          const b = badge(r.status);
          return (
            <li key={r.name} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-slate-200">{r.name}</div>
                <div className="font-mono text-[10px] text-slate-500">{r.detail}</div>
              </div>
              <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ring-1 ring-inset ${b.cls}`}>
                {b.label}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/* ============================================================================
 * 8) MAIN — Smart Event Calendar (Forex Factory Macro + CoinMarketCal Crypto)
 * ========================================================================== */
function EventCalendar({ events, expandedId, onToggle, feeds, onRefresh, lang = "hu" }) {
  const en = lang === "en";
  const now = useNow(30000);
  const [currencyFilter, setCurrencyFilter] = useState("ALL");
  const [upcomingOnly, setUpcomingOnly] = useState(true);
  const [sortDir, setSortDir] = useState("asc"); // "asc" (közelgő elöl) | "desc" (legkésőbbi elöl)

  const currencies = useMemo(() => {
    const set = new Set();
    events.forEach((e) => {
      if (e.currency) set.add(e.currency);
    });
    const order = ["USD", "EUR", "GBP", "JPY", "CNY", "CAD", "AUD", "NZD"];
    return [...set].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [events]);

  const visibleEvents = useMemo(
    () =>
      events.filter((e) => {
        if (upcomingOnly && e.status === "released") return false;
        if (currencyFilter !== "ALL") {
          if (e.category === "crypto") return false;
          if (e.currency !== currencyFilter) return false;
        }
        return true;
      }),
    [events, currencyFilter, upcomingOnly]
  );

  const groups = useMemo(() => groupEventsByDay(visibleEvents, sortDir), [visibleEvents, sortDir]);
  const nextId = useMemo(() => {
    const upcoming = [...visibleEvents].filter((e) => e.status === "upcoming").sort((a, b) => new Date(a.datetime) - new Date(b.datetime));
    return upcoming[0]?.id ?? null;
  }, [visibleEvents]);
  const highCount = visibleEvents.filter((e) => e.impact === "high").length;
  const todayKey = dayKeyUTC(now.toISOString());
  const isLoading = feeds.ff === "loading" || feeds.cmcal === "loading";

  return (
    <Card
      title="Smart Event Calendar"
      subtitle="Forex Factory (Macro) × CoinMarketCal (Crypto) · click a row for impact guide"
      icon={CalendarDays}
      iconClass="bg-violet-500/10 text-violet-300 ring-violet-500/25"
      actions={
        <div className="flex items-center gap-2">
          {feeds.ff === "live" || feeds.cmcal === "live" ? (
            <span className="hidden rounded-md bg-emerald-500/10 px-2 py-1 ring-1 ring-inset ring-emerald-500/25 sm:inline-flex">
              <LivePulse label="LIVE" color="emerald" />
            </span>
          ) : isLoading ? (
            <span className="hidden rounded-md bg-cyan-500/10 px-2 py-1 font-mono text-[10px] text-cyan-300 sm:inline-block">Syncing…</span>
          ) : null}
          <span className="hidden rounded-md bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-slate-400 md:inline-block">
            {visibleEvents.length} ev.
          </span>
          <span className="hidden rounded-md bg-rose-500/10 px-2 py-1 font-mono text-[10px] text-rose-400 md:inline-block">{highCount} high</span>
          <button
            onClick={onRefresh}
            disabled={isLoading}
            title="Refresh live calendar feeds"
            aria-label="Refresh live calendar feeds"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-cyan-300" : ""}`} />
          </button>
        </div>
      }
    >
      {/* Sub-bar: currency filters + upcoming toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.04] px-4 py-2 text-[10px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <Info className="h-3 w-3" /> Hover (i) for Jargon Buster · Click row to expand
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {currencies.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {["ALL", ...currencies].map((ccy) => (
                <button
                  key={ccy}
                  onClick={() => setCurrencyFilter(ccy)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${currencyFilter === ccy
                      ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-400/40"
                      : "text-slate-500 hover:bg-white/[0.04] hover:text-slate-300"
                    }`}
                >
                  {ccy}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
            className="rounded bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-medium text-cyan-300 transition-colors hover:bg-white/[0.08]"
            title={en ? "Toggle chronological order" : "Időrend megfordítása"}
          >
            {sortDir === "asc"
              ? en
                ? "↑ Soonest first"
                : "↑ Közelgők elöl"
              : en
                ? "↓ Latest first"
                : "↓ Legkésőbbi elöl"}
          </button>
          <button
            onClick={() => setUpcomingOnly((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition-colors ${upcomingOnly
                ? "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-400/40"
                : "bg-white/[0.03] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
              }`}
          >
            {en ? "Upcoming only" : "Csak közelgők"}
          </button>
        </div>
      </div>

      {/* Column header (desktop) */}
      <div className="hidden grid-cols-12 items-center gap-x-3 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 sm:grid">
        <div className="col-span-2">Time</div>
        <div className="col-span-6">Event</div>
        <div className="col-span-4 grid grid-cols-[1fr_1fr_16px] gap-2 text-right">
          <span>Prev</span>
          <span>Fcst</span>
          <span />
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState text={isLoading ? "Loading live calendar events…" : "No live events match the active filter."} />
      ) : (
        <div className="ta-scroll max-h-[820px] overflow-y-auto">
          {groups.map((g) => (
            <div key={g.key} className="ta-fade-in">
              <div className="sticky top-0 z-10 flex items-center justify-between border-y border-white/[0.04] bg-slate-900/90 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 backdrop-blur">
                <span className="flex items-center gap-2">
                  {g.key === todayKey && <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">Today</span>}
                  {g.label}
                </span>
                <span className="font-mono normal-case tracking-normal">{g.items.length} ev.</span>
              </div>
              {g.items.map((e) => (
                <EventRow
                  key={e.id}
                  event={e}
                  now={now}
                  isNext={e.id === nextId}
                  open={expandedId === e.id}
                  onToggle={() => onToggle(e.id)}
                  lang={lang}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function EventRow({ event, now, isNext, open, onToggle, lang = "hu" }) {
  const dynamicJargon =
    event.category === "macro"
      ? inferMacroJargon(event.title, event.currency, lang)
      : inferCryptoJargon(event.title, event.asset, event.asset, lang);

  const handleKey = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onToggle();
    }
  };

  return (
    <div
      className={`group/row relative border-b border-white/[0.04] transition-colors duration-200 last:border-b-0 ${open ? "bg-white/[0.035]" : "hover:bg-white/[0.025]"
        }`}
    >
      <span
        className={`pointer-events-none absolute left-0 top-0 h-full w-0.5 transition-all duration-300 ${open ? "bg-cyan-400 opacity-100" : "bg-slate-500 opacity-0 group-hover/row:opacity-60"
          }`}
      />

      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={handleKey}
        className="grid cursor-pointer grid-cols-12 items-start gap-x-3 gap-y-2 px-4 py-3 outline-none focus-visible:bg-white/[0.04]"
      >
        {/* Time + status */}
        <div className="col-span-3 flex flex-col gap-0.5 sm:col-span-2">
          <span className="font-mono text-[13px] text-slate-200">{fmtTimeUTC(event.datetime)}</span>
          <EventStatus event={event} isNext={isNext} now={now} />
        </div>

        {/* Icon + title + badges */}
        <div className="col-span-9 flex min-w-0 items-start gap-2.5 sm:col-span-6">
          <EventIcon event={event} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-medium leading-snug text-slate-100 transition-colors group-hover/row:text-white">
                {event.title}
              </span>
              <JargonTooltip jargon={dynamicJargon} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <ImpactBadge impact={event.impact} />
              <CategoryTag category={event.category} />
              {event.source && <span className="truncate text-[10px] text-slate-500">{event.source}</span>}
            </div>
          </div>
        </div>

        {/* Prev / Forecast */}
        <div className="col-span-12 grid grid-cols-[1fr_1fr_16px] items-center gap-2 rounded-lg bg-white/[0.02] px-2 py-1.5 sm:col-span-4 sm:bg-transparent sm:px-0 sm:py-0 sm:pt-0.5">
          <ValueCell label="Prev" value={event.previous} cls="text-slate-400" />
          <ValueCell label="Fcst" value={event.forecast} cls="text-slate-200" />
          <ChevronDown
            className={`h-4 w-4 justify-self-end text-slate-500 transition-transform duration-300 ${open ? "rotate-180 text-cyan-400" : "group-hover/row:text-slate-300"}`}
          />
        </div>
      </div>

      {/* Accordion */}
      <div
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
      >
        <div className="min-h-0 overflow-hidden">
          <EventDetailPanel event={event} lang={lang} />
        </div>
      </div>
    </div>
  );
}

function EventStatus({ event, isNext, now }) {
  if (event.status === "released") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
        <CheckCircle2 className="h-3 w-3 text-emerald-500/70" />
        Passed
      </span>
    );
  }
  const cd = formatCountdown(event.datetime, now);
  if (isNext) {
    return (
      <span className="flex flex-col text-[10px] font-semibold text-amber-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-amber-400" />
          </span>
          NEXT
        </span>
        {cd && <span className="font-mono font-normal text-amber-300/80">{cd}</span>}
      </span>
    );
  }
  return <span className="font-mono text-[10px] text-slate-500">{cd ?? "Upcoming"}</span>;
}

function ValueCell({ label, value, cls }) {
  return (
    <div className="min-w-0 text-left sm:text-right">
      <div className="text-[9px] font-semibold uppercase tracking-widest text-slate-500 sm:hidden">{label}</div>
      <div className={`truncate font-mono text-[13px] ${value == null ? "text-slate-600" : cls}`}>{value ?? "—"}</div>
    </div>
  );
}

function JargonTooltip({ jargon }) {
  const ref = useRef(null);
  const [alignRight, setAlignRight] = useState(false);

  const measure = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setAlignRight(r.left + 300 > window.innerWidth);
  };

  if (!jargon) return null;

  return (
    <span
      ref={ref}
      className="group/tip relative inline-flex shrink-0"
      onMouseEnter={measure}
      onFocus={measure}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <span
        tabIndex={0}
        role="button"
        aria-label="Jargon Buster: explain market impact"
        className="flex h-4 w-4 items-center justify-center rounded-full text-slate-500 outline-none transition-colors duration-150 hover:text-cyan-300 focus-visible:text-cyan-300 focus-visible:ring-1 focus-visible:ring-cyan-400/60"
      >
        <Info className="h-3.5 w-3.5" />
      </span>

      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] translate-y-1 rounded-xl border border-cyan-400/20 bg-slate-900/95 p-3 text-left opacity-0 shadow-2xl shadow-black/60 backdrop-blur-xl transition-all duration-200 group-hover/tip:visible group-hover/tip:translate-y-0 group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:translate-y-0 group-focus-within/tip:opacity-100 ${alignRight ? "right-0" : "-left-2"
          }`}
      >
        <span className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300">
          <Lightbulb className="h-3 w-3" />
          Jargon Buster
        </span>
        <span className="block text-xs font-normal leading-relaxed text-slate-300">{jargon.summary}</span>
        {jargon.scenarios?.length > 0 && (
          <span className="mt-2.5 flex flex-col gap-1.5 border-t border-white/[0.06] pt-2.5">
            {jargon.scenarios.map((s) => (
              <span key={s.condition} className="flex items-start gap-2 text-[11px] leading-snug">
                <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${BIAS_DOT[s.bias] ?? BIAS_DOT.neutral}`} />
                <span>
                  <span className="text-slate-400">{s.condition}</span>
                  <span className="text-slate-600"> = </span>
                  <span className={`font-semibold ${BIAS_TEXT[s.bias] ?? BIAS_TEXT.neutral}`}>{s.effect}</span>
                </span>
              </span>
            ))}
          </span>
        )}
      </span>
    </span>
  );
}

function EventDetailPanel({ event, lang = "hu" }) {
  const en = lang === "en";
  const isMacro = event.category === "macro";
  const specs = isMacro ? inferForexFactorySpecs(event.title, event.currency, lang) : null;
  const cryptoJargon = !isMacro ? inferCryptoJargon(event.title, event.asset, event.asset, lang) : null;
  const sourceLink = event.externalUrl || (isMacro ? buildFfDayUrl(event.datetime) : null);

  return (
    <div className="border-t border-white/[0.05] bg-slate-950/50 px-4 py-4">
      <div className="grid gap-3 md:grid-cols-5">
        {/* Left: Forex Factory Specifications (for macro) or Jargon Impact (for crypto) */}
        <div className="rounded-xl border border-white/[0.05] bg-slate-900/50 p-3.5 md:col-span-3">
          {specs ? (
            <div className="flex flex-col gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-300">
                  <Info className="h-3.5 w-3.5" />
                  {en ? "Event Specifications" : "Esemény specifikációk"}
                </span>
                <span className="rounded bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                  {specs.frequency}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-[125px_1fr]">
                <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{en ? "Measures" : "Mit mér"}</dt>
                <dd className="leading-relaxed text-slate-200">{specs.measures}</dd>

                <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{en ? "Usual Effect" : "Szokásos hatás"}</dt>
                <dd className="font-medium leading-relaxed text-emerald-300">{specs.usualEffect}</dd>

                <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{en ? "Crypto Impact" : "Kripto hatás"}</dt>
                <dd className="leading-relaxed text-cyan-200">{specs.cryptoEffect}</dd>

                <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{en ? "Why Traders Care" : "Miért fontos"}</dt>
                <dd className="leading-relaxed text-slate-400">{specs.whyTradersCare}</dd>
              </dl>
            </div>
          ) : (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300">
                <Lightbulb className="h-3.5 w-3.5" />
                {en ? "Crypto Catalyst · Market Impact" : "Kripto Katalizátor · Piaci hatás"}
              </div>
              <p className="text-xs leading-relaxed text-slate-300">{cryptoJargon?.summary}</p>
              {cryptoJargon?.scenarios?.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-1.5 border-t border-white/[0.06] pt-2.5">
                  {cryptoJargon.scenarios.map((s) => (
                    <div key={s.condition} className="flex items-start gap-2 text-[11px]">
                      <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${BIAS_DOT[s.bias] ?? BIAS_DOT.neutral}`} />
                      <span>
                        <span className="text-slate-400">{s.condition}</span>
                        <span className="text-slate-600"> = </span>
                        <span className={`font-semibold ${BIAS_TEXT[s.bias] ?? BIAS_TEXT.neutral}`}>{s.effect}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Previous / Forecast / Source */}
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.05] bg-slate-900/50 p-3.5 md:col-span-2">
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-widest text-slate-500">Previous</div>
              <div className="mt-0.5 font-mono text-sm text-slate-200">{event.previous ?? "—"}</div>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-widest text-slate-500">Forecast</div>
              <div className="mt-0.5 font-mono text-sm text-cyan-300">{event.forecast ?? "—"}</div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 text-[11px] text-slate-500">
            <span className="truncate font-mono">{event.source}</span>
            {sourceLink && (
              <a
                href={sourceLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-300 ring-1 ring-inset ring-cyan-500/25 transition-colors hover:bg-cyan-500/20"
              >
                ForexFactory
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 9) DEDICATED TAB — Forex Factory High & Medium Scraper Feed + Alerts
 * ========================================================================== */
function ForexFactoryNewsTab({ scraper, alertPrefs, notifPermission, onToggleSound, onToggleNotify, onTestAlert, onRefresh, highlightedId = null, lang = "hu" }) {
  const en = lang === "en";
  const [impactFilter, setImpactFilter] = useState("all"); // "all" | "high" | "medium"
  const [currencyFilter, setCurrencyFilter] = useState("ALL");
  const [upcomingOnly, setUpcomingOnly] = useState(false);

  useEffect(() => {
    if (highlightedId) {
      setImpactFilter("all");
      setCurrencyFilter("ALL");
      setUpcomingOnly(false);
    }
  }, [highlightedId]);
  const [expandedKey, setExpandedKey] = useState(null);

  const currencies = useMemo(() => {
    const set = new Set(scraper.events.map((e) => e.country).filter(Boolean));
    const order = ["USD", "EUR", "GBP", "JPY", "CNY", "CAD", "AUD", "NZD"];
    return [...set].sort((a, b) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)));
  }, [scraper.events]);

  const visible = useMemo(
    () =>
      scraper.events.filter((e) => {
        if (impactFilter !== "all" && (e.impact || "").toLowerCase() !== impactFilter) return false;
        if (currencyFilter !== "ALL" && e.country !== currencyFilter) return false;
        if (upcomingOnly && e.status === "passed") return false;
        return true;
      }),
    [scraper.events, impactFilter, currencyFilter, upcomingOnly]
  );

  const highCount = scraper.events.filter((e) => (e.impact || "").toLowerCase() === "high").length;
  const medCount = scraper.events.filter((e) => (e.impact || "").toLowerCase() === "medium").length;
  const isLoading = scraper.status === "loading";

  return (
    <Card
      title={en ? "Forex Factory · High & Medium News" : "Forex Factory · High & Medium Hírek"}
      subtitle={en ? "Direct Python scraper feed · auto-checks every 60s" : "Közvetlen Python scraper feed · automatikus 60 mp-es figyelés"}
      icon={Newspaper}
      iconClass="bg-amber-500/10 text-amber-300 ring-amber-500/25"
      actions={
        <div className="flex items-center gap-2">
          {scraper.engine && (
            <span className="hidden rounded-md bg-emerald-500/10 px-2 py-1 font-mono text-[10px] text-emerald-300 ring-1 ring-inset ring-emerald-500/25 sm:inline-block">
              {scraper.engine === "python" ? "PYTHON SCRAPER" : "LIVE FEED"}
            </span>
          )}
          <span className="hidden rounded-md bg-rose-500/10 px-2 py-1 font-mono text-[10px] text-rose-400 md:inline-block">{highCount} high</span>
          <span className="hidden rounded-md bg-amber-500/10 px-2 py-1 font-mono text-[10px] text-amber-300 md:inline-block">{medCount} med</span>
          <button
            onClick={onRefresh}
            disabled={isLoading}
            title={en ? "Refresh" : "Frissítés"}
            aria-label={en ? "Refresh" : "Frissítés"}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-amber-300" : ""}`} />
          </button>
        </div>
      }
    >
      {/* Alert control strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-amber-500/[0.03] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex cursor-pointer select-none items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={alertPrefs.sound}
              onChange={(e) => onToggleSound(e.target.checked)}
              className="h-4 w-4 accent-cyan-400"
            />
            <Volume2 className={`h-3.5 w-3.5 ${alertPrefs.sound ? "text-cyan-300" : "text-slate-500"}`} />
            <span>{en ? "Sound alert on new event" : "Hangjelzés amint új hír érkezik"}</span>
          </label>

          <label className="flex cursor-pointer select-none items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={alertPrefs.notify}
              onChange={(e) => onToggleNotify(e.target.checked)}
              className="h-4 w-4 accent-amber-400"
            />
            <Bell className={`h-3.5 w-3.5 ${alertPrefs.notify ? "text-amber-300" : "text-slate-500"}`} />
            <span>{en ? "Browser push notification" : "Böngésző értesítés (push)"}</span>
          </label>

          {notifPermission === "denied" && (
            <span className="text-[11px] text-rose-400">
              {en ? "Notifications are blocked in your browser." : "Az értesítések le vannak tiltva a böngészőben."}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onTestAlert}
          className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
        >
          {en ? "Test Alert" : "Értesítés tesztelése"}
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.04] px-4 py-2 text-[10px]">
        <div className="flex items-center gap-1">
          {[
            { id: "all", label: en ? "All (High + Med)" : "Mind (High + Med)" },
            { id: "high", label: en ? "High Only" : "Csak High" },
            { id: "medium", label: en ? "Medium Only" : "Csak Medium" },
          ].map((opt) => (
            <button
              key={opt.id}
              onClick={() => setImpactFilter(opt.id)}
              className={`rounded-md px-2 py-1 font-medium transition-colors ${impactFilter === opt.id
                  ? "bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-400/40"
                  : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {currencies.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {["ALL", ...currencies].map((ccy) => (
                <button
                  key={ccy}
                  onClick={() => setCurrencyFilter(ccy)}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${currencyFilter === ccy
                      ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-inset ring-cyan-400/40"
                      : "text-slate-500 hover:bg-white/[0.04] hover:text-slate-300"
                    }`}
                >
                  {ccy}
                </button>
              ))}
            </div>
          )}
          <button
            onClick={() => setUpcomingOnly((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition-colors ${upcomingOnly
                ? "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-400/40"
                : "bg-white/[0.03] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
              }`}
          >
            {en ? "Upcoming only" : "Csak hátralévő"}
          </button>
        </div>
      </div>

      {/* Table header */}
      <div className="hidden grid-cols-12 items-center gap-3 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500 sm:grid">
        <div className="col-span-3">{en ? "Time (UTC)" : "Időpont (UTC)"}</div>
        <div className="col-span-5">{en ? "Event" : "Esemény"}</div>
        <div className="col-span-2 text-right">Prev</div>
        <div className="col-span-2 text-right">Fcst</div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          text={
            isLoading
              ? "Forex Factory High & Medium hírek betöltése…"
              : scraper.status === "error"
                ? "A Forex Factory feed jelenleg rate-limitelt (429). Próbáld meg frissíteni pár perc múlva."
                : "Nincs a szűrésnek megfelelő hír."
          }
        />
      ) : (
        <ul className="ta-scroll max-h-[760px] divide-y divide-white/[0.04] overflow-y-auto">
          {visible.map((ev, idx) => {
            const impactKey = (ev.impact || "").toLowerCase() === "high" ? "high" : "medium";
            const region = CURRENCY_TO_REGION[ev.country] ?? ev.country;
            const rowKey = `${ev.iso_date}-${ev.country}-${ev.title}-${idx}`;
            const alertItemKey = `${ev.iso_date}|${ev.country}|${ev.title}|${ev.status}`;
            const isHighlighted = highlightedId && alertItemKey === highlightedId;
            const isOpen = expandedKey === rowKey;
            const detailEvent = {
              category: "macro",
              currency: ev.country,
              datetime: ev.iso_date,
              title: ev.title,
              previous: ev.previous,
              forecast: ev.forecast,
              source: `Forex Factory · ${ev.country}`,
              jargon: inferMacroJargon(ev.title, ev.country),
              externalUrl: null,
            };

            return (
              <li
                key={rowKey}
                data-alert-item-id={alertItemKey}
                className={`${isHighlighted ? "ta-alert-flash" : isOpen ? "bg-white/[0.03]" : ""}`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => setExpandedKey((cur) => (cur === rowKey ? null : rowKey))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setExpandedKey((cur) => (cur === rowKey ? null : rowKey));
                    }
                  }}
                  className="grid cursor-pointer grid-cols-12 items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.03]"
                >
                  <div className="col-span-5 flex flex-col gap-0.5 sm:col-span-3">
                    <span className="font-mono text-xs text-slate-200">{ev.datetime_utc}</span>
                    <span className={`text-[10px] ${ev.status === "upcoming" ? "text-amber-300" : "text-slate-500"}`}>
                      {ev.status === "upcoming" ? (en ? "Upcoming" : "Közelgő") : en ? "Passed" : "Lezajlott"}
                    </span>
                  </div>

                  <div className="col-span-7 flex min-w-0 items-center gap-2.5 sm:col-span-5">
                    <EventIcon event={{ category: "macro", region, currency: ev.country }} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-[13px] font-medium text-slate-100">
                        {isHighlighted && (
                          <span className="shrink-0 rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-slate-950">
                            ⚡ {en ? "NEW" : "ÚJ HÍR"}
                          </span>
                        )}
                        <span className="truncate">{ev.title}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <ImpactBadge impact={impactKey} />
                        <span className="font-mono text-[10px] text-slate-400">{ev.country}</span>
                        <span className="text-[10px] text-slate-500">· {en ? "Specs" : "Specifikációk"}</span>
                      </div>
                    </div>
                  </div>

                  <div className="col-span-5 font-mono text-xs text-slate-400 sm:col-span-2 sm:text-right">
                    <span className="mr-1.5 text-[9px] uppercase text-slate-600 sm:hidden">Prev</span>
                    {ev.previous ?? "—"}
                  </div>

                  <div className="col-span-7 flex items-center justify-end gap-2 font-mono text-xs text-cyan-300 sm:col-span-2">
                    <span className="mr-1 text-[9px] uppercase text-slate-600 sm:hidden">Fcst</span>
                    <span>{ev.forecast ?? "—"}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-300 ${isOpen ? "rotate-180 text-cyan-400" : ""}`}
                    />
                  </div>
                </div>

                <div
                  aria-hidden={!isOpen}
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                    }`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <EventDetailPanel event={detailEvent} lang={lang} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ============================================================================
 * 10) DEDICATED TAB — X (@whale_alert, @lookonchain, @DefiLlama)
 *     Uses live API posts if available, otherwise official X Dark Embed Widgets
 * ========================================================================== */
const X_PROFILES = [
  { handle: "whale_alert", label: "Whale Alert", tag: "On-chain Whales", accent: "text-sky-300 bg-sky-500/15 ring-sky-400/30" },
  { handle: "lookonchain", label: "Lookonchain", tag: "Smart Money", accent: "text-violet-300 bg-violet-500/15 ring-violet-400/30" },
  { handle: "DefiLlama", label: "DefiLlama", tag: "DeFi & TVL", accent: "text-emerald-300 bg-emerald-500/15 ring-emerald-400/30" },
];

let twttrScriptPromise = null;
function loadTwitterWidgets() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.twttr?.widgets) return Promise.resolve(window.twttr);
  if (!twttrScriptPromise) {
    twttrScriptPromise = new Promise((resolve) => {
      const existing = document.getElementById("twitter-wjs");
      if (existing) {
        const poll = setInterval(() => {
          if (window.twttr?.widgets) {
            clearInterval(poll);
            resolve(window.twttr);
          }
        }, 150);
        setTimeout(() => {
          clearInterval(poll);
          resolve(window.twttr || null);
        }, 8000);
        return;
      }
      const script = document.createElement("script");
      script.id = "twitter-wjs";
      script.src = "https://platform.twitter.com/widgets.js";
      script.async = true;
      script.charset = "utf-8";
      script.onload = () => {
        if (window.twttr?.ready) {
          window.twttr.ready(() => resolve(window.twttr));
        } else {
          resolve(window.twttr || null);
        }
      };
      script.onerror = () => resolve(null);
      document.body.appendChild(script);
    });
  }
  return twttrScriptPromise;
}

function XTimelineWidget({ profile, height = 620, reloadKey = 0 }) {
  const containerRef = useRef(null);
  const [widgetState, setWidgetState] = useState("loading"); // "loading" | "ready" | "fallback"

  useEffect(() => {
    let cancelled = false;
    const el = containerRef.current;
    if (!el) return undefined;

    el.innerHTML = "";
    setWidgetState("loading");

    loadTwitterWidgets().then((twttr) => {
      if (cancelled || !containerRef.current) return;
      if (!twttr?.widgets?.createTimeline) {
        setWidgetState("fallback");
        return;
      }
      twttr.widgets
        .createTimeline(
          { sourceType: "profile", screenName: profile.handle },
          containerRef.current,
          {
            theme: "dark",
            height,
            chrome: "noheader nofooter noborders transparent",
            dnt: true,
          }
        )
        .then((iframe) => {
          if (cancelled) return;
          setWidgetState(iframe ? "ready" : "fallback");
        })
        .catch(() => {
          if (!cancelled) setWidgetState("fallback");
        });
    });

    return () => {
      cancelled = true;
    };
  }, [profile.handle, height, reloadKey]);

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-slate-950/70">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.05] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ring-1 ring-inset ${profile.accent}`}>
            𝕏
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-100">{profile.label}</div>
            <div className="truncate font-mono text-[10px] text-cyan-300">@{profile.handle}</div>
          </div>
        </div>
        <a
          href={`https://x.com/${profile.handle}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/[0.04] px-2 py-1 text-[10px] text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          X-en <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <div className="relative min-h-[340px] flex-1 p-2">
        {widgetState === "loading" && (
          <div className="flex h-40 items-center justify-center font-mono text-[11px] text-slate-500">
            @{profile.handle} widget betöltése…
          </div>
        )}
        <div ref={containerRef} className="w-full" />
        {widgetState === "fallback" && (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
            <p className="text-xs text-slate-400">
              A böngésző blokkolta a beágyazott X widgetet (pl. tracking blocker vagy nincs X bejelentkezés).
            </p>
            <a
              href={`https://x.com/${profile.handle}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 ring-1 ring-inset ring-cyan-400/30 hover:bg-cyan-500/25"
            >
              @{profile.handle} megnyitása X-en <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function XFeedTab({ xFeed, onRefresh, highlightedId = null, highlightedAccount = null, lang = "hu" }) {
  const [accountFilter, setAccountFilter] = useState("all"); // "all" | "whale_alert" | "lookonchain" | "defillama"
  const [reloadKey, setReloadKey] = useState(0);
  const en = lang === "en";

  useEffect(() => {
    if (highlightedId && accountFilter !== "all" && highlightedAccount && accountFilter !== highlightedAccount) {
      setAccountFilter("all");
    }
  }, [highlightedId, highlightedAccount, accountFilter]);

  const groupedByProfile = useMemo(() => {
    const map = new Map(X_PROFILES.map((p) => [p.handle.toLowerCase(), []]));
    for (const post of xFeed.posts) {
      const k = (post.username || "").toLowerCase();
      if (map.has(k)) map.get(k).push(post);
    }
    return map;
  }, [xFeed.posts]);

  const visibleProfiles = useMemo(
    () =>
      X_PROFILES.filter((p) => {
        if (accountFilter === "all") return true;
        return p.handle.toLowerCase() === accountFilter;
      }),
    [accountFilter]
  );

  const hasLivePosts = xFeed.ok && xFeed.posts.length > 0;
  const isLoading = xFeed.status === "loading";

  const handleRefresh = () => {
    setReloadKey((k) => k + 1);
    onRefresh();
  };

  return (
    <Card
      title={en ? "Whale Alert · Lookonchain · DefiLlama (Last 10 each)" : "Whale Alert · Lookonchain · DefiLlama (Utolsó 10-10 poszt)"}
      subtitle={en ? "Official public feeds · refreshes every 2 min" : "Hivatalos publikus feedek (Whale Alert TG · Lookonchain · DefiLlama TG) · 2 percenként frissül"}
      icon={Radio}
      iconClass="bg-cyan-500/10 text-cyan-300 ring-cyan-500/25"
      actions={
        <div className="flex items-center gap-2">
          {hasLivePosts && (
            <span className="hidden rounded-md bg-emerald-500/10 px-2 py-1 ring-1 ring-inset ring-emerald-500/25 sm:inline-flex">
              <LivePulse label="LIVE" color="emerald" />
            </span>
          )}
          <span className="hidden rounded-md bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-slate-300 md:inline-block">
            {xFeed.posts.length} poszt
          </span>
          <button
            onClick={handleRefresh}
            disabled={isLoading}
            title="Posztok frissítése"
            aria-label="Posztok frissítése"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-cyan-300" : ""}`} />
          </button>
        </div>
      }
    >
      {/* Account filter strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.04] px-4 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "Mind a 3 (3×10)" },
            { id: "whale_alert", label: "@whale_alert" },
            { id: "lookonchain", label: "@lookonchain" },
            { id: "defillama", label: "@DefiLlama" },
          ].map((opt) => (
            <button
              key={opt.id}
              onClick={() => setAccountFilter(opt.id)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${accountFilter === opt.id
                  ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/40"
                  : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="font-mono text-[10px] text-slate-500">
          {xFeed.fetchedAt ? `${en ? "Updated" : "Frissítve"}: ${fmtTimeUTC(xFeed.fetchedAt, true)} UTC` : "Sync…"}
        </span>
      </div>

      {hasLivePosts ? (
        <div className={`grid gap-3 p-3 ${visibleProfiles.length === 1 ? "grid-cols-1" : "grid-cols-1 xl:grid-cols-3"}`}>
          {visibleProfiles.map((profile) => {
            const list = groupedByProfile.get(profile.handle.toLowerCase()) || [];
            const colHighlighted = highlightedAccount && profile.handle.toLowerCase() === highlightedAccount;
            return (
              <div
                key={profile.handle}
                className={`flex flex-col overflow-hidden rounded-xl border bg-slate-950/60 transition-all ${colHighlighted
                    ? "border-cyan-400/60 shadow-[0_0_24px_-8px_rgba(34,211,238,0.65)]"
                    : "border-white/[0.06]"
                  }`}
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.05] px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ring-1 ring-inset ${profile.accent}`}>
                      {profile.label[0]}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-xs font-semibold text-slate-100">
                        <span>{profile.label}</span>
                        {colHighlighted && (
                          <span className="rounded bg-cyan-400/20 px-1.5 py-0.2 font-mono text-[9px] font-bold text-cyan-200 ring-1 ring-cyan-400/50">
                            {en ? "NEW" : "ÚJ HÍR"}
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[10px] text-cyan-300">
                        @{profile.handle} · {list.length} poszt
                      </div>
                    </div>
                  </div>
                  <a
                    href={`https://x.com/${profile.handle}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/[0.04] px-2 py-1 text-[10px] text-slate-300 hover:bg-white/[0.08] hover:text-white"
                  >
                    X <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {list.length === 0 ? (
                  <EmptyState text="Nincs betöltött poszt." />
                ) : (
                  <ul className="ta-scroll max-h-[680px] divide-y divide-white/[0.05] overflow-y-auto">
                    {list.map((p) => {
                      const isHit = highlightedId && p.id === highlightedId;
                      return (
                        <li
                          key={p.id}
                          data-alert-item-id={p.id}
                          className={`px-3.5 py-3 transition-colors hover:bg-white/[0.03] ${isHit ? "ta-alert-flash" : ""}`}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
                            <span className="flex items-center gap-1.5">
                              {isHit && (
                                <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-extrabold text-slate-950">
                                  ⚡ {en ? "NEW POST" : "ÚJ HÍR"}
                                </span>
                              )}
                              <span>
                                {p.createdAt ? `${fmtDayUTC(p.createdAt)} · ${fmtTimeUTC(p.createdAt)} UTC` : p.sourceLabel || "Friss"}
                              </span>
                            </span>
                            <a
                              href={p.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-cyan-300/80 hover:text-cyan-200"
                            >
                              Megnyitás <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-200">
                            {en ? p.text : p.textHu || p.text}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className={`grid gap-3 p-3 ${visibleProfiles.length === 1 ? "grid-cols-1" : "grid-cols-1 xl:grid-cols-3"}`}>
          {visibleProfiles.map((profile) => (
            <XTimelineWidget
              key={profile.handle}
              profile={profile}
              height={visibleProfiles.length === 1 ? 720 : 620}
              reloadKey={reloadKey}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

/* ============================================================================
 * 11) DEDICATED TAB — LunarCrush Crypto Intel (News, Top Social Posts, Buzz)
 * ========================================================================== */
function LunarCrushTab({ lunarCrush, onRefresh, highlightedId = null, highlightedSubTab = null, lang = "hu" }) {
  const [subTab, setSubTab] = useState("news"); // "news" | "posts" | "buzz"
  const en = lang === "en";
  const isLoading = lunarCrush.status === "loading";

  useEffect(() => {
    if (highlightedId && (highlightedSubTab === "news" || highlightedSubTab === "posts")) {
      setSubTab(highlightedSubTab);
    }
  }, [highlightedId, highlightedSubTab]);

  const sentimentTag = (score) => {
    if (typeof score !== "number") return { label: "Neutral", cls: "bg-slate-500/10 text-slate-400" };
    if (score >= 3.4) return { label: `Bullish (${score.toFixed(1)})`, cls: "bg-emerald-500/10 text-emerald-400" };
    if (score <= 2.6) return { label: `Bearish (${score.toFixed(1)})`, cls: "bg-rose-500/10 text-rose-400" };
    return { label: `Neutral (${score.toFixed(1)})`, cls: "bg-amber-500/10 text-amber-300" };
  };

  const items = subTab === "news" ? lunarCrush.news : lunarCrush.posts;

  return (
    <Card
      title="LunarCrush · Crypto Market Intel"
      subtitle={en ? "Market-moving crypto news, top social posts & Galaxy Score" : "Piacmozgató kripto hírek, top social posztok és Galaxy Score (SQLite cache)"}
      icon={Sparkles}
      iconClass="bg-emerald-500/10 text-emerald-300 ring-emerald-500/25"
      actions={
        <div className="flex items-center gap-2">
          {lunarCrush.ok && (
            <span className="hidden rounded-md bg-emerald-500/10 px-2 py-1 ring-1 ring-inset ring-emerald-500/25 sm:inline-flex">
              <LivePulse label="LC LIVE" color="emerald" />
            </span>
          )}
          <button
            onClick={onRefresh}
            disabled={isLoading}
            title="LunarCrush adatok frissítése"
            aria-label="LunarCrush adatok frissítése"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-emerald-300" : ""}`} />
          </button>
        </div>
      }
    >
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.04] px-4 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "news", label: `${en ? "Crypto News" : "Kripto Hírek"} (${lunarCrush.news.length})` },
            { id: "posts", label: `${en ? "Top Social Posts" : "Top Social Posztok"} (${lunarCrush.posts.length})` },
            { id: "buzz", label: `Social Buzz · Galaxy Score (${lunarCrush.coins.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${subTab === t.id
                  ? "bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-400/40"
                  : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <span className="font-mono text-[10px] text-slate-500">
          {lunarCrush.fetchedAt ? `${en ? "Updated" : "Frissítve"}: ${fmtTimeUTC(lunarCrush.fetchedAt, true)} UTC` : "Sync…"}
        </span>
      </div>

      {subTab === "buzz" ? (
        lunarCrush.coins.length === 0 ? (
          <EmptyState text={isLoading ? "LunarCrush Social Buzz betöltése…" : "Nincs elérhető adat."} />
        ) : (
          <div className="ta-scroll overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.05] text-[10px] uppercase tracking-widest text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Coin</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Ár</th>
                  <th className="px-3 py-2.5 text-right font-semibold">24h %</th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    <span className="inline-flex items-center gap-1">Galaxy Score <GlossaryInfo term="GALAXY" lang={lang} /></span>
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    <span className="inline-flex items-center gap-1">AltRank <GlossaryInfo term="ALTRANK" lang={lang} /></span>
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    <span className="inline-flex items-center gap-1">Social Dom <GlossaryInfo term="SOCDOM" lang={lang} /></span>
                  </th>
                  <th className="px-4 py-2.5 text-right font-semibold">24h Interakció</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04] font-mono">
                {lunarCrush.coins.map((c) => {
                  const up = (c.change24h ?? 0) >= 0;
                  return (
                    <tr key={c.symbol} className="transition-colors hover:bg-white/[0.03]">
                      <td className="px-4 py-2.5 font-sans">
                        <div className="flex items-center gap-2">
                          <AssetLogo symbol={c.symbol} size={20} />
                          <div>
                            <div className="font-semibold text-slate-100">{c.symbol}</div>
                            <div className="text-[10px] text-slate-500">{c.name}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-200">${fmtPrice(c.price)}</td>
                      <td className={`px-3 py-2.5 text-right font-semibold ${up ? "text-emerald-400" : "text-rose-400"}`}>
                        {c.change24h != null ? fmtPct(c.change24h, 2) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="rounded bg-cyan-500/10 px-1.5 py-0.5 text-cyan-300">{c.galaxyScore ?? "—"}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-300">#{c.altRank ?? "—"}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {typeof c.socialDominance === "number" ? `${c.socialDominance.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">
                        {typeof c.interactions24h === "number" ? c.interactions24h.toLocaleString("en-US") : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : items.length === 0 ? (
        <EmptyState text={isLoading ? "LunarCrush hírek betöltése…" : "Nincs megjeleníthető elem."} />
      ) : (
        <ul className="ta-scroll max-h-[760px] divide-y divide-white/[0.05] overflow-y-auto">
          {items.map((item) => {
            const s = sentimentTag(item.sentiment);
            const isHit = highlightedId && item.id === highlightedId;
            return (
              <li
                key={item.id || item.url}
                data-alert-item-id={item.id}
                className={`px-4 py-3.5 transition-colors hover:bg-white/[0.025] ${isHit ? "ta-alert-flash" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    {isHit && (
                      <span className="rounded bg-cyan-400 px-1.5 py-0.2 font-mono text-[9px] font-extrabold text-slate-950">
                        {en ? "NEW" : "ÚJ"}
                      </span>
                    )}
                    <span className="font-semibold text-cyan-300">{item.creator}</span>
                    {item.createdAt && (
                      <>
                        <span className="text-slate-700">•</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {fmtDayUTC(item.createdAt)} · {fmtTimeUTC(item.createdAt)} UTC
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${s.cls}`}>{s.label}</span>
                    {item.interactions24h > 0 && (
                      <span className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        ⚡ {item.interactions24h.toLocaleString("en-US")}
                      </span>
                    )}
                  </div>
                </div>

                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/lc mt-1.5 flex items-start justify-between gap-2 text-[13px] font-semibold leading-snug text-slate-100 transition-colors hover:text-emerald-300"
                >
                  <span>{en ? item.title : item.titleHu || item.title}</span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover/lc:text-emerald-300" />
                </a>

                {(item.descriptionHu || item.description) && (
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400">
                    {en ? item.description : item.descriptionHu || item.description}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ============================================================================
 * 12) DEDICATED TAB — CoinDesk Official RSS Feed
 * ========================================================================== */
function CoinDeskTab({ coinDesk, onRefresh, highlightedId = null, lang = "hu" }) {
  const en = lang === "en";
  const isLoading = coinDesk.status === "loading";

  return (
    <Card
      title="CoinDesk · RSS Feed"
      subtitle={en ? "Official CoinDesk RSS news · auto-refreshes every 5 min" : "Hivatalos CoinDesk RSS hírek · 5 percenként frissül (SQLite cache)"}
      icon={Newspaper}
      iconClass="bg-orange-500/10 text-orange-300 ring-orange-500/25"
      actions={
        <div className="flex items-center gap-2">
          {coinDesk.ok && (
            <span className="hidden rounded-md bg-emerald-500/10 px-2 py-1 ring-1 ring-inset ring-emerald-500/25 sm:inline-flex">
              <LivePulse label="RSS LIVE" color="emerald" />
            </span>
          )}
          <span className="hidden rounded-md bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-slate-300 md:inline-block">
            {coinDesk.items.length} {en ? "articles" : "hír"}
          </span>
          <button
            onClick={onRefresh}
            disabled={isLoading}
            title={en ? "Refresh CoinDesk RSS" : "CoinDesk RSS frissítése"}
            aria-label={en ? "Refresh CoinDesk RSS" : "CoinDesk RSS frissítése"}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-orange-300" : ""}`} />
          </button>
        </div>
      }
    >
      {coinDesk.items.length === 0 ? (
        <EmptyState text={isLoading ? (en ? "Loading CoinDesk RSS…" : "CoinDesk hírek betöltése…") : en ? "No CoinDesk articles available." : "Nincs elérhető CoinDesk hír."} />
      ) : (
        <ul className="ta-scroll max-h-[780px] divide-y divide-white/[0.05] overflow-y-auto">
          {coinDesk.items.map((item) => {
            const isHit = highlightedId && item.id === highlightedId;
            return (
              <li
                key={item.id}
                data-alert-item-id={item.id}
                className={`px-4 py-3.5 transition-colors hover:bg-white/[0.025] ${isHit ? "ta-alert-flash" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    {isHit && (
                      <span className="rounded bg-cyan-400 px-1.5 py-0.2 font-mono text-[9px] font-extrabold text-slate-950">
                        {en ? "NEW" : "ÚJ"}
                      </span>
                    )}
                    <span className="rounded bg-orange-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-orange-300">
                      {item.category || "CoinDesk"}
                    </span>
                  </div>
                  {item.pubDate && (
                    <span className="font-mono text-[10px] text-slate-500">{item.pubDate.replace(/\s+\+0000$/, " UTC")}</span>
                  )}
                </div>

                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/cd mt-1.5 flex items-start justify-between gap-2 text-[13px] font-semibold leading-snug text-slate-100 transition-colors hover:text-orange-300"
                >
                  <span>{en ? item.title : item.titleHu || item.title}</span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover/cd:text-orange-300" />
                </a>

                {(item.descriptionHu || item.description) && (
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400">
                    {en ? item.description : item.descriptionHu || item.description}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}


/* ============================================================================
 * 13) DEDICATED TAB — TipRanks News (via Official Google News RSS Syndication)
 * ========================================================================== */
const TIPRANKS_TOPIC_CLS = {
  Crypto: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  "AI / Tech": "bg-violet-500/15 text-violet-300 border-violet-500/30",
  ETF: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  "Macro / Fed": "bg-amber-500/15 text-amber-300 border-amber-500/30",
  Markets: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
};

function TipRanksTab({ tipRanks, onRefresh, highlightedId = null, lang = "hu" }) {
  const en = lang === "en";
  const [topicFilter, setTopicFilter] = useState("all");
  const isLoading = tipRanks.status === "loading";

  useEffect(() => {
    if (highlightedId) setTopicFilter("all");
  }, [highlightedId]);

  const filtered = useMemo(() => {
    if (topicFilter === "all") return tipRanks.items;
    return tipRanks.items.filter((it) => it.topic === topicFilter);
  }, [tipRanks.items, topicFilter]);

  return (
    <Card
      title={en ? "TipRanks · Crypto, Tech, ETF & Macro News" : "TipRanks Hírek · Kriptó, Tech, ETF & Makró"}
      subtitle={
        en
          ? "Standard Google News RSS syndication (tipranks.com/news) · 15-min SQLite cache"
          : "Szabványos Google News RSS szindikáció (tipranks.com/news) · 15 perces SQLite cache"
      }
      icon={TrendingUp}
      iconClass="bg-indigo-500/15 text-indigo-300 ring-indigo-500/30"
      actions={
        <div className="flex items-center gap-2">
          {tipRanks.ok && (
            <span className="hidden rounded-md bg-emerald-500/10 px-2 py-1 ring-1 ring-inset ring-emerald-500/25 sm:inline-flex">
              <LivePulse label="RSS LIVE" color="emerald" />
            </span>
          )}
          <span className="hidden rounded-md bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-slate-300 md:inline-block">
            {filtered.length} {en ? "articles" : "cikk"}
          </span>
          <button
            onClick={onRefresh}
            disabled={isLoading}
            title={en ? "Refresh TipRanks RSS" : "TipRanks hírek frissítése"}
            aria-label={en ? "Refresh TipRanks RSS" : "TipRanks hírek frissítése"}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-indigo-300" : ""}`} />
          </button>
        </div>
      }
    >
      {/* Topic filter bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.05] px-4 py-2.5 text-[11px]">
        {[
          { id: "all", label: en ? "All" : "Összes" },
          { id: "Crypto", label: "Crypto" },
          { id: "AI / Tech", label: "AI / Tech" },
          { id: "ETF", label: "ETF" },
          { id: "Macro / Fed", label: "Macro / Fed" },
          { id: "Markets", label: en ? "Markets" : "Piacok" },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setTopicFilter(f.id)}
            className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${topicFilter === f.id
                ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-400/40"
                : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
              }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          text={
            isLoading
              ? en
                ? "Loading TipRanks news…"
                : "TipRanks hírek betöltése…"
              : en
                ? "No TipRanks articles match this filter."
                : "Nincs a szűrőnek megfelelő TipRanks cikk."
          }
        />
      ) : (
        <ul className="ta-scroll max-h-[780px] divide-y divide-white/[0.05] overflow-y-auto">
          {filtered.map((item) => {
            const topicCls = TIPRANKS_TOPIC_CLS[item.topic] || TIPRANKS_TOPIC_CLS.Markets;
            const isHit = highlightedId && item.id === highlightedId;
            return (
              <li
                key={item.id}
                data-alert-item-id={item.id}
                className={`px-4 py-3.5 transition-colors hover:bg-white/[0.025] ${isHit ? "ta-alert-flash" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    {isHit && (
                      <span className="rounded bg-cyan-400 px-1.5 py-0.2 font-mono text-[9px] font-extrabold text-slate-950">
                        {en ? "NEW" : "ÚJ"}
                      </span>
                    )}
                    <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                      TipRanks
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${topicCls}`}>
                      {item.topic || "Markets"}
                    </span>
                  </div>
                  {item.pubDate && (
                    <span className="font-mono text-[10px] text-slate-500">
                      {item.pubDate.replace(/\s+GMT$/, " UTC")}
                    </span>
                  )}
                </div>

                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/tr mt-1.5 flex items-start justify-between gap-2 text-[13px] font-semibold leading-snug text-slate-100 transition-colors hover:text-indigo-300"
                >
                  <span>{en ? item.title : item.titleHu || item.title}</span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 group-hover/tr:text-indigo-300" />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

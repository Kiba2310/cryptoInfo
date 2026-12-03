import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  Camera,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  ExternalLink,
  Flame,
  Gauge,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LineChart as LineChartIcon,
  MessageCircle,
  RefreshCw,
  Rocket,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Target,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import GlossaryInfo from "./GlossaryInfo.jsx";
import AltcoinScreenerPanel from "./AltcoinScreenerPanel.jsx";
import MicaArbitragePanel from "./MicaArbitragePanel.jsx";

const HOLDINGS_STORAGE_KEY = "ta_user_holdings_huf_v1";
const CAPITAL_STORAGE_KEY = "ta_capital_huf_v1";

const CARD_ICONS = {
  core: Layers,
  altcoins: Zap,
  defense: ShieldCheck,
  macro_derivatives: Flame,
};

const ACCENT_MAP = {
  cyan: {
    border: "hover:border-cyan-400/40",
    badge: "bg-cyan-500/10 text-cyan-300 ring-cyan-500/30",
    icon: "bg-cyan-500/15 text-cyan-300 ring-cyan-400/30",
    chip: "bg-cyan-500/[0.08] text-cyan-200 border-cyan-500/20",
  },
  violet: {
    border: "hover:border-violet-400/40",
    badge: "bg-violet-500/10 text-violet-300 ring-violet-500/30",
    icon: "bg-violet-500/15 text-violet-300 ring-violet-400/30",
    chip: "bg-violet-500/[0.08] text-violet-200 border-violet-500/20",
  },
  rose: {
    border: "hover:border-rose-400/40",
    badge: "bg-rose-500/10 text-rose-300 ring-rose-500/30",
    icon: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
    chip: "bg-rose-500/[0.08] text-rose-200 border-rose-500/20",
  },
  emerald: {
    border: "hover:border-emerald-400/40",
    badge: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
    icon: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/30",
    chip: "bg-emerald-500/[0.08] text-emerald-200 border-emerald-500/20",
  },
};

const SOURCE_BADGE_MAP = {
  ForexFactory: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  Macro: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  CoinMarketCal: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  CoinDesk: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  LunarCrush: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
  "Whale Alert": "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  Lookonchain: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  DeFiLlama: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

const fmtHuf = (n) =>
  typeof n === "number" && Number.isFinite(n)
    ? `${Math.round(n).toLocaleString("hu-HU")} Ft`
    : "—";

const fmtPrice = (n) => {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
  if (n >= 10) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
};

const fmtCompactUsd = (n) => {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
};

function loadInitialCapitalHuf() {
  try {
    const raw = localStorage.getItem(CAPITAL_STORAGE_KEY);
    if (raw && raw.trim() !== "") return raw;
  } catch {
    // ignore
  }
  return "1000000";
}

function loadInitialHoldings() {
  try {
    const raw = localStorage.getItem(HOLDINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        BTC: String(parsed.BTC ?? "0"),
        ETH: String(parsed.ETH ?? "0"),
        SOL: String(parsed.SOL ?? "0"),
        PEPE: String(parsed.PEPE ?? "0"),
        USDT: String(parsed.USDT ?? "0"),
      };
    }
  } catch {
    // ignore storage error
  }
  return { BTC: "0", ETH: "0", SOL: "0", PEPE: "0", USDT: "0" };
}

export default function DynamicPortfolioPage({ onBack, lang = "hu" }) {
  const en = lang === "en";
  const [activeTab, setActiveTab] = useState("alpha");
  const [data, setData] = useState(null);
  const [history, setHistory] = useState([]);
  const [fxRates, setFxRates] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingSnap, setSavingSnap] = useState(false);
  const [error, setError] = useState(null);
  const [capitalInput, setCapitalInput] = useState(loadInitialCapitalHuf);
  const [activeCardId, setActiveCardId] = useState("core");
  const [simpleModeCards, setSimpleModeCards] = useState({});
  const [holdings, setHoldings] = useState(loadInitialHoldings);
  const [useWalletAsCapital, setUseWalletAsCapital] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CAPITAL_STORAGE_KEY, capitalInput);
    } catch {
      // ignore
    }
  }, [capitalInput]);

  useEffect(() => {
    fetch("/api/fx/huf", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.ok && j.rates) setFxRates(j.rates);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HOLDINGS_STORAGE_KEY, JSON.stringify(holdings));
    } catch {
      // ignore
    }
  }, [holdings]);

  const toggleCardSimpleMode = useCallback((cardId, e) => {
    e.stopPropagation();
    setSimpleModeCards((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  }, []);

  const holdingsNumeric = useMemo(() => {
    const parse = (v) => {
      const n = parseFloat(String(v).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };
    const obj = {
      BTC: parse(holdings.BTC),
      ETH: parse(holdings.ETH),
      SOL: parse(holdings.SOL),
      PEPE: parse(holdings.PEPE),
      USDT: parse(holdings.USDT),
    };
    const total = obj.BTC + obj.ETH + obj.SOL + obj.PEPE + obj.USDT;
    return { ...obj, total };
  }, [holdings]);

  const capital = useMemo(() => {
    if (useWalletAsCapital && holdingsNumeric.total > 0) {
      return holdingsNumeric.total;
    }
    const n = parseFloat(String(capitalInput).replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [capitalInput, useWalletAsCapital, holdingsNumeric.total]);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/portfolio-scoring/history?limit=120", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.ok && Array.isArray(json.points)) {
        setHistory(json.points);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchScoring = useCallback(
    async (force = false, snapshot = false) => {
      if (snapshot) setSavingSnap(true);
      else setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (force) params.set("refresh", "1");
        if (snapshot) params.set("snapshot", "1");
        const qs = params.toString();
        const url = qs ? `/api/portfolio-scoring?${qs}` : "/api/portfolio-scoring";
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!json?.ok) throw new Error(json?.error || "Sikertelen kalkuláció");
        setData(json);
        await fetchHistory();
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
        setSavingSnap(false);
      }
    },
    [fetchHistory]
  );

  useEffect(() => {
    fetchScoring(false, false);
  }, [fetchScoring]);

  // Real-time dollar recalculation whenever capital changes
  const scaledTiers = useMemo(() => {
    if (!data?.tiers) return [];
    let remaining = Math.round(capital);
    return data.tiers.map((tier, idx) => {
      const tierUsd = idx === data.tiers.length - 1 ? remaining : Math.round((capital * tier.percent) / 100);
      remaining -= tierUsd;
      let assetRem = tierUsd;
      const assets = (tier.assets || []).map((a, aIdx) => {
        const w = typeof a.weightInTier === "number" ? a.weightInTier : 1 / tier.assets.length;
        const aUsd = aIdx === tier.assets.length - 1 ? assetRem : Math.round(tierUsd * w);
        assetRem -= aUsd;
        return {
          ...a,
          amountUsd: aUsd,
          percentOfPortfolio: Number(((aUsd / capital) * 100).toFixed(1)),
        };
      });
      return { ...tier, amountUsd: tierUsd, assets };
    });
  }, [data, capital]);

  // Target USD map per symbol (for Execution Plan & Rebalance Calculator)
  const targetBySymbol = useMemo(() => {
    const map = { BTC: 0, ETH: 0, SOL: 0, PEPE: 0, USDT: 0 };
    for (const tier of scaledTiers) {
      for (const a of tier.assets || []) {
        map[a.symbol] = (map[a.symbol] || 0) + a.amountUsd;
      }
    }
    return map;
  }, [scaledTiers]);

  // Rebalance actions comparing user's current HUF wallet vs Alpha Score target allocation
  const rebalanceRows = useMemo(() => {
    const baseTotal = holdingsNumeric.total > 0 ? holdingsNumeric.total : capital;
    const scaleFactor = capital > 0 ? baseTotal / capital : 0;
    const symbols = [
      { sym: "BTC", name: "Bitcoin", color: "#22d3ee" },
      { sym: "ETH", name: "Ethereum", color: "#38bdf8" },
      { sym: "SOL", name: "Solana", color: "#a78bfa" },
      { sym: "PEPE", name: "Pepe", color: "#c084fc" },
      { sym: "USDT", name: "Tether", color: "#34d399" },
    ];
    return symbols.map(({ sym, name, color }) => {
      const currentHuf = holdingsNumeric[sym] || 0;
      const targetHuf = Math.round((targetBySymbol[sym] || 0) * scaleFactor);
      const diffHuf = targetHuf - currentHuf;
      const currentPct = baseTotal > 0 ? (currentHuf / baseTotal) * 100 : 0;
      const targetPct = baseTotal > 0 ? (targetHuf / baseTotal) * 100 : 0;
      const threshold = Math.max(2000, baseTotal * 0.005);
      let action = "hold";
      if (diffHuf > threshold) action = "buy";
      else if (diffHuf < -threshold) action = "sell";
      return {
        sym,
        name,
        color,
        currentUsd: currentHuf,
        targetUsd: targetHuf,
        diffUsd: diffHuf,
        currentPct: Number(currentPct.toFixed(1)),
        targetPct: Number(targetPct.toFixed(1)),
        action,
      };
    });
  }, [holdingsNumeric, targetBySymbol, capital]);

  const radarData = useMemo(
    () =>
      (data?.pillars || []).map((p) => ({
        pillar: (en ? p.nameEn || p.name : p.name).split(" ")[0],
        fullName: en ? p.nameEn || p.name : p.name,
        pct: p.pct,
        score: p.score,
        max: p.max,
      })),
    [data, en]
  );

  const techList = useMemo(() => {
    if (!data?.technicals) return [];
    return [data.technicals.btc, data.technicals.eth, data.technicals.sol].filter(Boolean);
  }, [data]);

  const historyChartData = useMemo(
    () =>
      history.map((pt) => {
        const dt = new Date(pt.timestamp);
        const label = Number.isNaN(dt.getTime())
          ? pt.timestamp?.slice(5, 16)
          : dt.toLocaleString(en ? "en-US" : "hu-HU", {
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            });
        return {
          ...pt,
          label,
        };
      }),
    [history, en]
  );

  const shock = data?.eventShock;
  const orderbook = data?.orderbook;
  const executionPlan = data?.executionPlan || [];

  const shockStyle = useMemo(() => {
    const lvl = shock?.level || "low";
    if (lvl === "high")
      return {
        border: "border-rose-500/35",
        bg: "bg-rose-500/[0.07]",
        badge: "bg-rose-500/20 text-rose-200 ring-rose-500/40",
        bar: "bg-rose-400",
        text: "text-rose-300",
      };
    if (lvl === "elevated")
      return {
        border: "border-amber-500/35",
        bg: "bg-amber-500/[0.07]",
        badge: "bg-amber-500/20 text-amber-200 ring-amber-500/40",
        bar: "bg-amber-400",
        text: "text-amber-300",
      };
    return {
      border: "border-emerald-500/25",
      bg: "bg-emerald-500/[0.05]",
      badge: "bg-emerald-500/15 text-emerald-200 ring-emerald-500/30",
      bar: "bg-emerald-400",
      text: "text-emerald-300",
    };
  }, [shock]);

  return (
    <div className="mx-auto max-w-[1560px] px-3 py-6 sm:px-6">
      {/* Top Action Bar with Live Custom Capital ($) Input */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-slate-900/80 px-3.5 py-2 text-xs font-semibold text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {en ? "Back to Terminal Alpha" : "Vissza a Terminal Alpha nézetre"}
          </button>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          {/* Free Custom Capital (Ft / HUF) Input — no hardcoded presets */}
          <div className="flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-slate-900/90 px-3.5 py-1.5 text-xs focus-within:border-cyan-300">
            <span className="font-semibold text-slate-300">
              {en ? "My Capital (HUF):" : "Saját Tőke (Ft):"}
            </span>
            <input
              type="text"
              inputMode="numeric"
              placeholder={en ? "Enter amount…" : "Pl. 1000000"}
              value={useWalletAsCapital ? String(Math.round(holdingsNumeric.total)) : capitalInput}
              disabled={useWalletAsCapital}
              onChange={(e) => {
                const cleaned = e.target.value.replace(/[^0-9]/g, "");
                setCapitalInput(cleaned);
              }}
              className="w-32 bg-transparent text-right font-mono text-sm font-bold text-cyan-200 placeholder-slate-600 outline-none disabled:opacity-70"
            />
            <span className="font-mono text-xs font-bold text-cyan-400">Ft</span>
            {fxRates?.EUR && fxRates?.USD && (
              <span className="hidden border-l border-white/10 pl-2 font-mono text-[10px] text-slate-500 sm:inline">
                1€≈{Math.round(fxRates.EUR)} Ft · 1$≈{Math.round(fxRates.USD)} Ft
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => fetchScoring(true, false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {en ? "Live Recalculate" : "Élő újraszámolás"}
          </button>
        </div>
      </div>

      {/* Sub-Tab Switcher: Fő Portfólió (Alpha Motor) | Top 50 Altcoin Screener & Profit-Rotátor */}
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.08] bg-slate-900/75 p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("alpha")}
          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all sm:flex-none ${
            activeTab === "alpha"
              ? "bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-white ring-1 ring-inset ring-cyan-400/40 shadow-[0_0_20px_-8px_rgba(34,211,238,0.6)]"
              : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
          }`}
        >
          <LayoutDashboard className="h-4 w-4 text-cyan-300" />
          <span>{en ? "Main Portfolio (Alpha Engine)" : "Fő Portfólió (Alpha Motor)"}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("altcoins")}
          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all sm:flex-none ${
            activeTab === "altcoins"
              ? "bg-gradient-to-r from-violet-500/25 to-emerald-500/20 text-white ring-1 ring-inset ring-violet-400/45 shadow-[0_0_20px_-8px_rgba(167,139,250,0.6)]"
              : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
          }`}
        >
          <Rocket className="h-4 w-4 text-violet-300" />
          <span>
            {en
              ? "Top 50 Altcoin Screener & Profit Rotator"
              : "Top 50 Altcoin Screener & Profit-Rotátor"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("arbitrage")}
          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all sm:flex-none ${
            activeTab === "arbitrage"
              ? "bg-gradient-to-r from-emerald-500/25 to-cyan-500/20 text-white ring-1 ring-inset ring-emerald-400/45 shadow-[0_0_20px_-8px_rgba(52,211,153,0.6)]"
              : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
          }`}
        >
          <ArrowLeftRight className="h-4 w-4 text-emerald-300" />
          <span>
            {en ? "🇪🇺 MiCA Arbitrage Scanner" : "🇪🇺 MiCA Árbitrázs Scanner"}
          </span>
        </button>
      </div>

      {activeTab === "altcoins" ? (
        <AltcoinScreenerPanel lang={lang} />
      ) : activeTab === "arbitrage" ? (
        <MicaArbitragePanel lang={lang} fxRates={fxRates} />
      ) : error && !data ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
          Scoring Engine error: {error}
        </div>
      ) : !data ? (
        <div className="rounded-3xl border border-white/[0.07] bg-slate-900/80 p-12 text-center font-mono text-sm text-slate-400">
          {en
            ? "Running 5-pillar engine + Orderbook Depth + Omnichannel Shock Shield + ATR Execution Plan…"
            : "5-pilléres kvantitatív motor + Orderbook Depth + Omnichannel Shock Pajzs + ATR Végrehajtási Terv futtatása…"}
        </div>
      ) : (
        <>
          {/* 1) HERO: 0–100 ALPHA SCORE + REGIME + CONFIDENCE + LIVE TECHNICALS */}
          <section className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 shadow-2xl sm:p-8">
            <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-300">
                  <Cpu className="h-3.5 w-3.5" />
                  {en
                    ? "Institutional Multi-Factor Engine · 5 Pillars + Shock Shield + Orderbook"
                    : "Intézményi Multi-Faktoros Motor · 5 Pillér + Shock Pajzs + Orderbook"}
                </div>
                <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  {en ? "Daily Dynamic " : "Napi Dinamikus "}
                  <span className="bg-gradient-to-r from-cyan-300 via-violet-300 to-emerald-300 bg-clip-text text-transparent">
                    {en ? "Alpha Portfolio" : "Alpha Portfólió"}
                  </span>
                </h1>

                <p className="mt-3 rounded-2xl border border-white/[0.06] bg-slate-950/60 p-3.5 text-xs leading-relaxed text-slate-300 sm:text-sm">
                  <span className="mr-2 font-semibold text-cyan-300">
                    {en ? "Signal Breakdown:" : "Miért pont ennyi?"}
                  </span>
                  {en ? data.signal_breakdown_en || data.signal_breakdown : data.signal_breakdown}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 lg:col-span-5">
                <div className="col-span-3 rounded-2xl border border-white/[0.08] bg-slate-950/70 p-4">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.18em] text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Gauge className="h-3.5 w-3.5 text-cyan-300" />
                      Alpha Score <GlossaryInfo term="ALPHA_SCORE" lang={lang} />
                    </span>
                    <span className="rounded-md bg-violet-500/15 px-2 py-0.5 font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/30">
                      {en ? data.regimeEn || data.regime : data.regime}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="font-mono text-4xl font-bold text-white">{data.totalScore}</span>
                    <span className="font-mono text-sm text-slate-500">/ {data.maxScore}</span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-400 via-amber-300 to-emerald-400 transition-all duration-700"
                      style={{ width: `${Math.min(100, data.totalScore)}%` }}
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-slate-950/70 p-3">
                  <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-slate-500">
                    <span>{en ? "Confidence" : "Konfidencia"}</span>
                    <GlossaryInfo term="CONFIDENCE" lang={lang} />
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold text-cyan-300">{data.confidence}%</div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    {shock?.confidencePenalty > 0
                      ? `-${shock.confidencePenalty}% shock`
                      : en
                        ? "5-pillar consensus"
                        : "5 pillér egyetértés"}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-slate-950/70 p-3">
                  <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.14em] text-slate-500">
                    <span>Shock</span>
                    <GlossaryInfo term="SHOCK_INDEX" lang={lang} />
                  </div>
                  <div className={`mt-1 font-mono text-xl font-bold ${shockStyle.text}`}>
                    {shock?.riskIndex ?? 0}
                    <span className="text-xs font-normal text-slate-500">/100</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-500">
                    {(shock?.catalysts || []).length} {en ? "signals" : "jelzés"}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-slate-950/70 p-3">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-slate-500">
                    {en ? "Capital (HUF)" : "Tőke (Ft)"}
                  </div>
                  <div className="mt-1 truncate font-mono text-base font-bold text-emerald-300 sm:text-lg">{fmtHuf(capital)}</div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-500">
                    {useWalletAsCapital ? (en ? "Wallet synced" : "Tárcából") : en ? "Live scaled" : "Élő skálázás"}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Technicals Strip */}
            {techList.length > 0 && (
              <div className="mt-5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {techList.map((t) => (
                  <div key={t.symbol} className="rounded-2xl border border-white/[0.06] bg-slate-950/60 px-3.5 py-2.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="font-sans text-xs font-bold text-white">
                        {t.symbol} · ${t.price.toLocaleString("en-US")}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] ${t.macdBullish ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                        {t.macdBullish ? (en ? "MACD Bull" : "MACD Bika") : en ? "MACD Bear" : "MACD Medve"}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1">SMA20: ${t.sma20.toLocaleString("en-US")} <GlossaryInfo term="SMA20" lang={lang} /></span>
                      <span className="inline-flex items-center gap-1">SMA50: ${t.sma50.toLocaleString("en-US")} <GlossaryInfo term="SMA50" lang={lang} /></span>
                      <span className={`inline-flex items-center gap-1 ${t.aboveSma200 ? "text-emerald-300" : "text-rose-300"}`}>
                        SMA200: ${t.sma200.toLocaleString("en-US")} <GlossaryInfo term="SMA200" lang={lang} />
                      </span>
                      <span className="inline-flex items-center gap-1">MACD <GlossaryInfo term="MACD" lang={lang} /></span>
                      <span className="inline-flex items-center gap-1">RSI: {t.rsi14} <GlossaryInfo term="RSI" lang={lang} /></span>
                      <span className="inline-flex items-center gap-1">ATR: {t.atrPct}% <GlossaryInfo term="ATR" lang={lang} /></span>
                      {t.bbSqueeze && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          BB Squeeze <GlossaryInfo term="BB_SQUEEZE" lang={lang} />
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2) MODUL 1 & MODUL 2: OMNICHANNEL EVENT & SHOCK SHIELD + ORDERBOOK LIQUIDITY */}
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            {/* MODUL 1: Omnichannel Event & Shock Pajzs + Aktív Katalizátorok */}
            <div className={`rounded-3xl border p-6 lg:col-span-7 ${shockStyle.border} ${shockStyle.bg}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className={`h-4 w-4 ${shockStyle.text}`} />
                  <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-white">
                    {en ? "Omnichannel Event & Shock Shield" : "Omnichannel Event & Shock Pajzs"}
                  </h2>
                  <GlossaryInfo term="SHOCK_INDEX" lang={lang} />
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ring-1 ring-inset ${shockStyle.badge}`}>
                    {shock?.riskIndex ?? 0} / 100 · {en ? shock?.labelEn : shock?.labelHu}
                  </span>
                </div>
              </div>

              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-900">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${shockStyle.bar}`}
                  style={{ width: `${Math.min(100, shock?.riskIndex ?? 0)}%` }}
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>
                  {en
                    ? "Fused live feeds: Forex Factory · Macro · CoinMarketCal · CoinDesk · LunarCrush · Whale Alert · Lookonchain · DeFiLlama"
                    : "Összefésült források: Forex Factory · Makró · CoinMarketCal · CoinDesk · LunarCrush · Whale Alert · Lookonchain · DeFiLlama"}
                </span>
                {(shock?.altTrimPct > 0 || shock?.confidencePenalty > 0) && (
                  <span className="font-mono text-amber-300">
                    {en
                      ? `Auto-Shield: -${shock.confidencePenalty}% conf · -${shock.altTrimPct}% alt`
                      : `Automata pajzs: -${shock.confidencePenalty}% konf. · -${shock.altTrimPct}% altcoin`}
                  </span>
                )}
              </div>

              {/* Aktív Piaci Katalizátorok listája */}
              <div className="mt-4">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  {en ? "Active Market Catalysts" : "Aktív Piaci Katalizátorok"}
                </div>
                {(shock?.catalysts || []).length === 0 ? (
                  <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/20 bg-slate-950/50 px-3.5 py-3 text-xs text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    {en
                      ? "No critical shock catalysts detected across the next 48h macro calendar, breaking news, or whale flows."
                      : "Nincs kritikus piaci sokk-katalizátor a következő 48 óra makró naptárában, a hírekben vagy a bálna-mozgásokban."}
                  </div>
                ) : (
                  <div className="ta-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
                    {shock.catalysts.map((cat, idx) => {
                      const srcCls =
                        SOURCE_BADGE_MAP[cat.source] || "bg-slate-800 text-slate-300 border-white/10";
                      const sevDot =
                        cat.severity === "high"
                          ? "bg-rose-400"
                          : cat.severity === "positive"
                            ? "bg-emerald-400"
                            : "bg-amber-400";
                      const deltaCls =
                        cat.riskDelta > 0 ? "text-rose-300" : "text-emerald-300";
                      return (
                        <div
                          key={`${cat.source}-${idx}`}
                          className="flex items-start justify-between gap-2.5 rounded-xl border border-white/[0.06] bg-slate-950/65 px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${sevDot}`} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${srcCls}`}>
                                  [{cat.source}]
                                </span>
                                {cat.url ? (
                                  <a
                                    href={cat.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-slate-200 hover:text-cyan-300"
                                  >
                                    <span className="leading-snug">{en ? cat.titleEn : cat.title}</span>
                                    <ExternalLink className="h-3 w-3 shrink-0 text-slate-500" />
                                  </a>
                                ) : (
                                  <span className="leading-snug text-slate-200">
                                    {en ? cat.titleEn : cat.title}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <span className={`shrink-0 font-mono text-[10px] font-bold ${deltaCls}`}>
                            {cat.riskDelta > 0 ? `+${cat.riskDelta}` : cat.riskDelta}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* MODUL 2: Likviditási Orderbook Egyensúly (Binance Spot Depth ±2%) */}
            <div className="flex flex-col justify-between rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 lg:col-span-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-cyan-300" />
                    <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-white">
                      {en ? "Orderbook Liquidity (±2%)" : "Orderbook Likviditás (±2%)"}
                    </h2>
                    <GlossaryInfo term="ORDERBOOK_IMB" lang={lang} />
                  </div>
                  <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                    Binance Spot · 60s cache
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-400">
                  {en ? orderbook?.summaryEn : orderbook?.summaryHu}
                </p>

                <div className="mt-4 space-y-3.5">
                  {[orderbook?.btc, orderbook?.eth].filter(Boolean).map((ob) => {
                    const imbPos = ob.imbalancePct >= 0;
                    const badgeCls =
                      ob.wallSignal === "strong_bid"
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        : ob.wallSignal === "strong_ask"
                          ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                          : "bg-slate-800/80 text-slate-300 border-white/10";
                    return (
                      <div key={ob.symbol} className="rounded-2xl border border-white/[0.06] bg-slate-950/65 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold text-white">{ob.symbol}/USDT</span>
                            <span className="font-mono text-[11px] text-slate-400">{fmtPrice(ob.midPrice)}</span>
                          </div>
                          <span className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}>
                            {en ? ob.labelEn : ob.labelHu}
                          </span>
                        </div>

                        {/* Bid vs Ask visual bar */}
                        <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="bg-gradient-to-r from-emerald-500 to-emerald-400 transition-all duration-700"
                            style={{ width: `${ob.bidRatioPct}%` }}
                          />
                          <div
                            className="bg-gradient-to-r from-rose-400 to-rose-500 transition-all duration-700"
                            style={{ width: `${ob.askRatioPct}%` }}
                          />
                        </div>

                        <div className="mt-2 flex items-center justify-between font-mono text-[11px]">
                          <span className="text-emerald-300">
                            Bid: {fmtCompactUsd(ob.bidUsd)} ({ob.bidRatioPct}%)
                          </span>
                          <span className={`font-bold ${imbPos ? "text-emerald-300" : "text-rose-300"}`}>
                            Imb {ob.imbalancePct >= 0 ? `+${ob.imbalancePct}%` : `${ob.imbalancePct}%`}
                          </span>
                          <span className="text-rose-300">
                            Ask: {fmtCompactUsd(ob.askUsd)} ({ob.askRatioPct}%)
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between rounded-xl border border-white/[0.06] bg-slate-950/50 px-3.5 py-2.5 font-mono text-[11px] text-slate-400">
                <span>{en ? "Combined ±2% Imbalance" : "Összesített ±2% Imbalance"}</span>
                <span className={`font-bold ${(orderbook?.combinedImbalancePct || 0) >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  {(orderbook?.combinedImbalancePct || 0) >= 0
                    ? `+${orderbook?.combinedImbalancePct || 0}%`
                    : `${orderbook?.combinedImbalancePct || 0}%`}
                </span>
              </div>
            </div>
          </section>

          {/* 3) 5-PILLAR RADAR + BARS BREAKDOWN */}
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 lg:col-span-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                <Activity className="h-4 w-4" />
                {en ? "5-Pillar Radar (%)" : "5-Pilléres Radar (%)"}
              </div>
              <div className="mt-2 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                    <PolarGrid stroke="rgba(148,163,184,0.15)" />
                    <PolarAngleAxis dataKey="pillar" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                    <ChartTooltip
                      content={({ active, payload }) =>
                        active && payload?.[0] ? (
                          <div className="rounded-xl border border-white/10 bg-slate-950/95 px-3 py-2 font-mono text-xs text-slate-100 shadow-xl">
                            <div className="font-sans font-semibold">{payload[0].payload.fullName}</div>
                            <div className="text-cyan-300">
                              {payload[0].payload.score} / {payload[0].payload.max} pt ({payload[0].payload.pct}%)
                            </div>
                          </div>
                        ) : null
                      }
                    />
                    <Radar dataKey="pct" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.25} strokeWidth={2} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 lg:col-span-8">
              <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                <span>{en ? "Pillar Score Breakdown (0–100)" : "Pillérenkénti pontszám bontás (0–100)"}</span>
                <span className="font-mono text-cyan-300">
                  {en ? "Total:" : "Összesen:"} {data.totalScore} / 100
                </span>
              </div>
              {(data.pillars || []).map((p) => {
                const barCls = p.pct >= 65 ? "bg-emerald-400" : p.pct >= 40 ? "bg-cyan-400" : "bg-rose-400";
                return (
                  <div key={p.key} className="rounded-2xl border border-white/[0.06] bg-slate-950/60 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">{en ? p.nameEn || p.name : p.name}</span>
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <span className="text-slate-500">{p.pct}%</span>
                        <span className="font-bold text-white">
                          {p.score} <span className="font-normal text-slate-500">/ {p.max} pt</span>
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                      <div className={`h-full rounded-full transition-all duration-500 ${barCls}`} style={{ width: `${p.pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-cyan-300">{p.metric}</span>
                      <span className="text-slate-500">{p.detail}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4) PORTFOLIO ALLOCATION VISUAL SECTION */}
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="flex flex-col justify-between rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 lg:col-span-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  <Coins className="h-4 w-4 text-cyan-300" />
                  {en ? "Allocation Split" : "Allokációs Megoszlás"}
                </div>
                <h2 className="mt-1 text-lg font-bold text-white">
                  {fmtHuf(capital)} {en ? "Dynamic Portfolio" : "Dinamikus Portfólió"}
                </h2>
              </div>

              <div className="relative my-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={scaledTiers}
                      dataKey="percent"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={92}
                      paddingAngle={4}
                      stroke="none"
                    >
                      {scaledTiers.map((tier) => (
                        <Cell key={tier.id} fill={tier.color} />
                      ))}
                    </Pie>
                    <ChartTooltip
                      content={({ active, payload }) =>
                        active && payload?.[0] ? (
                          <div className="rounded-xl border border-white/10 bg-slate-950/95 px-3 py-2 font-mono text-xs text-slate-100 shadow-xl">
                            <div className="font-sans font-semibold">
                              {en ? payload[0].payload.nameEn || payload[0].payload.name : payload[0].payload.name}
                            </div>
                            <div className="mt-0.5 text-cyan-300">
                              {payload[0].payload.percent}% · {fmtHuf(payload[0].payload.amountUsd)}
                            </div>
                          </div>
                        ) : null
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
                  <span className="font-mono text-base font-bold text-white sm:text-lg">{fmtHuf(capital)}</span>
                  <span className="text-[10px] uppercase tracking-widest text-slate-500">
                    {en ? "100% Allocated" : "100% Allokálva"}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-white/[0.06] pt-4">
                {scaledTiers.map((t) => (
                  <div key={t.id} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-slate-300">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
                      {en ? t.nameEn || t.name : t.name}
                    </span>
                    <span className="font-mono font-semibold text-white">
                      {t.percent}% · {fmtHuf(t.amountUsd)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-4 lg:col-span-8">
              {scaledTiers.map((tier) => (
                <div
                  key={tier.id}
                  className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-5 transition-all duration-300 hover:border-white/[0.16]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="h-3 w-3 rounded-full" style={{ background: tier.color }} />
                        <h3 className="text-base font-bold text-white">
                          {tier.percent}% {en ? tier.nameEn || tier.name : tier.name}
                        </h3>
                        <span className="rounded-lg bg-white/[0.05] px-2.5 py-0.5 font-mono text-xs font-bold text-slate-100">
                          {fmtHuf(tier.amountUsd)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {en ? tier.subtitleEn || tier.subtitle : tier.subtitle}
                      </p>
                    </div>

                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
                      <Clock className="h-3.5 w-3.5 text-amber-300" />
                      <span>
                        {en ? "Horizon:" : "Tartási időtáv:"} {en ? tier.horizonEn || tier.horizon : tier.horizon}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-950">
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${tier.percent}%`, background: tier.color }} />
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {tier.assets.map((a) => (
                      <div
                        key={a.symbol}
                        className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-slate-950/60 px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-bold text-slate-950"
                            style={{ background: tier.color }}
                          >
                            {a.symbol}
                          </span>
                          <div>
                            <div className="text-xs font-semibold text-slate-100">{a.name}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {en ? `${a.percentOfPortfolio}% of portfolio` : `Portfólió ${a.percentOfPortfolio}%-a`}
                            </div>
                          </div>
                        </div>
                        <div className="font-mono text-sm font-bold text-white">{fmtHuf(a.amountUsd)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 5) MODUL 3: ATR-ALAPÚ VÉGREHAJTÁSI TERV (3-Lépcsős DCA, Stop-Loss & R:R) */}
          {executionPlan.length > 0 && (
            <section className="mt-6 rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                    <Target className="h-4 w-4" />
                    {en ? "ATR Execution Plan · 3-Step DCA & R:R" : "ATR-Alapú Végrehajtási Terv · 3-Lépcsős DCA & R:R"}
                    <GlossaryInfo term="DCA_ZONES" lang={lang} />
                  </div>
                  <h2 className="mt-1 text-xl font-bold text-white">
                    {en
                      ? "Staged Limit Zones, Technical Invalidation & Take-Profit Targets"
                      : "3-Lépcsős Limit Beszállók, Technikai Invalidáció (Stop-Loss) & Célárak"}
                  </h2>
                </div>
                <span className="rounded-xl border border-white/[0.08] bg-slate-950/70 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                  40% Spot · 30% (-1×ATR) · 30% (-2×ATR)
                </span>
              </div>

              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-[0.14em] text-slate-400">
                      <th className="pb-3 pr-3">{en ? "Asset / Alloc" : "Eszköz / Tőke"}</th>
                      <th className="pb-3 pr-3">{en ? "Step 1 (40% Spot)" : "1. kör (40% Piaci)"}</th>
                      <th className="pb-3 pr-3">{en ? "Step 2 (30% -1×ATR)" : "2. kör (30% -1×ATR)"}</th>
                      <th className="pb-3 pr-3">{en ? "Step 3 (30% -2×ATR)" : "3. kör (30% -2×ATR)"}</th>
                      <th className="pb-3 pr-3">
                        <span className="inline-flex items-center gap-1">
                          {en ? "Stop-Loss" : "Invalidáció (SL)"} <GlossaryInfo term="INVALIDATION" lang={lang} />
                        </span>
                      </th>
                      <th className="pb-3 pr-3">TP 1 / TP 2</th>
                      <th className="pb-3 text-right">
                        <span className="inline-flex items-center gap-1">
                          R:R <GlossaryInfo term="RR_RATIO" lang={lang} />
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] font-mono">
                    {executionPlan.map((p) => {
                      const assetUsd = targetBySymbol[p.symbol] || 0;
                      const s1Usd = Math.round(assetUsd * 0.4);
                      const s2Usd = Math.round(assetUsd * 0.3);
                      const s3Usd = Math.max(0, assetUsd - s1Usd - s2Usd);
                      const stepUsds = [s1Usd, s2Usd, s3Usd];
                      return (
                        <tr key={p.symbol} className="transition-colors hover:bg-white/[0.02]">
                          <td className="py-3.5 pr-3">
                            <div className="font-sans text-sm font-bold text-white">{p.symbol}</div>
                            <div className="text-[11px] text-cyan-300">{fmtHuf(assetUsd)}</div>
                            <div className="text-[10px] text-slate-500">ATR14: {fmtPrice(p.atr14)} ({p.atrPct}%)</div>
                          </td>
                          {p.dcaSteps.map((st, sIdx) => (
                            <td key={st.step} className="py-3.5 pr-3">
                              <div className="text-sm font-bold text-slate-100">{fmtPrice(st.price)}</div>
                              <div className="text-[11px] text-emerald-300">{fmtHuf(stepUsds[sIdx])}</div>
                              <div className="text-[10px] text-slate-500">{st.formula}</div>
                            </td>
                          ))}
                          <td className="py-3.5 pr-3">
                            <div className="text-sm font-bold text-rose-300">{fmtPrice(p.stopLoss)}</div>
                            <div className="text-[10px] text-rose-400/80">-{p.riskPct}% vs avg</div>
                          </td>
                          <td className="py-3.5 pr-3">
                            <div className="text-xs font-bold text-emerald-300">
                              TP1: {fmtPrice(p.tp1)} <span className="text-[10px] font-normal text-emerald-400/75">(+{p.tp1Pct}%)</span>
                            </div>
                            <div className="mt-0.5 text-xs font-bold text-cyan-300">
                              TP2: {fmtPrice(p.tp2)} <span className="text-[10px] font-normal text-cyan-400/75">(+{p.tp2Pct}%)</span>
                            </div>
                          </td>
                          <td className="py-3.5 text-right">
                            <span className="inline-flex rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1 text-xs font-bold text-cyan-200">
                              {p.rrLabel}
                            </span>
                            <div className="mt-1 text-[10px] text-slate-500">TP1: 1 : {p.rr1.toFixed(1)}</div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 6) MODUL 4 & MODUL 5: ALPHA SCORE HISTORY CHART + MY WALLET REBALANCE CALCULATOR */}
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            {/* MODUL 4: Alpha Score Snapshot History & Validációs Grafikon */}
            <div className="flex flex-col justify-between rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">
                      <LineChartIcon className="h-4 w-4" />
                      {en ? "Alpha Score vs. BTC Validation History" : "Alpha Score vs. BTC Validációs Grafikon"}
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-white">
                      {en ? "SQLite 4-Hour Snapshot Tracker" : "4 Órás SQLite Pillanatkép Követés"}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchScoring(true, true)}
                    disabled={savingSnap}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/30 bg-violet-500/15 px-3 py-1.5 text-[11px] font-semibold text-violet-200 transition-colors hover:bg-violet-500/25 disabled:opacity-50"
                  >
                    <Camera className={`h-3.5 w-3.5 ${savingSnap ? "animate-pulse" : ""}`} />
                    {en ? "Save Snapshot Now" : "Pillanatkép mentése"}
                  </button>
                </div>

                <div className="mt-4 h-72 w-full">
                  {historyChartData.length === 0 ? (
                    <div className="flex h-full items-center justify-center rounded-2xl border border-white/[0.06] bg-slate-950/60 font-mono text-xs text-slate-500">
                      {en ? "Collecting first SQLite snapshot…" : "Első SQLite pillanatkép gyűjtése…"}
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={historyChartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="btcHistGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                        <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                        <YAxis
                          yAxisId="btc"
                          orientation="left"
                          domain={["auto", "auto"]}
                          tick={{ fill: "#22d3ee", fontSize: 10 }}
                          tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                          width={52}
                        />
                        <YAxis
                          yAxisId="score"
                          orientation="right"
                          domain={[0, 100]}
                          tick={{ fill: "#a78bfa", fontSize: 10 }}
                          width={34}
                        />
                        <ChartTooltip
                          content={({ active, payload }) =>
                            active && payload?.length ? (
                              <div className="rounded-xl border border-white/10 bg-slate-950/95 px-3 py-2 font-mono text-xs text-slate-100 shadow-xl">
                                <div className="mb-1 text-[10px] text-slate-400">{payload[0].payload.label}</div>
                                <div className="text-cyan-300">BTC: {fmtPrice(payload[0].payload.btcPrice)}</div>
                                <div className="text-violet-300">
                                  Alpha Score: {payload[0].payload.alphaScore}/100 ({payload[0].payload.confidence}%)
                                </div>
                                <div className="mt-0.5 text-[10px] text-slate-400">
                                  {payload[0].payload.regime} · {payload[0].payload.allocCore}/{payload[0].payload.allocAlt}/{payload[0].payload.allocStable}%
                                </div>
                              </div>
                            ) : null
                          }
                        />
                        <Area
                          yAxisId="btc"
                          type="monotone"
                          dataKey="btcPrice"
                          stroke="#22d3ee"
                          strokeWidth={2}
                          fill="url(#btcHistGrad)"
                          dot={{ r: 3, fill: "#22d3ee" }}
                        />
                        <Line
                          yAxisId="score"
                          type="monotone"
                          dataKey="alphaScore"
                          stroke="#a78bfa"
                          strokeWidth={2.5}
                          dot={{ r: 3.5, fill: "#a78bfa" }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 font-mono text-[11px] text-slate-400">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5 text-cyan-300">
                    <span className="h-2 w-2 rounded-full bg-cyan-400" /> BTC ($ · bal tengely)
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-violet-300">
                    <span className="h-2 w-2 rounded-full bg-violet-400" /> Alpha Score (0–100 · jobb tengely)
                  </span>
                </div>
                <span>
                  {historyChartData.length} {en ? "snapshots in SQLite" : "mentett pillanatkép (SQLite)"}
                </span>
              </div>
            </div>

            {/* MODUL 5: Saját Tárca & Élő Rebalance Kalkulátor */}
            <div className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">
                    <Wallet className="h-4 w-4" />
                    {en ? "My Wallet & Rebalance Calculator" : "Jelenlegi Tárcám & Rebalance Kalkulátor"}
                    <GlossaryInfo term="REBALANCE" lang={lang} />
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {en ? "Saved in localStorage (HUF)" : "Forintban megadható · automatikusan mentve (localStorage)"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setUseWalletAsCapital((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    useWalletAsCapital
                      ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                      : "border-white/10 bg-slate-950/70 text-slate-300 hover:border-cyan-400/40"
                  }`}
                >
                  <Scale className="h-3.5 w-3.5" />
                  {useWalletAsCapital
                    ? en
                      ? "Wallet = Capital (ON)"
                      : "Tárcám = Tőke (BE)"
                    : en
                      ? "Use Wallet Total"
                      : "Tárcám összege legyen a tőke"}
                </button>
              </div>

              {/* Editable HUF holdings grid */}
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                {["BTC", "ETH", "SOL", "PEPE", "USDT"].map((sym) => (
                  <label
                    key={sym}
                    className="rounded-xl border border-white/[0.07] bg-slate-950/70 px-2.5 py-2 focus-within:border-cyan-400/50"
                  >
                    <span className="block font-mono text-[10px] font-bold text-slate-400">{sym} (Ft)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={holdings[sym]}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^0-9]/g, "");
                        setHoldings((prev) => ({ ...prev, [sym]: cleaned }));
                      }}
                      className="mt-1 w-full bg-transparent font-mono text-xs font-bold text-white outline-none"
                    />
                  </label>
                ))}
              </div>

              <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.06] bg-slate-950/60 px-3 py-2 font-mono text-xs">
                <span className="text-slate-400">{en ? "Total Wallet Value:" : "Tárca összértéke:"}</span>
                <span className="font-bold text-emerald-300">{fmtHuf(holdingsNumeric.total)}</span>
              </div>

              {/* Actionable Rebalance list */}
              <div className="mt-3.5 space-y-2">
                {rebalanceRows.map((row) => {
                  const isBuy = row.action === "buy";
                  const isSell = row.action === "sell";
                  const actionCls = isBuy
                    ? "border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-200"
                    : isSell
                      ? "border-rose-500/25 bg-rose-500/[0.07] text-rose-200"
                      : "border-white/[0.06] bg-slate-950/50 text-slate-300";
                  const actionText = isBuy
                    ? en
                      ? `Buy +${fmtHuf(row.diffUsd)} ${row.sym}`
                      : `Vásárolj +${fmtHuf(row.diffUsd)} ${row.sym}-t`
                    : isSell
                      ? en
                        ? `Sell -${fmtHuf(Math.abs(row.diffUsd))} ${row.sym}`
                        : `Adj el -${fmtHuf(Math.abs(row.diffUsd))} ${row.sym}-t`
                      : en
                        ? `Hold current ${row.sym} position`
                        : `Tartsd meg a jelenlegi ${row.sym} pozíciót`;
                  return (
                    <div
                      key={row.sym}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${actionCls}`}
                    >
                      <div className="flex items-center gap-2">
                        {isBuy ? (
                          <ArrowUpRight className="h-4 w-4 shrink-0 text-emerald-400" />
                        ) : isSell ? (
                          <ArrowDownRight className="h-4 w-4 shrink-0 text-rose-400" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <div>
                          <div className="font-semibold">{actionText}</div>
                          <div className="font-mono text-[10px] opacity-75">
                            {row.currentPct}% ({fmtHuf(row.currentUsd)}) → {row.targetPct}% ({fmtHuf(row.targetUsd)})
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] font-bold">
                        {row.diffUsd >= 0 ? `+${fmtHuf(row.diffUsd)}` : `-${fmtHuf(Math.abs(row.diffUsd))}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 7) BACKEND-GENERATED REASONING CARDS (SZAKMAI / KONYHANYELV + HU / EN) */}
          <section className="mt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                  <TrendingUp className="h-4 w-4" />
                  {en ? "Quantitative Analyst Cards (Live Backend JSON)" : "Kvantitatív Elemzői Kártyák (Élő Backend JSON)"}
                </div>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
                  {en ? "Data-Driven Allocation Reasoning" : "Adatalapú Szakmai Indoklás"}
                </h2>
              </div>
              <span className="font-mono text-xs text-slate-500">
                {en ? "Updated:" : "Frissítve:"} {new Date(data.generatedAt).toLocaleTimeString(en ? "en-US" : "hu-HU")}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {(data.reasoning_cards || []).map((card) => {
                const Icon = CARD_ICONS[card.id] || Layers;
                const style = ACCENT_MAP[card.accent] || ACCENT_MAP.cyan;
                const isActive = activeCardId === card.id;
                const isSimple = Boolean(simpleModeCards[card.id]);
                const displayBadge = en ? card.badgeEn || card.badge : card.badge;
                const displayTitle = isSimple
                  ? en
                    ? card.simpleTitleEn || card.simpleTitle || card.title
                    : card.simpleTitle || card.title
                  : en
                    ? card.titleEn || card.title
                    : card.title;
                const displayBody = isSimple
                  ? en
                    ? card.simpleBodyEn || card.simpleBody || card.body
                    : card.simpleBody || card.body
                  : en
                    ? card.bodyEn || card.body
                    : card.body;

                return (
                  <article
                    key={card.id}
                    onClick={() => setActiveCardId(card.id)}
                    className={`group cursor-pointer rounded-3xl border bg-slate-900/80 p-6 transition-all duration-300 hover:-translate-y-1 ${style.border} ${
                      isActive ? "border-white/20 shadow-[0_0_32px_-12px_rgba(34,211,238,0.45)]" : "border-white/[0.07]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider ring-1 ring-inset ${style.badge}`}>
                        {displayBadge}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => toggleCardSimpleMode(card.id, e)}
                          title={
                            isSimple
                              ? en
                                ? "Switch to institutional analyst wording"
                                : "Váltás szakmai elemzői megfogalmazásra"
                              : en
                                ? "Switch to plain-language explanation"
                                : "Váltás közérthető, konyhanyelves magyarázatra"
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                            isSimple
                              ? "border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                              : "border-white/[0.1] bg-slate-950/70 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
                          }`}
                        >
                          {isSimple ? (
                            <>
                              <MessageCircle className="h-3.5 w-3.5 text-amber-300" />
                              {en ? "Plain Language" : "Konyhanyelv"}
                            </>
                          ) : (
                            <>
                              <GraduationCap className="h-3.5 w-3.5 text-cyan-300" />
                              {en ? "Analyst" : "Szakmai"}
                            </>
                          )}
                        </button>
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 transition-transform duration-300 group-hover:scale-110 ${style.icon}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                      </div>
                    </div>

                    <h3 className="mt-4 text-lg font-bold leading-snug text-white">{displayTitle}</h3>

                    {Array.isArray(card.highlights) && card.highlights.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {card.highlights.map((h) => (
                          <span key={h} className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${style.chip}`}>
                            {h}
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="mt-4 text-sm leading-relaxed text-slate-300">{displayBody}</p>
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

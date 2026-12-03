import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Filter,
  Flame,
  RefreshCw,
  Rocket,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import GlossaryInfo from "./GlossaryInfo.jsx";

const PROFIT_HUF_KEY = "ta_alt_profit_huf_v1";

const fmtHuf = (n) =>
  typeof n === "number" && Number.isFinite(n)
    ? `${Math.round(n).toLocaleString("hu-HU")} Ft`
    : "—";

const fmtPrice = (n) => {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 1 })}`;
  if (n >= 1) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (n >= 0.01) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
  if (n >= 0.0001) return `$${n.toFixed(6)}`;
  return `$${n.toFixed(8)}`;
};

const TIER_STYLES = {
  large_cap: {
    badge: "bg-cyan-500/15 text-cyan-200 border-cyan-500/30",
    bar: "bg-cyan-400",
    accent: "text-cyan-300",
    pct: 55,
  },
  mid_cap: {
    badge: "bg-violet-500/15 text-violet-200 border-violet-500/30",
    bar: "bg-violet-400",
    accent: "text-violet-300",
    pct: 35,
  },
  high_beta: {
    badge: "bg-amber-500/15 text-amber-200 border-amber-500/30",
    bar: "bg-amber-400",
    accent: "text-amber-300",
    pct: 10,
  },
};

export default function AltcoinScreenerPanel({ lang = "hu" }) {
  const en = lang === "en";
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [profitInput, setProfitInput] = useState(() => {
    try {
      const saved = localStorage.getItem(PROFIT_HUF_KEY);
      if (saved && saved.trim() !== "") return saved;
    } catch {
      // ignore
    }
    return "500000";
  });
  const [activeFilter, setActiveFilter] = useState("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(PROFIT_HUF_KEY, profitInput);
    } catch {
      // ignore
    }
  }, [profitInput]);

  const profitUsd = useMemo(() => {
    const n = parseFloat(String(profitInput).replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [profitInput]);

  const fetchScreener = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const url = force
        ? "/api/portfolio-scoring/altcoin-screener?refresh=1"
        : "/api/portfolio-scoring/altcoin-screener";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json?.ok) throw new Error(json?.error || "Screener hiba");
      setData(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchScreener(false);
  }, [fetchScreener]);

  // 55% Large Cap / 35% Mid Cap / 10% High Beta Profit-Rotator allocation
  const rotationPlan = useMemo(() => {
    const coins = data?.coins || [];
    if (!coins.length) return [];

    const buckets = [
      {
        key: "large_cap",
        nameHu: "Large Cap (Top 10–20)",
        nameEn: "Large Cap (Top 10–20)",
        subHu: "Altcoin alapréteg · 55%",
        subEn: "Core Altcoin Layer · 55%",
        pct: 55,
        pickCount: 2,
      },
      {
        key: "mid_cap",
        nameHu: "Mid Cap (Top 21–50)",
        nameEn: "Mid Cap (Top 21–50)",
        subHu: "Növekedési & narratíva motor · 35%",
        subEn: "Growth & Narrative Engine · 35%",
        pct: 35,
        pickCount: 2,
      },
      {
        key: "high_beta",
        nameHu: "High Beta / Narratíva",
        nameEn: "High Beta / Narrative",
        subHu: "AI, DeFi, RWA, Gaming, Meme · 10%",
        subEn: "AI, DeFi, RWA, Gaming, Meme · 10%",
        pct: 10,
        pickCount: 1,
      },
    ];

    let remTotal = Math.round(profitUsd);
    return buckets.map((b, idx) => {
      const bucketUsd = idx === buckets.length - 1 ? remTotal : Math.round((profitUsd * b.pct) / 100);
      remTotal -= bucketUsd;

      // Prefer Binance Spot listed top scorers in each tier
      const tierCoins = coins.filter((c) => c.tier === b.key);
      const spotPreferred = tierCoins.filter((c) => c.binanceSpot);
      const pool = spotPreferred.length >= b.pickCount ? spotPreferred : tierCoins;
      const picks = pool.slice(0, b.pickCount);

      const scoreSum = picks.reduce((acc, p) => acc + Math.max(1, p.score), 0) || 1;
      let remBucket = bucketUsd;
      const allocatedPicks = picks.map((p, pIdx) => {
        const amt =
          pIdx === picks.length - 1
            ? remBucket
            : Math.round((bucketUsd * Math.max(1, p.score)) / scoreSum);
        remBucket -= amt;
        return { ...p, allocUsd: amt };
      });

      return { ...b, amountUsd: bucketUsd, picks: allocatedPicks };
    });
  }, [data, profitUsd]);

  const filteredCoins = useMemo(() => {
    const list = data?.coins || [];
    const q = query.trim().toLowerCase();
    return list.filter((c) => {
      if (activeFilter === "large_cap" && c.tier !== "large_cap") return false;
      if (activeFilter === "mid_cap" && c.tier !== "mid_cap") return false;
      if (activeFilter === "high_beta" && c.tier !== "high_beta") return false;
      if (activeFilter === "btc_leaders" && !(c.relBtc7d > 0)) return false;
      if (activeFilter === "ideal_rsi" && !(c.rsi14 >= 30 && c.rsi14 < 65)) return false;
      if (q && !c.symbol.toLowerCase().includes(q) && !c.name.toLowerCase().includes(q) && !c.sector.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data, activeFilter, query]);

  const gate = data?.gatekeeper;
  const gateStatus = data?.market_gate_status || "OPEN";
  const gateStyle =
    gateStatus === "BLOCKED"
      ? {
          wrap: "border-rose-500/40 bg-rose-500/[0.09]",
          badge: "bg-rose-500/20 text-rose-200 ring-rose-500/40",
          icon: ShieldAlert,
          iconCls: "text-rose-400",
        }
      : gateStatus === "CAUTIOUS"
        ? {
            wrap: "border-amber-500/35 bg-amber-500/[0.08]",
            badge: "bg-amber-500/20 text-amber-200 ring-amber-500/40",
            icon: AlertTriangle,
            iconCls: "text-amber-300",
          }
        : {
            wrap: "border-emerald-500/30 bg-emerald-500/[0.07]",
            badge: "bg-emerald-500/20 text-emerald-200 ring-emerald-500/40",
            icon: ShieldCheck,
            iconCls: "text-emerald-300",
          };
  const GateIcon = gateStyle.icon;

  if (error && !data) {
    return (
      <div className="rounded-3xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-200">
        Altcoin Screener hiba: {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-3xl border border-white/[0.07] bg-slate-900/80 p-12 text-center font-mono text-sm text-slate-400">
        {en
          ? "Scanning Top 50 non-stablecoin altcoins (Binance Spot Klines + ALT/BTC + Vol/Mcap + LunarCrush + DeFiLlama)…"
          : "Top 50 nem-stablecoin altcoin kvantitatív szkennelése (Binance Spot Klines + ALT/BTC + Vol/Mcap + LunarCrush + DeFiLlama)…"}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1) MAKRÓ KAPUŐR (MARKET REGIME GATEKEEPER) BANNER */}
      <section className={`rounded-3xl border p-5 sm:p-6 ${gateStyle.wrap}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-slate-950/70 ring-1 ring-white/10">
              <GateIcon className={`h-5 w-5 ${gateStyle.iconCls}`} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-white">
                  {en ? "Market Regime Gatekeeper · Spot Only" : "Makró Kapuőr (Gatekeeper) · Csak Spot (0 tőkeáttétel)"}
                </span>
                <GlossaryInfo term="GATEKEEPER" lang={lang} />
                <span className={`rounded-lg px-2.5 py-0.5 font-mono text-[11px] font-bold ring-1 ring-inset ${gateStyle.badge}`}>
                  {gateStatus}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-200 sm:text-sm">
                {en ? gate?.messageEn : gate?.messageHu}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-1.5 text-slate-300">
              Alpha: <strong className="text-white">{gate?.alphaScore}/100</strong>
            </span>
            <span className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-1.5 text-slate-300">
              VIX: <strong className={gate?.vix > 30 ? "text-rose-300" : "text-cyan-300"}>{gate?.vix ? gate.vix.toFixed(1) : "—"}</strong>
            </span>
            <span className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-1.5 text-slate-300">
              BTC 7N: <strong className={data.btcBench?.pct7d >= 0 ? "text-emerald-300" : "text-rose-300"}>{data.btcBench?.pct7d >= 0 ? `+${data.btcBench.pct7d}%` : `${data.btcBench?.pct7d}%`}</strong>
            </span>
            <button
              type="button"
              onClick={() => fetchScreener(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/15 px-3 py-1.5 font-sans text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {en ? "Rescan Top 50" : "Top 50 újraszkennelés"}
            </button>
          </div>
        </div>
      </section>

      {/* 2) PROFIT-ROTÁCIÓS KALKULÁTOR (55% Large / 35% Mid / 10% High Beta) */}
      <section className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">
              <Rocket className="h-4 w-4" />
              {en ? "Spot Profit-Rotation Calculator" : "Spot Profit-Rotációs Kalkulátor"}
              <GlossaryInfo term="MID_CAP" lang={lang} />
            </div>
            <h2 className="mt-1 text-xl font-bold text-white">
              {en
                ? "Auto-Distribute Realized Profit into Top-Ranked Spot Leaders"
                : "Realizált Profit Automatikus Szétosztása a Legerősebb Spot Jelöltekbe"}
            </h2>
          </div>

          {/* Free Profit (Ft / HUF) Input — no presets */}
          <div className="flex items-center gap-2 rounded-2xl border border-violet-400/35 bg-slate-950/85 px-3.5 py-2 focus-within:border-violet-300">
            <span className="text-xs font-semibold text-slate-300">
              {en ? "Realized Profit to Rotate (HUF):" : "Realizált Profit Visszaforgatása (Ft):"}
            </span>
            <input
              type="text"
              inputMode="numeric"
              placeholder={en ? "Enter amount…" : "Pl. 500000"}
              value={profitInput}
              onChange={(e) => setProfitInput(e.target.value.replace(/[^0-9]/g, ""))}
              className="w-32 bg-transparent text-right font-mono text-base font-bold text-violet-200 placeholder-slate-600 outline-none"
            />
            <span className="font-mono text-xs font-bold text-violet-400">Ft</span>
          </div>
        </div>

        {/* 3 Bucket Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {rotationPlan.map((bucket) => {
            const st = TIER_STYLES[bucket.key] || TIER_STYLES.mid_cap;
            return (
              <div
                key={bucket.key}
                className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-slate-950/65 p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${st.badge}`}>
                        {bucket.pct}% · {en ? bucket.nameEn : bucket.nameHu}
                      </span>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {en ? bucket.subEn : bucket.subHu}
                      </p>
                    </div>
                    <span className="font-mono text-base font-bold text-white">{fmtHuf(bucket.amountUsd)}</span>
                  </div>

                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${bucket.pct}%` }} />
                  </div>

                  <div className="mt-3.5 space-y-2.5">
                    {bucket.picks.map((pick) => (
                      <div
                        key={pick.symbol}
                        className="rounded-xl border border-white/[0.06] bg-slate-900/80 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {pick.image && (
                              <img src={pick.image} alt={pick.symbol} className="h-5 w-5 rounded-full" />
                            )}
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-xs font-bold text-white">{pick.symbol}</span>
                                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
                                  #{pick.marketCapRank}
                                </span>
                                <span className="text-[10px] text-slate-400">{pick.sector}</span>
                              </div>
                              <div className="font-mono text-[10px] text-slate-400">
                                Score <strong className={st.accent}>{pick.score}</strong> · ALT/BTC{" "}
                                <strong className={pick.relBtc7d >= 0 ? "text-emerald-300" : "text-rose-300"}>
                                  {pick.relBtc7d >= 0 ? `+${pick.relBtc7d}%` : `${pick.relBtc7d}%`}
                                </strong>
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono">
                            <div className="text-sm font-bold text-emerald-300">{fmtHuf(pick.allocUsd)}</div>
                            <div className="text-[10px] text-slate-500">
                              2× {fmtHuf(pick.allocUsd / 2)}
                            </div>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.05] pt-2 font-mono text-[10px] text-slate-400">
                          <span>L1: <strong className="text-slate-200">{fmtPrice(pick.execution.entry1)}</strong></span>
                          <span>L2: <strong className="text-slate-200">{fmtPrice(pick.execution.entry2)}</strong></span>
                          <span>SL: <strong className="text-rose-300">{fmtPrice(pick.execution.stopLoss)}</strong></span>
                          <span className="text-cyan-300 font-bold">{pick.execution.rrLabel}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3) INTERAKTÍV TOP 50 ALTCOIN SCREENER TÁBLÁZAT */}
      <section className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
              <TrendingUp className="h-4 w-4" />
              {en
                ? `Top ${data.totalScreened} Non-Stablecoin Quantitative Screener`
                : `Top ${data.totalScreened} Nem-Stablecoin Kvantitatív Screener`}
            </div>
            <h2 className="mt-1 text-xl font-bold text-white">
              {en
                ? `Altcoin Alpha Ranking (${data.outperformingBtcCount} outperforming BTC 7D)`
                : `Altcoin Alpha Rangsor (${data.outperformingBtcCount} coin felülteljesíti a BTC-t 7N)`}
            </h2>
          </div>

          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={en ? "Filter coin or sector…" : "Keresés coinra vagy szektorra…"}
              className="w-full rounded-xl border border-white/[0.08] bg-slate-950/80 py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-cyan-400/40"
            />
          </div>
        </div>

        {/* Filter Buttons */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-slate-500" />
          {[
            { id: "all", hu: `Összes (${data.coins.length})`, en: `All (${data.coins.length})` },
            { id: "large_cap", hu: "Top 10–20 (Large Cap)", en: "Top 10–20 (Large Cap)" },
            { id: "mid_cap", hu: "Top 21–50 (Mid Cap)", en: "Top 21–50 (Mid Cap)" },
            { id: "high_beta", hu: "High Beta / Narratíva", en: "High Beta / Narrative" },
            { id: "btc_leaders", hu: "Csak BTC-t felülteljesítők (ALT/BTC > 0)", en: "BTC Outperformers (ALT/BTC > 0)" },
            { id: "ideal_rsi", hu: "Ideális RSI (< 65)", en: "Ideal RSI (< 65)" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFilter(f.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeFilter === f.id
                  ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-200"
                  : "border-white/[0.07] bg-slate-950/60 text-slate-400 hover:border-white/15 hover:text-slate-200"
              }`}
            >
              {en ? f.en : f.hu}
            </button>
          ))}
        </div>

        {/* Table */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-[0.14em] text-slate-400">
                <th className="pb-3 pr-2">#</th>
                <th className="pb-3 pr-3">{en ? "Coin & Sector" : "Coin & Szektor"}</th>
                <th className="pb-3 pr-3">Altcoin Score</th>
                <th className="pb-3 pr-3">{en ? "Price ($)" : "Ár ($)"}</th>
                <th className="pb-3 pr-3">
                  <span className="inline-flex items-center gap-1">
                    7N ALT/BTC <GlossaryInfo term="ALT_BTC" lang={lang} />
                  </span>
                </th>
                <th className="pb-3 pr-3">
                  <span className="inline-flex items-center gap-1">
                    Vol/Mcap <GlossaryInfo term="VOL_MCAP" lang={lang} />
                  </span>
                </th>
                <th className="pb-3 pr-3">
                  <span className="inline-flex items-center gap-1">
                    RSI(14) <GlossaryInfo term="RSI" lang={lang} />
                  </span>
                </th>
                <th className="pb-3 pr-3">
                  <span className="inline-flex items-center gap-1">
                    {en ? "2-Step Spot / SL / TP (R:R)" : "Limit Beszálló / SL / TP (R:R)"}
                    <GlossaryInfo term="RR_RATIO" lang={lang} />
                  </span>
                </th>
                <th className="pb-3">{en ? "Quant Reasoning" : "Kvantitatív Indoklás"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filteredCoins.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-xs text-slate-500">
                    {en ? "No altcoins match the active filter." : "Nincs a szűrőnek megfelelő altcoin."}
                  </td>
                </tr>
              ) : (
                filteredCoins.map((c, idx) => {
                  const tStyle = TIER_STYLES[c.tier] || TIER_STYLES.mid_cap;
                  const scoreCls =
                    c.score >= 70
                      ? "text-emerald-300"
                      : c.score >= 52
                        ? "text-cyan-300"
                        : c.score >= 38
                          ? "text-amber-300"
                          : "text-rose-300";
                  const barCls =
                    c.score >= 70
                      ? "bg-emerald-400"
                      : c.score >= 52
                        ? "bg-cyan-400"
                        : c.score >= 38
                          ? "bg-amber-400"
                          : "bg-rose-400";
                  const rsiCls =
                    c.rsi14 > 70
                      ? "text-rose-300"
                      : c.rsi14 < 35
                        ? "text-amber-300"
                        : "text-emerald-300";
                  return (
                    <tr key={c.id || c.symbol} className="align-top transition-colors hover:bg-white/[0.025]">
                      <td className="py-3.5 pr-2 font-mono text-[11px] text-slate-500">
                        {idx + 1}
                        <div className="text-[9px] text-slate-600">MC #{c.marketCapRank}</div>
                      </td>

                      <td className="py-3.5 pr-3">
                        <div className="flex items-center gap-2">
                          {c.image && (
                            <img src={c.image} alt={c.symbol} className="h-6 w-6 shrink-0 rounded-full" />
                          )}
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-white">{c.symbol}</span>
                              <span className="max-w-[100px] truncate text-[11px] text-slate-400">{c.name}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span className={`rounded border px-1.5 py-0.2 text-[9px] font-semibold ${tStyle.badge}`}>
                                {c.tier === "large_cap" ? "Large Cap" : c.tier === "mid_cap" ? "Mid Cap" : "High Beta"}
                              </span>
                              <span className="rounded bg-white/[0.05] px-1.5 py-0.2 text-[9px] text-slate-400">
                                {c.sector}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 pr-3 font-mono">
                        <div className={`text-sm font-bold ${scoreCls}`}>{c.score}</div>
                        <div className="mt-1 h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                          <div className={`h-full rounded-full ${barCls}`} style={{ width: `${Math.min(100, c.score)}%` }} />
                        </div>
                        <div className="mt-1 text-[9px] text-slate-500">
                          R:{c.scoreBreakdown.relBtc} L:{c.scoreBreakdown.liquidity} T:{c.scoreBreakdown.momentum}
                        </div>
                      </td>

                      <td className="py-3.5 pr-3 font-mono">
                        <div className="font-semibold text-slate-100">{fmtPrice(c.price)}</div>
                        <div className={`text-[10px] ${c.change24h >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                          24h {c.change24h >= 0 ? `+${c.change24h}%` : `${c.change24h}%`}
                        </div>
                      </td>

                      <td className="py-3.5 pr-3 font-mono">
                        <div className={`text-xs font-bold ${c.relBtc7d >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                          {c.relBtc7d >= 0 ? `+${c.relBtc7d}%` : `${c.relBtc7d}%`}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          30N: {c.relBtc30d >= 0 ? `+${c.relBtc30d}%` : `${c.relBtc30d}%`}
                        </div>
                      </td>

                      <td className="py-3.5 pr-3 font-mono">
                        <div className={`font-semibold ${c.volMcapPct >= 8 ? "text-emerald-300" : c.volMcapPct < 2 ? "text-rose-300" : "text-slate-200"}`}>
                          {c.volMcapPct}%
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {c.volMcapPct >= 8 ? (en ? "High Liq" : "Aktív") : c.volMcapPct < 2 ? (en ? "Thin" : "Vékony") : "OK"}
                        </div>
                      </td>

                      <td className="py-3.5 pr-3 font-mono">
                        <div className={`font-bold ${rsiCls}`}>{c.rsi14}</div>
                        <div className={`text-[10px] ${c.aboveSma20 ? "text-emerald-400/80" : "text-slate-500"}`}>
                          {c.aboveSma20 ? "> SMA20" : "< SMA20"}
                        </div>
                      </td>

                      <td className="py-3.5 pr-3 font-mono text-[10px]">
                        <div className="text-slate-200">
                          L1 {fmtPrice(c.execution.entry1)} · L2 {fmtPrice(c.execution.entry2)}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="text-rose-300">SL {fmtPrice(c.execution.stopLoss)}</span>
                          <span className="text-emerald-300">TP1 {fmtPrice(c.execution.tp1)}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="text-cyan-300">TP2 {fmtPrice(c.execution.tp2)}</span>
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.2 font-bold text-cyan-200">
                            {c.execution.rrLabel}
                          </span>
                        </div>
                      </td>

                      <td className="max-w-[270px] py-3.5 text-[11px] leading-relaxed text-slate-300">
                        {en ? c.reasonEn : c.reasonHu}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

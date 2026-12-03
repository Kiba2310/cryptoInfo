import React, { useEffect, useMemo, useRef, useState } from "react";
import { createChart, CandlestickSeries, ColorType } from "lightweight-charts";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Flame, Globe, Layers, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import GlossaryInfo from "./GlossaryInfo.jsx";

const fmtUsdCompact = (n) => {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
};

const fmtSignedUsd = (n) => (n > 0 ? `+${fmtUsdCompact(n)}` : fmtUsdCompact(n));
const fmtPct = (v, digits = 2) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;

/* ============================================================================
 * 1) TRADINGVIEW LIGHTWEIGHT CANDLESTICK CHART (Binance OHLC Klines)
 * ========================================================================== */
export function CandlestickChart({ symbol = "BTC", interval = "1h", height = 190, lang = "hu" }) {
  const en = lang === "en";
  const containerRef = useRef(null);
  const [status, setStatus] = useState("loading"); // "loading" | "ready" | "unsupported"
  const [candles, setCandles] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    const cleanSym = String(symbol || "BTC").toUpperCase();
    // USDT itself has no USDTUSDT pair on Binance
    if (cleanSym === "USDT") {
      setCandles([]);
      setStatus("unsupported");
      return () => controller.abort();
    }

    fetch(`/api/binance/klines?symbol=${encodeURIComponent(cleanSym)}USDT&interval=${encodeURIComponent(interval)}&limit=96`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && Array.isArray(json.candles) && json.candles.length > 0) {
          setCandles(json.candles);
          setStatus("ready");
        } else {
          setCandles([]);
          setStatus("unsupported");
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setCandles([]);
          setStatus("unsupported");
        }
      });

    return () => controller.abort();
  }, [symbol, interval]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || status !== "ready" || candles.length === 0) return undefined;

    el.innerHTML = "";
    const chart = createChart(el, {
      width: el.clientWidth || 320,
      height,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#64748b",
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 10,
      },
      grid: {
        vertLines: { color: "rgba(148,163,184,0.06)" },
        horzLines: { color: "rgba(148,163,184,0.06)" },
      },
      rightPriceScale: {
        borderColor: "rgba(148,163,184,0.12)",
      },
      timeScale: {
        borderColor: "rgba(148,163,184,0.12)",
        timeVisible: interval !== "1d",
        secondsVisible: false,
      },
      crosshair: {
        vertLine: { color: "rgba(34,211,238,0.4)" },
        horzLine: { color: "rgba(34,211,238,0.4)" },
      },
    });

    const seriesOpts = {
      upColor: "#34d399",
      downColor: "#fb7185",
      borderUpColor: "#34d399",
      borderDownColor: "#fb7185",
      wickUpColor: "#34d399",
      wickDownColor: "#fb7185",
    };

    const series =
      typeof chart.addSeries === "function" && CandlestickSeries
        ? chart.addSeries(CandlestickSeries, seriesOpts)
        : chart.addCandlestickSeries(seriesOpts);

    series.setData(candles);
    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, status, height, interval]);

  if (status === "unsupported") {
    return (
      <div className="flex h-[190px] items-center justify-center rounded-xl border border-white/[0.05] bg-slate-950/60 px-4 text-center font-mono text-[11px] text-slate-500">
        {en
          ? `No Binance ${symbol}/USDT candlestick pair — switch to Line view.`
          : `Nincs Binance ${symbol}/USDT gyertyapár — válts Vonal nézetre.`}
      </div>
    );
  }

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-white/[0.05] bg-slate-950/50">
      {status === "loading" && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/60 font-mono text-[11px] text-slate-400">
          {en ? "Loading OHLC candles…" : "OHLC gyertyák betöltése…"}
        </div>
      )}
      <div ref={containerRef} style={{ height }} className="w-full" />
    </div>
  );
}

/* ============================================================================
 * 2) DEDICATED TAB — DeFiLlama On-Chain + BTC vs Macro Correlation + Futures
 * ========================================================================== */
export function OnChainMacroTab({ defillama, futures, correlation, onRefresh, lang = "hu" }) {
  const en = lang === "en";
  const [subTab, setSubTab] = useState("overview"); // "overview" | "stables" | "tvl" | "futures"
  const [showDxy, setShowDxy] = useState(true);
  const [showSpx, setShowSpx] = useState(true);
  const [showGold, setShowGold] = useState(false);

  const isLoading = defillama.status === "loading" || futures.status === "loading" || correlation.status === "loading";

  const corrPoints = useMemo(() => correlation.points || [], [correlation.points]);

  return (
    <section className="rounded-2xl border border-white/[0.07] bg-slate-900/80 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset,0_24px_48px_-24px_rgba(0,0,0,0.7)]">
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-300 ring-1 ring-sky-500/25">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold tracking-tight text-slate-100">
              {en ? "On-Chain · Macro Correlation · Futures" : "On-Chain · Makró Korreláció · Futures"}
            </h2>
            <p className="truncate text-[11px] text-slate-500">
              {en
                ? "DeFiLlama TVL & Stablecoin Flows · Yahoo Finance Correlation · Binance Futures Funding"
                : "DeFiLlama TVL & Stablecoin tőkeáramlás · Yahoo Finance korreláció · Binance Futures Funding"}
            </p>
          </div>
        </div>

        <button
          onClick={onRefresh}
          disabled={isLoading}
          title={en ? "Refresh" : "Frissítés"}
          aria-label={en ? "Refresh" : "Frissítés"}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.06] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-sky-300" : ""}`} />
        </button>
      </header>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.04] px-4 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "overview", label: en ? "Correlation & Funding" : "Korreláció & Funding" },
            { id: "stables", label: en ? "Stablecoin Flows (DeFiLlama)" : "Stablecoin Áramlás (DeFiLlama)" },
            { id: "tvl", label: en ? "Top Chains TVL" : "Top Láncok TVL" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                subTab === t.id
                  ? "bg-sky-500/15 text-sky-200 ring-1 ring-inset ring-sky-400/40"
                  : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {defillama.totalStableMcap > 0 && (
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <span className="inline-flex items-center gap-1 text-slate-500">
              Stable Mcap <GlossaryInfo term="STABLEFLOW" lang={lang} />:
            </span>
            <span className="text-slate-200">{fmtUsdCompact(defillama.totalStableMcap)}</span>
            <span className={defillama.totalStable7dDelta >= 0 ? "text-emerald-400" : "text-rose-400"}>
              7D {fmtSignedUsd(defillama.totalStable7dDelta)}
            </span>
          </div>
        )}
      </div>

      {/* VIEW 1: BTC vs Macro Correlation + Binance Futures Funding & OI */}
      {subTab === "overview" && (
        <div className="grid gap-4 p-4">
          {/* BTC vs Macro 30D Normalized % Chart */}
          <div className="rounded-xl border border-white/[0.06] bg-slate-950/60 p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Globe className="h-3.5 w-3.5 text-cyan-300" />
                <span>{en ? "BTC vs. Macro Correlation (30D normalized %)" : "BTC vs. Makró Korreláció (30 napos normalizált %)"}</span>
                <GlossaryInfo term="CORR" lang={lang} />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                <span className="inline-flex items-center gap-1.5 rounded bg-amber-500/15 px-2 py-0.5 text-amber-300 ring-1 ring-inset ring-amber-400/30">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> BTC
                </span>
                <button
                  onClick={() => setShowDxy((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 ring-1 ring-inset transition-colors ${
                    showDxy ? "bg-cyan-500/15 text-cyan-300 ring-cyan-400/35" : "bg-white/[0.03] text-slate-500 ring-transparent"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" /> DXY
                </button>
                <button
                  onClick={() => setShowSpx((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 ring-1 ring-inset transition-colors ${
                    showSpx ? "bg-violet-500/15 text-violet-300 ring-violet-400/35" : "bg-white/[0.03] text-slate-500 ring-transparent"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-violet-400" /> S&amp;P 500
                </button>
                <button
                  onClick={() => setShowGold((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 ring-1 ring-inset transition-colors ${
                    showGold ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/35" : "bg-white/[0.03] text-slate-500 ring-transparent"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Gold
                </button>
              </div>
            </div>

            <div className="h-56 w-full">
              {corrPoints.length === 0 ? (
                <div className="flex h-full items-center justify-center font-mono text-xs text-slate-500">
                  {en ? "Loading Yahoo Finance 30D correlation…" : "Yahoo Finance 30 napos korreláció betöltése…"}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={corrPoints} margin={{ top: 8, right: 12, bottom: 0, left: -10 }}>
                    <CartesianGrid stroke="rgba(148,163,184,0.07)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fill: "#64748b", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={28} />
                    <YAxis
                      tick={{ fill: "#64748b", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      width={46}
                      tickFormatter={(v) => `${v > 0 ? "+" : ""}${v}%`}
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,0.25)" />
                    <ChartTooltip
                      content={({ active, payload, label }) =>
                        active && payload?.length ? (
                          <div className="rounded-lg border border-white/10 bg-slate-900/95 px-2.5 py-2 font-mono text-[11px] shadow-xl">
                            <div className="mb-1 text-slate-400">{label}</div>
                            {payload.map((p) => (
                              <div key={p.dataKey} className="flex items-center justify-between gap-4">
                                <span style={{ color: p.color }}>{p.name}</span>
                                <span className={p.value >= 0 ? "text-emerald-400" : "text-rose-400"}>{fmtPct(p.value, 2)}</span>
                              </div>
                            ))}
                          </div>
                        ) : null
                      }
                    />
                    <Line type="monotone" dataKey="btc" name="BTC" stroke="#fbbf24" strokeWidth={2.2} dot={false} isAnimationActive={false} />
                    {showDxy && <Line type="monotone" dataKey="dxy" name="DXY" stroke="#22d3ee" strokeWidth={1.7} dot={false} isAnimationActive={false} />}
                    {showSpx && <Line type="monotone" dataKey="spx" name="S&P 500" stroke="#a78bfa" strokeWidth={1.7} dot={false} isAnimationActive={false} />}
                    {showGold && <Line type="monotone" dataKey="gold" name="Gold" stroke="#34d399" strokeWidth={1.7} dot={false} isAnimationActive={false} />}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Binance Futures Funding Rates & Open Interest */}
          <div className="rounded-xl border border-white/[0.06] bg-slate-950/60 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Flame className="h-3.5 w-3.5 text-amber-300" />
                <span>{en ? "Binance Futures · Funding Rates & Open Interest" : "Binance Futures · Funding Rate & Open Interest"}</span>
                <GlossaryInfo term="FUNDING" lang={lang} />
                <GlossaryInfo term="OI" lang={lang} />
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                {en ? "Positive = Longs pay Shorts" : "Pozitív = Longok fizetnek a Shortoknak"}
              </span>
            </div>

            {futures.items.length === 0 ? (
              <p className="py-4 text-center font-mono text-xs text-slate-500">
                {en ? "Loading Binance Futures data…" : "Binance Futures adatok betöltése…"}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {futures.items.map((item) => {
                  const pos = item.fundingRatePct >= 0;
                  const hot = Math.abs(item.fundingRatePct) >= 0.03;
                  return (
                    <div
                      key={item.symbol}
                      className={`rounded-xl border p-3 ${
                        hot ? "border-amber-500/30 bg-amber-500/[0.05]" : "border-white/[0.06] bg-slate-900/70"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-100">{item.symbol} / USDT</span>
                        <span className={`font-mono text-xs font-semibold ${pos ? "text-emerald-400" : "text-rose-400"}`}>
                          {fmtPct(item.fundingRatePct, 4)}
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[10px]">
                        <div>
                          <div className="text-slate-500">{en ? "Annualized" : "Évesített"}</div>
                          <div className={pos ? "text-emerald-300" : "text-rose-300"}>{fmtPct(item.annualizedPct, 1)}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-500">Open Interest</div>
                          <div className="text-slate-200">{fmtUsdCompact(item.openInterestUsd)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: DeFiLlama Stablecoin Flows */}
      {subTab === "stables" && (
        <div className="ta-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.05] text-[10px] uppercase tracking-widest text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Stablecoin</th>
                <th className="px-3 py-2.5 text-right font-semibold">{en ? "Circulating" : "Kínálat"}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{en ? "1D Flow" : "1N Áramlás"}</th>
                <th className="px-3 py-2.5 text-right font-semibold">{en ? "7D Flow" : "7N Áramlás"}</th>
                <th className="px-4 py-2.5 text-right font-semibold">{en ? "30D Flow" : "30N Áramlás"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] font-mono">
              {defillama.stablecoins.map((s) => (
                <tr key={s.symbol + s.name} className="transition-colors hover:bg-white/[0.03]">
                  <td className="px-4 py-2.5 font-sans">
                    <div className="font-semibold text-slate-100">{s.symbol}</div>
                    <div className="text-[10px] text-slate-500">{s.name}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-200">{fmtUsdCompact(s.circulating)}</td>
                  <td className={`px-3 py-2.5 text-right ${s.change1dUsd >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {fmtSignedUsd(s.change1dUsd)}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-semibold ${s.change7dUsd >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {fmtSignedUsd(s.change7dUsd)}
                  </td>
                  <td className={`px-4 py-2.5 text-right ${s.change30dUsd >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {fmtSignedUsd(s.change30dUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* VIEW 3: DeFiLlama Top Chains TVL */}
      {subTab === "tvl" && (
        <div className="p-4">
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>{en ? "Top Blockchains by TVL" : "Top Blokkláncok TVL alapján"}</span>
            <GlossaryInfo term="TVL" lang={lang} />
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {defillama.chains.map((c, idx) => (
              <li key={c.name} className="flex items-center gap-3 py-2.5">
                <span className="w-5 font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                <div className="w-28 shrink-0">
                  <div className="truncate text-xs font-semibold text-slate-100">{c.name}</div>
                  {c.symbol && <div className="font-mono text-[10px] text-slate-500">{c.symbol}</div>}
                </div>
                <div className="flex-1">
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-500"
                      style={{ width: `${Math.min(100, Math.max(2, c.sharePct * 1.6))}%` }}
                    />
                  </div>
                </div>
                <div className="w-28 shrink-0 text-right font-mono">
                  <div className="text-xs font-semibold text-slate-100">{fmtUsdCompact(c.tvl)}</div>
                  <div className="text-[10px] text-slate-500">{c.sharePct.toFixed(1)}%</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Flame,
  Lock,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Volume2,
  VolumeX,
  Wifi,
  Zap,
} from "lucide-react";
import GlossaryInfo from "./GlossaryInfo.jsx";

const TOP_BASES = ["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "AVAX", "LINK", "LTC", "DOT", "SUI"];
const QUOTES = [
  { id: "EUR", label: "EUR (MiCA)" },
  { id: "CAD", label: "CAD (C$)" },
  { id: "USDC", label: "USDC" },
  { id: "USDT", label: "USDT" },
];

function playArbChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [880, 1174.66].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.26);
    });
  } catch {
    // ignore audio block
  }
}

const ARB_TRADE_HUF_KEY = "ta_arb_trade_huf_v1";

const fmtHuf = (val) =>
  typeof val === "number" && Number.isFinite(val)
    ? `${Math.round(val).toLocaleString("hu-HU")} Ft`
    : "—";

const fmtQuotePrice = (val, sign = "€") => {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  const a = Math.abs(val);
  const dec = a >= 1000 ? 2 : a >= 10 ? 2 : a >= 0.5 ? 4 : 5;
  return `${sign}${val.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
};

/* ============================================================================
 * 1) FLASH ARBITRAGE BANNER (React.memo + useRef)
 * ========================================================================== */
const FlashArbitrageBanner = memo(function FlashArbitrageBanner({ opp, soundOn, en, hufRate, tradeHuf }) {
  const bannerRef = useRef(null);
  const prevStatusRef = useRef("NONE");
  const lastChimeRef = useRef(0);

  const isActive = opp?.status === "ACTIVE";
  const sign = opp?.quoteSymbol || "€";
  const toHuf = (v) => (typeof v === "number" && hufRate ? v * hufRate : null);

  useEffect(() => {
    if (isActive && bannerRef.current) {
      bannerRef.current.classList.remove("ring-emerald-400/80");
      void bannerRef.current.offsetWidth;
      bannerRef.current.classList.add("ring-emerald-400/80");
    }
    const now = Date.now();
    if (isActive && soundOn && (prevStatusRef.current !== "ACTIVE" || now - lastChimeRef.current > 15000)) {
      playArbChime();
      lastChimeRef.current = now;
    }
    prevStatusRef.current = opp?.status || "NONE";
  }, [isActive, opp?.netProfitAbs, soundOn, opp?.status]);

  if (!opp || !opp.buyExchange) {
    return (
      <div className="rounded-2xl border border-white/[0.08] bg-slate-900/80 px-5 py-4 text-xs text-slate-400">
        {en
          ? "At least 2 MiCA-licensed exchanges with live orderbooks are needed on this pair (Kraken is currently the only MiCA CASP exchange with live CAD books; EUR, USDC, and USDT have 5–8 MiCA exchanges live)."
          : "Legalább 2 élő EU MiCA-engedélyes tőzsde szükséges ezen a páron a kereszt-tőzsdei árbitrázshoz (CAD-on jelenleg csak a MiCA-s Kraken listáz élő könyvet; EUR, USDC és USDT párokon 5–8 MiCA tőzsde fut egyszerre)."}
      </div>
    );
  }

  if (isActive) {
    return (
      <div
        ref={bannerRef}
        className="relative overflow-hidden rounded-3xl border border-emerald-400/55 bg-gradient-to-r from-emerald-500/20 via-emerald-400/15 to-cyan-500/20 p-5 shadow-[0_0_40px_-10px_rgba(16,185,129,0.7)] ring-2 ring-emerald-400/60 transition-all"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/25 text-emerald-200 ring-1 ring-emerald-300/50">
              <Flame className="h-5 w-5 animate-pulse" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400 px-2.5 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-slate-950">
                  ACTIVE ARBITRAGE
                </span>
                <span className="text-xs font-semibold text-emerald-200">
                  {en ? "Net Profit > 0 after fees & transfer" : "Nettó profit > 0 a Taker + hálózati díjak után"}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm font-bold text-white sm:text-base">
                <span className="text-emerald-300">
                  {en ? "Buy:" : "Vétel:"} {opp.buyExchange} @ {fmtQuotePrice(opp.buyAsk, sign)}
                </span>
                <ArrowRight className="h-4 w-4 text-emerald-300" />
                <span className="text-rose-300">
                  {en ? "Sell:" : "Eladás:"} {opp.sellExchange} @ {fmtQuotePrice(opp.sellBid, sign)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-400/40 bg-slate-950/70 px-4 py-2.5 text-right font-mono">
            <div className="text-[10px] uppercase tracking-wider text-emerald-300">
              {en
                ? `Est. Net Profit (${fmtHuf(tradeHuf)} trade)`
                : `Nettó becsült profit (${fmtHuf(tradeHuf)} kötésre)`}
            </div>
            <div className="text-lg font-extrabold text-emerald-300">
              +{opp.netProfitPct.toFixed(3)}% ({hufRate ? fmtHuf(toHuf(opp.netProfitAbs)) : fmtQuotePrice(opp.netProfitAbs, sign)})
            </div>
            <div className="text-[10px] text-slate-400">
              {en ? "Gross" : "Bruttó"}: +{opp.grossSpreadPct.toFixed(3)}% ({hufRate ? fmtHuf(toHuf(opp.grossSpreadAbs)) : fmtQuotePrice(opp.grossSpreadAbs, sign)}) ·{" "}
              {en ? "Fees" : "Díjak"}: -{hufRate ? fmtHuf(toHuf(opp.totalFeesAbs)) : fmtQuotePrice(opp.totalFeesAbs, sign)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-slate-900/80 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-400">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <div>
            <div className="text-xs font-bold text-slate-200">
              {en
                ? "No net arbitrage opportunity after trading & transfer fees."
                : "Jelenleg nincs arbitrázs lehetőség a díjak levonása után."}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              {en ? "Best route:" : "Legjobb útvonal:"} {opp.buyExchange} ({fmtQuotePrice(opp.buyAsk, sign)}) →{" "}
              {opp.sellExchange} ({fmtQuotePrice(opp.sellBid, sign)})
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
          <div>
            <span className="text-slate-500">{en ? "Gross Spread: " : "Bruttó Spread: "}</span>
            <span className={opp.grossSpreadAbs > 0 ? "font-bold text-cyan-300" : "text-slate-400"}>
              {opp.grossSpreadPct >= 0 ? `+${opp.grossSpreadPct.toFixed(3)}%` : `${opp.grossSpreadPct.toFixed(3)}%`} (
              {hufRate ? fmtHuf(toHuf(opp.grossSpreadAbs)) : fmtQuotePrice(opp.grossSpreadAbs, sign)})
            </span>
          </div>
          <div>
            <span className="text-slate-500">{en ? "Fees: " : "Díjak: "}</span>
            <span className="text-amber-300">
              -{opp.totalFeesPct.toFixed(2)}% ({hufRate ? fmtHuf(toHuf(opp.totalFeesAbs)) : fmtQuotePrice(opp.totalFeesAbs, sign)})
            </span>
          </div>
          <div>
            <span className="text-slate-500">{en ? "Net: " : "Nettó: "}</span>
            <span className="font-bold text-rose-300">
              {opp.netProfitPct.toFixed(3)}% ({hufRate ? fmtHuf(toHuf(opp.netProfitAbs)) : fmtQuotePrice(opp.netProfitAbs, sign)})
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});

/* ============================================================================
 * 2) LIVE TOP 12 PAIR SCANNER MATRIX (1-click switch to hottest spread!)
 * ========================================================================== */
const LivePairMatrix = memo(function LivePairMatrix({ matrix, activeBase, quote, onSelectBase, en }) {
  if (!Array.isArray(matrix) || matrix.length === 0) return null;
  return (
    <div className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-300">
          {en ? `Top 12 Live Spread Radar (${quote})` : `Top 12 Élő Spread Radar (${quote})`}
        </span>
        <span className="font-mono text-[10px] text-slate-500">
          {en ? "Click any pair to inspect live orderbooks" : "Kattints bármelyik párra a részletes könyvhöz"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {matrix.map((m) => {
          const selected = m.base === activeBase;
          const isAct = m.status === "ACTIVE";
          const hasSpread = m.liveCount >= 2;
          return (
            <button
              key={m.symbol}
              type="button"
              onClick={() => onSelectBase(m.base)}
              className={`rounded-2xl border p-2.5 text-left transition-all ${
                isAct
                  ? "border-emerald-400/60 bg-emerald-500/15 shadow-[0_0_20px_-8px_rgba(16,185,129,0.8)]"
                  : selected
                    ? "border-cyan-400/50 bg-cyan-500/15"
                    : "border-white/[0.06] bg-slate-950/60 hover:border-white/20"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-xs font-bold text-white">{m.symbol}</span>
                <span className="rounded bg-white/[0.06] px-1.5 py-0.2 font-mono text-[9px] text-slate-400">
                  {m.liveCount} ex
                </span>
              </div>
              {hasSpread ? (
                <>
                  <div className="mt-1 font-mono text-[11px]">
                    <span className="text-slate-500">Gr: </span>
                    <span className={m.grossSpreadPct > 0 ? "font-bold text-cyan-300" : "text-slate-400"}>
                      {m.grossSpreadPct >= 0 ? `+${m.grossSpreadPct.toFixed(2)}%` : `${m.grossSpreadPct.toFixed(2)}%`}
                    </span>
                  </div>
                  <div className="font-mono text-[10px]">
                    <span className="text-slate-500">Net: </span>
                    <span className={isAct ? "font-extrabold text-emerald-300" : "text-rose-300/80"}>
                      {m.netProfitPct >= 0 ? `+${m.netProfitPct.toFixed(2)}%` : `${m.netProfitPct.toFixed(2)}%`}
                    </span>
                  </div>
                </>
              ) : (
                <div className="mt-1.5 font-mono text-[10px] text-slate-600">
                  {m.liveCount === 1 ? (en ? "1 exchange" : "1 tőzsde") : "—"}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
});

/* ============================================================================
 * 3) MICRO-SCALED RECHARTS BARCHART (React.memo, dynamic zoomed YAxis domain)
 * ========================================================================== */
const MicroScaledPriceChart = memo(function MicroScaledPriceChart({ exchanges, quoteSymbol, en, lang }) {
  const chartRows = useMemo(
    () =>
      (exchanges || [])
        .filter((e) => e.status === "live" && typeof e.ask === "number" && typeof e.bid === "number")
        .map((e) => ({
          exchange: e.exchange,
          ask: e.ask,
          bid: e.bid,
          isCheapestAsk: e.isCheapestAsk,
          isHighestBid: e.isHighestBid,
          feedType: e.feedType,
        })),
    [exchanges]
  );

  const avgPrice = useMemo(() => {
    if (!chartRows.length) return null;
    return chartRows.reduce((acc, r) => acc + r.ask, 0) / chartRows.length;
  }, [chartRows]);

  return (
    <div className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
            <Zap className="h-4 w-4" />
            {en ? "Micro-Scaled Exchange Spread Chart" : "Mikro-Skálázott Tőzsdei Árfolyam-Összehasonlító"}
            <GlossaryInfo term="ARBITRAGE_SPREAD" lang={lang} />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {en
              ? "Zoomed Y-axis (dataMin − 0.1% to dataMax + 0.1%) dramatically magnifies exchange price gaps."
              : "Dinamikusan felnagyított Y-tengely (dataMin − 0.1% … dataMax + 0.1%) — azonnal látható a legkisebb eltérés is."}
          </p>
        </div>

        <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-emerald-300">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> {en ? "Lowest Ask (Buy)" : "Legolcsóbb Ask (Vétel)"}
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-300">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> {en ? "Highest Bid (Sell)" : "Legdrágább Bid (Eladás)"}
          </span>
        </div>
      </div>

      <div className="mt-4 h-72 w-full">
        {chartRows.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-2xl border border-white/[0.06] bg-slate-950/60 font-mono text-xs text-slate-500">
            {en ? "Awaiting live quotes on this pair…" : "Élő árjegyzések betöltése ezen a páron…"}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartRows} margin={{ top: 14, right: 16, left: 10, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
              <XAxis
                dataKey="exchange"
                tick={{ fill: "#cbd5e1", fontSize: 12, fontWeight: 600 }}
                axisLine={{ stroke: "rgba(148,163,184,0.2)" }}
                tickLine={false}
              />
              <YAxis
                domain={[(dataMin) => dataMin - dataMin * 0.001, (dataMax) => dataMax + dataMax * 0.001]}
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                tickFormatter={(v) => fmtQuotePrice(v, quoteSymbol)}
                width={90}
                allowDataOverflow
              />
              {avgPrice && (
                <ReferenceLine y={avgPrice} stroke="rgba(34,211,238,0.35)" strokeDasharray="4 4" />
              )}
              <ChartTooltip
                cursor={{ fill: "rgba(255,255,255,0.04)" }}
                content={({ active, payload }) =>
                  active && payload?.[0] ? (
                    <div className="rounded-xl border border-white/10 bg-slate-950/95 px-3.5 py-2.5 font-mono text-xs text-slate-100 shadow-2xl">
                      <div className="font-sans text-sm font-bold text-white">
                        {payload[0].payload.exchange} ({payload[0].payload.feedType})
                      </div>
                      <div className="mt-1 text-emerald-300">
                        Ask ({en ? "Buy" : "Vétel"}): {fmtQuotePrice(payload[0].payload.ask, quoteSymbol)}
                      </div>
                      <div className="text-rose-300">
                        Bid ({en ? "Sell" : "Eladás"}): {fmtQuotePrice(payload[0].payload.bid, quoteSymbol)}
                      </div>
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="ask" radius={[8, 8, 0, 0]} maxBarSize={68} isAnimationActive={false}>
                {chartRows.map((entry) => (
                  <Cell
                    key={entry.exchange}
                    fill={
                      entry.isCheapestAsk
                        ? "#34d399"
                        : entry.isHighestBid
                          ? "#fb7185"
                          : "#38bdf8"
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
});

/* ============================================================================
 * 4) EXCHANGE ORDERBOOK & COST TABLE (React.memo)
 * ========================================================================== */
const ExchangeOrderbookTable = memo(function ExchangeOrderbookTable({ exchanges, quoteSymbol, base, en, lang }) {
  return (
    <div className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">
          <ArrowLeftRight className="h-4 w-4 text-cyan-300" />
          {en ? "Exchange Orderbook & Fee Matrix" : "Tőzsdei Orderbook (Top of Book) & Költség Táblázat"}
          <GlossaryInfo term="TOP_OF_BOOK" lang={lang} />
        </div>
        <span className="font-mono text-[11px] text-slate-500">
          {en ? "Sorted by Lowest Ask (Buy)" : "Rendezve: Legolcsóbb vételi ár (Ask) szerint"}
        </span>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-[0.14em] text-slate-400">
              <th className="pb-3 pr-3">{en ? "Exchange" : "Tőzsde"}</th>
              <th className="pb-3 pr-3">{en ? "Buy Price (Ask)" : "Vételi ár (Ask)"}</th>
              <th className="pb-3 pr-3">{en ? "Sell Price (Bid)" : "Eladási ár (Bid)"}</th>
              <th className="pb-3 pr-3">{en ? "Top Liquidity" : "Top-of-Book Mélység"}</th>
              <th className="pb-3 pr-3">
                <span className="inline-flex items-center gap-1">
                  {en ? "Est. Taker Fee" : "Becsült Taker Fee"} <GlossaryInfo term="TAKER_FEE" lang={lang} />
                </span>
              </th>
              <th className="pb-3 text-right">{en ? "Diff vs Cheapest" : "Különbség a legolcsóbbtól"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] font-mono">
            {(exchanges || []).map((ex) => {
              const isLive = ex.status === "live";
              const rowCls = ex.isCheapestAsk
                ? "bg-emerald-500/[0.09] hover:bg-emerald-500/[0.13]"
                : ex.isHighestBid
                  ? "bg-rose-500/[0.08] hover:bg-rose-500/[0.12]"
                  : "hover:bg-white/[0.02]";
              return (
                <tr key={ex.exchange} className={`transition-colors ${rowCls}`}>
                  <td className="py-3.5 pr-3 font-sans">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isLive ? "bg-emerald-400" : ex.status === "closed_api" ? "bg-slate-600" : "bg-amber-400"
                        }`}
                      />
                      <span className="text-sm font-bold text-white">{ex.exchange}</span>
                      <span className="rounded border border-cyan-500/25 bg-cyan-500/[0.08] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-cyan-200">
                        {ex.regulator || "EU MiCA"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                          ex.feedType === "WS"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : ex.feedType === "REST"
                              ? "bg-violet-500/15 text-violet-300"
                              : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {ex.feedType}
                      </span>
                      {ex.isCheapestAsk && (
                        <span className="rounded bg-emerald-400/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300 ring-1 ring-inset ring-emerald-400/40">
                          {en ? "BEST BUY" : "LEGOLCSÓBB VÉTEL"}
                        </span>
                      )}
                      {ex.isHighestBid && (
                        <span className="rounded bg-rose-400/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-300 ring-1 ring-inset ring-rose-400/40">
                          {en ? "BEST SELL" : "LEGDRÁGÁBB ELADÁS"}
                        </span>
                      )}
                    </div>
                    {!isLive && (
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                        <Lock className="h-3 w-3 shrink-0" />
                        <span>{en ? ex.noteEn : ex.noteHu}</span>
                      </div>
                    )}
                    {isLive && ex.note && <div className="mt-0.5 text-[10px] text-slate-500">{ex.note}</div>}
                  </td>

                  <td className="py-3.5 pr-3">
                    {isLive ? (
                      <span className={`text-sm font-bold ${ex.isCheapestAsk ? "text-emerald-300" : "text-slate-100"}`}>
                        {fmtQuotePrice(ex.ask, quoteSymbol)}
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>

                  <td className="py-3.5 pr-3">
                    {isLive ? (
                      <span className={`text-sm font-bold ${ex.isHighestBid ? "text-rose-300" : "text-slate-200"}`}>
                        {fmtQuotePrice(ex.bid, quoteSymbol)}
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>

                  <td className="py-3.5 pr-3 text-[11px] text-slate-400">
                    {isLive && (ex.bidSize || ex.askSize) ? (
                      <div>
                        <span className="text-emerald-300/80">B: {ex.bidSize ?? "—"}</span>{" "}
                        <span className="text-slate-600">/</span>{" "}
                        <span className="text-rose-300/80">A: {ex.askSize ?? "—"}</span>{" "}
                        <span className="text-[10px] text-slate-500">{base}</span>
                      </div>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>

                  <td className="py-3.5 pr-3 text-amber-200">
                    {typeof ex.takerFeePct === "number" ? `${ex.takerFeePct.toFixed(2)}%` : "—"}
                    {ex.exchangeStdFeePct != null && ex.exchangeStdFeePct !== ex.takerFeePct && (
                      <span className="ml-1 text-[10px] text-slate-500">(std {ex.exchangeStdFeePct}%)</span>
                    )}
                  </td>

                  <td className="py-3.5 text-right">
                    {isLive ? (
                      ex.isCheapestAsk ? (
                        <span className="font-bold text-emerald-300">0.00% (Min Ask)</span>
                      ) : (
                        <span className="text-slate-300">
                          +{fmtQuotePrice(ex.diffFromCheapestAbs, quoteSymbol)}{" "}
                          <span className="text-[10px] text-slate-500">(+{ex.diffFromCheapestPct?.toFixed(3)}%)</span>
                        </span>
                      )
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});

/* ============================================================================
 * MAIN ISOLATED PANEL (SSE Stream + 10s fallback + Zero Parent Re-renders)
 * ========================================================================== */
export default function MicaArbitragePanel({ lang = "hu", fxRates = null }) {
  const en = lang === "en";
  const [base, setBase] = useState("BTC");
  const [quote, setQuote] = useState("EUR");
  const [feeMode, setFeeMode] = useState("standard");
  const [tradeHufInput, setTradeHufInput] = useState(() => {
    try {
      const saved = localStorage.getItem(ARB_TRADE_HUF_KEY);
      if (saved && saved.trim() !== "") return saved;
    } catch {
      // ignore
    }
    return "1000000";
  });
  const [debouncedHuf, setDebouncedHuf] = useState(1000000);
  const [streamActive, setStreamActive] = useState(true);
  const [soundOn, setSoundOn] = useState(false);
  const [snap, setSnap] = useState(null);
  const [connState, setConnState] = useState("connecting");
  const [tickCount, setTickCount] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(ARB_TRADE_HUF_KEY, tradeHufInput);
    } catch {
      // ignore
    }
    const parsed = parseFloat(String(tradeHufInput).replace(/[^0-9.]/g, ""));
    const safeHuf = Number.isFinite(parsed) && parsed >= 10000 ? parsed : 100000;
    const t = setTimeout(() => setDebouncedHuf(safeHuf), 350);
    return () => clearTimeout(t);
  }, [tradeHufInput]);

  const hufRate = useMemo(() => {
    if (fxRates && typeof fxRates[quote] === "number" && fxRates[quote] > 0) return fxRates[quote];
    return quote === "EUR" ? 375 : quote === "CAD" ? 240 : 345;
  }, [fxRates, quote]);

  const tradeAmount = useMemo(
    () => Math.max(100, Math.min(1000000, Math.round(debouncedHuf / hufRate))),
    [debouncedHuf, hufRate]
  );

  const symbol = `${base}/${quote}`;

  const fetchOnce = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/arbitrage/scanner?symbol=${encodeURIComponent(symbol)}&fee_mode=${encodeURIComponent(feeMode)}&trade_amount=${tradeAmount}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const json = await res.json();
      if (json?.ok) {
        setSnap(json);
        setTickCount((c) => c + 1);
      }
    } catch {
      // ignore transient error
    }
  }, [symbol, feeMode, tradeAmount]);

  useEffect(() => {
    if (!streamActive) {
      setConnState("paused");
      return undefined;
    }

    setConnState("connecting");
    let es = null;
    let fallbackTimer = null;
    let closed = false;

    const closeAll = () => {
      if (es) {
        es.close();
        es = null;
      }
      if (fallbackTimer) {
        clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const startFallback = () => {
      if (closed || fallbackTimer) return;
      setConnState("fallback");
      fetchOnce();
      fallbackTimer = setInterval(fetchOnce, 10000);
    };

    const connect = () => {
      if (closed || document.visibilityState === "hidden") return;
      closeAll();
      try {
        const url = `/api/arbitrage/stream?symbol=${encodeURIComponent(symbol)}&fee_mode=${encodeURIComponent(feeMode)}&trade_amount=${tradeAmount}`;
        es = new EventSource(url);
        es.onopen = () => {
          if (!closed) setConnState("live");
        };
        es.onmessage = (ev) => {
          if (closed) return;
          try {
            const parsed = JSON.parse(ev.data);
            if (parsed?.ok) {
              setSnap(parsed);
              setConnState("live");
              setTickCount((c) => c + 1);
            }
          } catch {
            // ignore malformed chunk
          }
        };
        es.onerror = () => {
          closeAll();
          startFallback();
        };
      } catch {
        startFallback();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        closeAll();
        setConnState("paused");
      } else {
        connect();
      }
    };

    connect();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      closeAll();
    };
  }, [symbol, feeMode, tradeAmount, streamActive, fetchOnce]);

  return (
    <div className="space-y-6">
      {/* Control Bar */}
      <section className="rounded-3xl border border-white/[0.08] bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
              <Radio className="h-4 w-4" />
              <span>{en ? "EU MiCA & CAD Top 12 Arbitrage Scanner" : "EU MiCA & CAD Top 12 Árbitrázs Scanner"}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                  connState === "live"
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40"
                    : connState === "paused"
                      ? "bg-slate-800 text-slate-400"
                      : "bg-amber-500/20 text-amber-300"
                }`}
              >
                <Wifi className="h-3 w-3" />
                {connState === "live" ? "SSE + WS LIVE" : connState === "paused" ? "PAUSED" : "SYNCING"}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {en
                ? "100% EU MiCA CASP Licensed Only · Kraken · OKX · Bybit EU · Coinbase · Bitvavo · Bitstamp · Bitpanda · Crypto.com (On-Demand WS · Auto-Sleep RAM)."
                : "100% EU MiCA (CASP) engedélyes tőzsdék · Kraken · OKX · Bybit EU · Coinbase · Bitvavo · Bitstamp · Bitpanda · Crypto.com (On-Demand WS · Auto-Sleep RAM)."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quote selector */}
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-slate-950/75 p-1">
              {QUOTES.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setQuote(q.id)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    quote === q.id ? "bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/40" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Fee Mode selector */}
            <select
              value={feeMode}
              onChange={(e) => setFeeMode(e.target.value)}
              aria-label="Fee model"
              className="rounded-xl border border-white/[0.08] bg-slate-950/85 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-200 outline-none focus:border-cyan-400/40"
            >
              <option value="standard">{en ? "Fee: Standard (2×0.20%)" : "Díj: Standard (2×0.20%)"}</option>
              <option value="exchange">{en ? "Fee: Exchange Taker" : "Díj: Tőzsde-specifikus"}</option>
              <option value="vip">{en ? "Fee: Pro/VIP (2×0.10%)" : "Díj: Pro/VIP (2×0.10%)"}</option>
            </select>

            {/* Free Trade Size (Ft / HUF) Input — no presets */}
            <div className="flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-slate-950/85 px-2.5 py-1 text-[11px] focus-within:border-cyan-300">
              <span className="font-semibold text-slate-400">{en ? "Size:" : "Kötés:"}</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="1000000"
                value={tradeHufInput}
                onChange={(e) => setTradeHufInput(e.target.value.replace(/[^0-9]/g, ""))}
                className="w-24 bg-transparent text-right font-mono text-xs font-bold text-cyan-200 placeholder-slate-600 outline-none"
              />
              <span className="font-mono font-bold text-cyan-400">Ft</span>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                if (next) playArbChime();
              }}
              title={en ? "Sound alert on ACTIVE arbitrage" : "Hangjelzés aktív árbitrázsnál"}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                soundOn
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                  : "border-white/[0.08] bg-slate-950/75 text-slate-400 hover:text-white"
              }`}
            >
              {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setStreamActive((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                streamActive
                  ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                  : "border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
              }`}
            >
              {streamActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {streamActive ? (en ? "Auto-Stream ON" : "Élő Stream BE") : en ? "Paused" : "Szüneteltetve"}
            </button>

            <button
              type="button"
              onClick={fetchOnce}
              title={en ? "Refresh snapshot" : "Azonnali frissítés"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-slate-950/75 text-slate-300 hover:border-cyan-400/40 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Top 12 Coin Quick Selector */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-3">
          {TOP_BASES.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBase(b)}
              className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                base === b
                  ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-400/45"
                  : "bg-slate-950/60 text-slate-400 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              {b}/{quote}
            </button>
          ))}
        </div>

        {/* Live Telemetry Strip */}
        {snap && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 font-mono text-[10px] text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {en ? "Active Pair:" : "Aktív pár:"} <strong className="text-white">{snap.symbol}</strong>
              </span>
              <span>
                {en ? "Live Exchanges:" : "Aktív tőzsdék:"}{" "}
                <strong className="text-emerald-300">{snap.liveCount}</strong>
              </span>
              <span>
                {en ? "Connected Feeds:" : "Élő adatforrások:"}{" "}
                <strong className="text-cyan-300">
                  {snap.wsLiveCount}/{snap.wsTotalCount || 8}
                </strong>
              </span>
            </div>
            <div>
              {en ? "Updates:" : "Frissítések:"} <strong className="text-slate-200">{tickCount}</strong> ·{" "}
              {new Date(snap.timestamp).toLocaleTimeString(en ? "en-US" : "hu-HU")}
            </div>
          </div>
        )}
      </section>

      {/* Flash Alert Banner */}
      <FlashArbitrageBanner
        opp={snap?.arbitrage_opportunity}
        soundOn={soundOn}
        en={en}
        hufRate={hufRate}
        tradeHuf={debouncedHuf}
      />

      {/* Top 12 Live Spread Radar */}
      <LivePairMatrix
        matrix={snap?.pairMatrix}
        activeBase={base}
        quote={quote}
        onSelectBase={setBase}
        en={en}
      />

      {/* Micro-Scaled BarChart */}
      <MicroScaledPriceChart
        exchanges={snap?.exchanges}
        quoteSymbol={snap?.quoteSymbol || "€"}
        en={en}
        lang={lang}
      />

      {/* Exchange Orderbook & Cost Table */}
      <ExchangeOrderbookTable
        exchanges={snap?.exchanges}
        quoteSymbol={snap?.quoteSymbol || "€"}
        base={base}
        en={en}
        lang={lang}
      />
    </div>
  );
}

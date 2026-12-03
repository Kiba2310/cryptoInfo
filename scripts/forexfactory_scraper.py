#!/usr/bin/env python3
"""
Forex Factory High & Medium Impact Calendar Fetcher (Zero Dependencies)
=======================================================================
Lekéri a Forex Factory hivatalos publikus heti gazdasági naptár feedjét
(nfs.faireconomy.media), kiszűri a High és Medium impact eseményeket,
helyi cache-t használ a 429-es rate limit elkerüléséhez, és kiírja
táblázatba, JSON-be vagy CSV-be.

Használat:
    python scripts/forexfactory_scraper.py
    python scripts/forexfactory_scraper.py --currencies USD EUR
    python scripts/forexfactory_scraper.py --upcoming --output ff_events.json
    python scripts/forexfactory_scraper.py --week both --csv ff_events.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

FEEDS = {
    "this": "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
    "next": "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
}

DEFAULT_IMPACTS = ("High", "Medium")
DEFAULT_CACHE_DIR = Path(__file__).resolve().parent / ".cache"
DEFAULT_CACHE_TTL_SEC = 15 * 60  # 15 perc (Forex Factory szigorúan rate-limitel)


def _fetch_feed(week: str, cache_dir: Path, cache_ttl: int, force: bool = False) -> list[dict[str, Any]]:
    url = FEEDS[week]
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / f"ff_calendar_{week}.json"

    if not force and cache_file.exists():
        age = time.time() - cache_file.stat().st_mtime
        if age < cache_ttl:
            return json.loads(cache_file.read_text(encoding="utf-8"))

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "TerminalAlpha-FF-Fetcher/1.0",
            "Accept": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw_text = resp.read().decode("utf-8")
            data = json.loads(raw_text)
            if not isinstance(data, list):
                raise ValueError("Váratlan JSON formátum a Forex Factory feedből.")
            cache_file.write_text(raw_text, encoding="utf-8")
            return data
    except urllib.error.HTTPError as exc:
        if cache_file.exists():
            print(
                f"[WARN] HTTP {exc.code} ({week} week) — a korábbi cache-elt adatok használata.",
                file=sys.stderr,
            )
            return json.loads(cache_file.read_text(encoding="utf-8"))
        if exc.code == 429:
            raise RuntimeError(
                "Forex Factory 429 Too Many Requests — várj pár percet, majd próbáld újra."
            ) from exc
        raise RuntimeError(f"HTTP hiba ({exc.code}): {exc.reason}") from exc
    except urllib.error.URLError as exc:
        if cache_file.exists():
            print(
                f"[WARN] Hálózati hiba ({exc.reason}) — a korábbi cache-elt adatok használata.",
                file=sys.stderr,
            )
            return json.loads(cache_file.read_text(encoding="utf-8"))
        raise RuntimeError(f"Hálózati hiba: {exc.reason}") from exc


def _parse_iso_utc(date_str: str) -> datetime | None:
    if not date_str:
        return None
    try:
        dt = datetime.fromisoformat(date_str.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def fetch_events(
    week: str = "this",
    impacts: tuple[str, ...] = DEFAULT_IMPACTS,
    currencies: list[str] | None = None,
    upcoming_only: bool = False,
    cache_dir: Path = DEFAULT_CACHE_DIR,
    cache_ttl: int = DEFAULT_CACHE_TTL_SEC,
    force: bool = False,
) -> list[dict[str, Any]]:
    """Lekéri és kiszűri a Forex Factory High/Medium impact eseményeit."""
    weeks = ["this", "next"] if week == "both" else [week]
    raw_items: list[dict[str, Any]] = []
    for w in weeks:
        raw_items.extend(_fetch_feed(w, cache_dir=cache_dir, cache_ttl=cache_ttl, force=force))

    allowed_impacts = {i.strip().lower() for i in impacts}
    allowed_currencies = {c.strip().upper() for c in currencies} if currencies else None
    now_utc = datetime.now(timezone.utc)

    results: list[dict[str, Any]] = []
    for item in raw_items:
        impact = str(item.get("impact", "")).strip()
        if impact.lower() not in allowed_impacts:
            continue

        country = str(item.get("country", "")).strip().upper()
        if allowed_currencies and country not in allowed_currencies:
            continue

        dt_utc = _parse_iso_utc(str(item.get("date", "")))
        if upcoming_only and dt_utc and dt_utc <= now_utc:
            continue

        results.append(
            {
                "datetime_utc": dt_utc.strftime("%Y-%m-%d %H:%M UTC") if dt_utc else item.get("date", ""),
                "iso_date": item.get("date", ""),
                "country": country,
                "impact": impact,
                "title": str(item.get("title", "")).strip(),
                "previous": str(item.get("previous", "")).strip() or None,
                "forecast": str(item.get("forecast", "")).strip() or None,
                "status": "passed" if (dt_utc and dt_utc <= now_utc) else "upcoming",
            }
        )

    results.sort(key=lambda e: e["iso_date"])
    return results


def print_table(events: list[dict[str, Any]]) -> None:
    if not events:
        print("Nincs a szűrésnek megfelelő esemény.")
        return

    header = f"{'TIME (UTC)':<18}  {'CCY':<4}  {'IMPACT':<7}  {'PREV':<10}  {'FCST':<10}  {'EVENT'}"
    print(header)
    print("-" * len(header) + "-" * 24)
    for ev in events:
        prev = ev["previous"] or "-"
        fcst = ev["forecast"] or "-"
        print(
            f"{ev['datetime_utc']:<18}  {ev['country']:<4}  {ev['impact']:<7}  "
            f"{prev:<10}  {fcst:<10}  {ev['title']}"
        )
    print(f"\nÖsszesen: {len(events)} esemény.")


def save_json(events: list[dict[str, Any]], path: Path) -> None:
    path.write_text(json.dumps(events, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"JSON mentve: {path}")


def save_csv(events: list[dict[str, Any]], path: Path) -> None:
    fieldnames = ["datetime_utc", "iso_date", "country", "impact", "title", "previous", "forecast", "status"]
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(events)
    print(f"CSV mentve: {path}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Forex Factory High és Medium impact hírek/események lekérdezése."
    )
    parser.add_argument(
        "--week",
        choices=["this", "next", "both"],
        default="this",
        help="Melyik hét naptára (alapértelmezett: this).",
    )
    parser.add_argument(
        "--impacts",
        nargs="+",
        default=list(DEFAULT_IMPACTS),
        help="Impact szintek (alapértelmezett: High Medium).",
    )
    parser.add_argument(
        "--currencies",
        nargs="+",
        default=None,
        help="Devizaszűrő, pl.: --currencies USD EUR GBP",
    )
    parser.add_argument(
        "--upcoming",
        action="store_true",
        help="Csak a még hátralévő események megjelenítése.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Cache figyelmen kívül hagyása és friss lekérés.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Eredmény mentése JSON fájlba.",
    )
    parser.add_argument(
        "--csv",
        type=Path,
        default=None,
        help="Eredmény mentése CSV fájlba.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Nyers JSON kimenet stdout-ra (API/backend integrációhoz).",
    )
    args = parser.parse_args()

    try:
        events = fetch_events(
            week=args.week,
            impacts=tuple(args.impacts),
            currencies=args.currencies,
            upcoming_only=args.upcoming,
            force=args.force,
        )
    except RuntimeError as exc:
        if args.json:
            print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        else:
            print(f"[HIBA] {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(events, ensure_ascii=False))
        return 0

    print_table(events)
    if args.output:
        save_json(events, args.output)
    if args.csv:
        save_csv(events, args.csv)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

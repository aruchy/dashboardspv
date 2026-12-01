# DESIGN.md — DashboardSPV

READ THIS FIRST. Every AI session must read this file before touching UI code.
Source of truth in code: `index.html` `:root` tokens (single-file dashboard, Rev21 live on Pages).
Last extracted: 2026-12-02 (VM copy). Pages is the reference; laptop copies lag.

## Identity (current, locked)

- Deep blue glass dashboard: dark navy canvas, glass cards, blue primary.
- Charts: ECharts (vendored inline per single-file reliability rule). Donut slices stay
  honest proportions with `selectedOffset: 0` — no pop-out slice effect (removed Rev21).

## Tokens (key set, from code — full set ~81 vars in `:root`)

| Token | Value |
|---|---|
| --bg-canvas | #040B18 |
| --bg-grad-start/mid/end | #08152C / #050E20 / #030914 |
| --solid-surface / -section / -card | #12233F / #0C1A32 / #152847 |
| --table-head-bg | #172B4B |
| --primary / -hover / -solid | #5BA8FF / #7CC0FF / #3B82F6 |
| --text-primary / -secondary / -muted | #F2F7FF / #C4D6F0 / #90ABD0 |
| --accent-cyan / -emerald / -rose / -violet | #38BDF8 / #34D399 / #FB7185 / #A78BFA |
| --success / --warning / --danger / --info | #34D399 / #FBBF24 / #FB7185 / #38BDF8 |
| --border-subtle / -strong | rgba(186,222,255,.15) / rgba(200,230,255,.30) |
| --glass-blur | blur(26px) saturate(180%) |

## Hard rules

- No new colors, fonts, or radius values. Reuse the 81 existing vars; ~62 hex values already
  exist in this file — the count must not grow.
- Semantic colors only for meaning (success/warning/danger/info + accent set for chart series).
- Vendor JS stays inline (no CDN) so PNG export and file upload keep working offline.
- Live-updating cards update the DOM in place; never rebuild innerHTML per tick (flicker).
- Forecast Building Block scales proportionally per brand (locked rule, Rev17+).
- Any visual change needs Rizkiana's verdict on the live Pages build.

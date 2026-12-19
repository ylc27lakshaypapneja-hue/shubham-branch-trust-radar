# Shubham Branch Trust Radar

A static, zero-backend executive audit dashboard built from 100% live public data across all **227 official Shubham Housing Finance branches** in India and the **M Serve** Google Play Store app.

> **Disclaimer:** Independent public-data analysis. Not affiliated with, sponsored by, or endorsed by Shubham Housing Development Finance Company Limited. Zero reviewer names or personal identifiers are stored.

## Views Included

1. **Maps Hygiene & Competitor Hijacks** — Direct competitor hijacks (5 branches returning Ummeed, Grihum, or Aham Housing Finance), Karnataka 0/9 blindspot, 6 active branches marked `CLOSED` on Google Maps, state coverage stacked chart, and worst-rated branches.
2. **All 227 Branches & Interactive India Map** — Color-coded Leaflet pin map across all 13 states, searchable/sortable/filterable 227-branch table, branch detail modal with anonymized Google Maps reviews, and one-click CSV export.
3. **Conduct & RBI Risk Themes** — Cross-channel 1–2★ complaints classified into 6 housing-finance & RBI-sensitive themes (highlighting the RBI Sept 2023 ₹5,000/day title-deed return rule) with anonymized verbatim quotes.
4. **M Serve App Friction (Play Store)** — Live breakdown of `com.nucleus.finnone.mobile.shubham.mserve.eng` (3.15★, 73% 1★ written reviews, 0% developer reply rate), quarterly trend, star histogram, Top 5 Quick Fixes, and searchable review feed.
5. **Methodology & Privacy** — Full transparency on matching guardrails (`≤ 35 km` + brand regex), deduplication, and zero-PII verification.

## Local Preview

```bash
cd shubham-branch-trust-radar
python3 -m http.server 8080
# Open http://localhost:8080
```

Click **Download PDF Summary** in the header to export a clean executive PDF via print-to-PDF.

## Refreshing the Data Pipeline

```bash
node scripts/1-scrape-branches.mjs
node scripts/2-fetch-google-maps.mjs
SSL_CERT_FILE=$(python3 -c "import certifi; print(certifi.where())") python3 scripts/3-fetch-playstore.py
node scripts/4-analyze-summary.mjs
node scripts/5-build-dashboard-data.mjs
```

#!/usr/bin/env python3
"""
3-fetch-playstore.py
Pulls all public Google Play Store reviews & metadata for Shubham M Serve
(com.nucleus.finnone.mobile.shubham.mserve.eng), anonymizing reviewer names
and redacting PII.
"""

import json
import os
import re
from datetime import datetime, timezone
from google_play_scraper import app as gp_app, reviews_all, Sort

APP_ID = "com.nucleus.finnone.mobile.shubham.mserve.eng"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "data", "playstore-latest.json")


def redact_pii(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", "[email]", text)
    text = re.sub(r"(?:\+91[\s-]?)?[6-9]\d{9}\b", "[phone]", text)
    text = re.sub(r"\b\d{10,}\b", "[id]", text)
    return text.strip()


def main():
    print(f"Fetching Play Store metadata for {APP_ID} ...")
    meta = gp_app(APP_ID, lang="en", country="in")

    print("Fetching all public Play Store reviews ...")
    raw_reviews = reviews_all(
        APP_ID,
        sleep_milliseconds=200,
        lang="en",
        country="in",
        sort=Sort.NEWEST,
    )

    cleaned = []
    for idx, r in enumerate(raw_reviews, start=1):
        at = r.get("at")
        replied_at = r.get("repliedAt")
        cleaned.append({
            "reviewId": f"play-{idx:04d}",
            "score": r.get("score"),
            "thumbsUpCount": r.get("thumbsUpCount", 0),
            "appVersion": r.get("reviewCreatedVersion") or r.get("appVersion"),
            "at": at.isoformat() if hasattr(at, "isoformat") else str(at) if at else None,
            "content": redact_pii(r.get("content") or ""),
            "hasReply": bool(r.get("replyContent")),
            "replyAt": replied_at.isoformat() if hasattr(replied_at, "isoformat") else str(replied_at) if replied_at else None,
        })

    payload = {
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "appId": APP_ID,
        "title": meta.get("title"),
        "score": meta.get("score"),
        "ratings": meta.get("ratings"),
        "reviewsCount": meta.get("reviews"),
        "installs": meta.get("installs"),
        "realInstalls": meta.get("realInstalls"),
        "version": meta.get("version"),
        "updated": meta.get("updated"),
        "histogram": meta.get("histogram"),
        "collectedReviewsCount": len(cleaned),
        "reviews": cleaned,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    print(f"Saved {len(cleaned)} Play Store reviews (rating {meta.get('score')}, {meta.get('installs')} installs) -> {OUT_PATH}")


if __name__ == "__main__":
    main()

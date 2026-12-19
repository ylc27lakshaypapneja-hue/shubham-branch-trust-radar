#!/usr/bin/env node
/**
 * 2-fetch-google-maps.mjs
 * Audits all official Shubham Housing Finance branches against Google Places API (New):
 * - Match status (matched, fallback_distant, competitor_or_unrelated, not_found)
 * - Rating, userRatingCount, businessStatus, phone hygiene
 * - Anonymized reviews (zero reviewer PII)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');

function loadKey() {
  if (process.env.GOOGLE_PLACES_API_KEY) return process.env.GOOGLE_PLACES_API_KEY.trim();
  const candidates = [
    path.join(ROOT, '.env'),
    path.resolve(ROOT, '..', 'lenskart-store-health-radar', '.env'),
    path.resolve(ROOT, '..', 'cashify-store-health-radar', '.env'),
    path.resolve(ROOT, '..', '.env.local'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const m = fs.readFileSync(p, 'utf8').match(/^GOOGLE_PLACES_API_KEY=(.+)$/m);
      if (m) return m[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  throw new Error('GOOGLE_PLACES_API_KEY not found');
}

function haversineKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some(v => typeof v !== 'number' || Number.isNaN(v))) return null;
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function redactPII(text) {
  if (!text) return '';
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]')
    .replace(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, '[phone]')
    .replace(/\b\d{10,}\b/g, '[id]')
    .trim();
}

function classifyPhone(phone) {
  if (!phone) return 'missing';
  const digits = phone.replace(/\D/g, '');
  if (digits.includes('18002582225')) return 'official_tollfree';
  if (digits.includes('7048951418')) return 'official_whatsapp';
  if (/^(?:91|0)?[6-9]\d{9}$/.test(digits)) return 'mobile_number';
  return 'landline_or_other';
}

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.rating',
  'places.userRatingCount',
  'places.formattedAddress',
  'places.nationalPhoneNumber',
  'places.location',
  'places.businessStatus',
  'places.googleMapsUri',
  'places.reviews',
].join(',');

async function searchPlace(branch, apiKey, attempt = 1) {
  const q = `Shubham Housing Finance ${branch.branchName} ${branch.state}`;
  const body = { textQuery: q, maxResultCount: 3 };
  if (branch.latitude && branch.longitude) {
    body.locationBias = {
      circle: {
        center: { latitude: branch.latitude, longitude: branch.longitude },
        radius: 20000.0,
      },
    };
  }

  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify(body),
  });

  if ((res.status === 429 || res.status >= 500) && attempt <= 3) {
    await new Promise(r => setTimeout(r, 800 * attempt));
    return searchPlace(branch, apiKey, attempt + 1);
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  return res.json();
}

async function main() {
  const apiKey = loadKey();
  const branchFile = path.join(DATA_DIR, 'branches-latest.json');
  const { branches } = JSON.parse(fs.readFileSync(branchFile, 'utf8'));

  console.log(`Auditing ${branches.length} branches on Google Maps (Places API New)...`);
  const results = new Array(branches.length);
  let done = 0;
  let nextIdx = 0;
  const CONCURRENCY = 8;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= branches.length) break;
      const b = branches[idx];
      try {
        const data = await searchPlace(b, apiKey);
        const places = data.places || [];
        const shubhamCandidate = places.find(p =>
          /shubham/i.test(p.displayName?.text || '')
        );
        const top = places[0] || null;

        let matchStatus = 'not_found';
        let matchedPlace = null;
        let distanceKm = null;

        if (shubhamCandidate) {
          const d = haversineKm(
            b.latitude,
            b.longitude,
            shubhamCandidate.location?.latitude,
            shubhamCandidate.location?.longitude
          );
          distanceKm = d !== null ? Number(d.toFixed(2)) : null;
          if (d === null || d <= 35) {
            matchStatus = 'matched';
            matchedPlace = shubhamCandidate;
          } else {
            matchStatus = 'fallback_distant';
            matchedPlace = shubhamCandidate;
          }
        } else if (top) {
          matchStatus = 'competitor_or_unrelated';
        }

        const reviews =
          matchStatus === 'matched' && matchedPlace?.reviews
            ? matchedPlace.reviews.map((rev, rIdx) => ({
                reviewId: `${b.slug}-r${rIdx + 1}`,
                rating: rev.rating ?? null,
                publishTime: rev.publishTime || null,
                relativeTime: rev.relativePublishTimeDescription || null,
                text: redactPII(rev.originalText?.text || rev.text?.text || ''),
                language: rev.originalText?.languageCode || rev.text?.languageCode || null,
              }))
            : [];

        results[idx] = {
          branchId: b.id,
          branchName: b.branchName,
          slug: b.slug,
          state: b.state,
          city: b.city,
          pincode: b.pincode,
          officialAddress: b.address,
          latitude: b.latitude,
          longitude: b.longitude,
          matchStatus,
          distanceKm,
          placeId: matchedPlace?.id || null,
          mapsName: matchedPlace?.displayName?.text || null,
          mapsAddress: matchedPlace?.formattedAddress || null,
          mapsUri: matchedPlace?.googleMapsUri || null,
          businessStatus: matchedPlace?.businessStatus || null,
          rating: matchStatus === 'matched' ? (matchedPlace?.rating ?? null) : null,
          userRatingCount: matchStatus === 'matched' ? (matchedPlace?.userRatingCount ?? 0) : 0,
          phone: matchStatus === 'matched' ? (matchedPlace?.nationalPhoneNumber || null) : null,
          phoneStatus: matchStatus === 'matched' ? classifyPhone(matchedPlace?.nationalPhoneNumber) : null,
          topReturnedNonShubham:
            matchStatus === 'competitor_or_unrelated' ? (top?.displayName?.text || null) : null,
          sampledReviews: reviews,
        };
      } catch (err) {
        results[idx] = {
          branchId: b.id,
          branchName: b.branchName,
          slug: b.slug,
          state: b.state,
          matchStatus: 'error',
          error: err.message,
          userRatingCount: 0,
          sampledReviews: [],
        };
      }
      done++;
      if (done % 25 === 0 || done === branches.length) {
        console.log(`  Progress: ${done}/${branches.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  // Deduplicate placeIds across matched branches (flag shared/duplicate Maps listings)
  const placeIdCounts = {};
  for (const r of results) {
    if (r.matchStatus === 'matched' && r.placeId) {
      placeIdCounts[r.placeId] = (placeIdCounts[r.placeId] || 0) + 1;
    }
  }
  const seenPlaceIds = new Set();
  for (const r of results) {
    if (r.matchStatus === 'matched' && r.placeId) {
      r.isSharedListing = placeIdCounts[r.placeId] > 1;
      r.isPrimaryForPlaceId = !seenPlaceIds.has(r.placeId);
      seenPlaceIds.add(r.placeId);
    } else {
      r.isSharedListing = false;
      r.isPrimaryForPlaceId = false;
    }
  }

  const outPath = path.join(DATA_DIR, 'maps-audit-latest.json');
  fs.writeFileSync(
    outPath,
    JSON.stringify({ fetchedAt: new Date().toISOString(), totalBranches: results.length, branches: results }, null, 2)
  );
  console.log(`Saved Google Maps audit -> ${outPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

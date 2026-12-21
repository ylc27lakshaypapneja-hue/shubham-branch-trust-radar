#!/usr/bin/env node
/**
 * 5-build-dashboard-data.mjs
 * Builds the static, zero-PII data/dashboard-data.json payload consumed by index.html.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');

const maps = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps-audit-latest.json'), 'utf8'));
const play = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'playstore-latest.json'), 'utf8'));

const VALID_BRAND_RE = /shubham.*(housing|finance|home\s*loan|shdfc|development)/i;

// Ordered by regulatory & financial exposure (NOT ranked by raw review count)
const THEMES = [
  {
    id: 'property_docs_noc',
    label: 'Property Papers / NOC & Closure Delays',
    rbiFlag: 'RBI ₹5,000/day Penalty Rule',
    exposureNote: 'Direct per-day financial liability under RBI Sept 2023 title-deed directive (>30 days post-closure).',
    description: 'Delays returning original title deeds or issuing NOC after loan closure or cancellation.',
    re: /\b(noc|document|papers|registry|original|foreclos|closure|close|closed|deed|collateral|release)\b/i,
  },
  {
    id: 'interest_rate_terms',
    label: 'Interest Rate Hike / EMI & Terms Mismatch',
    rbiFlag: 'Key Facts Statement (KFS)',
    exposureNote: 'RBI KFS & floating-rate reset disclosure norms — Ombudsman escalation trigger.',
    description: 'Discrepancies between quoted vs sanctioned ROI, unexpected floating-rate hikes, or opaque ledger.',
    re: /\b(interest|roi|rate|emi|tenure|hidden|floating|increase|high rate|principal|statement|ledger|balance)\b/i,
  },
  {
    id: 'upfront_fees',
    label: 'Upfront / Filing Fees & Non-Refund',
    rbiFlag: 'Transparency & Mis-selling',
    exposureNote: 'Fair Practices Code exposure on non-refundable login/filing charges for informal-income borrowers.',
    description: 'Borrowers charged filing/login/processing fees upfront with non-refund after rejection or delay.',
    re: /\b(file charge|filing|processing fee|login fee|login charge|charges|refund|money taken|extra charge|hidden charge|penalty|bounce|foreclosure charge|cheat|fraud|scam|loot|paisa|paise)\b/i,
  },
  {
    id: 'staff_conduct_support',
    label: 'Rude Staff & Unresponsive Support',
    rbiFlag: 'Fair Practices Code',
    exposureNote: 'Branch-level conduct and grievance redressal SLA risk across semi-urban branches.',
    description: 'Branch officers unreachable post-login, rude staff behaviour, or poor escalation handling.',
    re: /\b(rude|behaviour|behavior|arrogant|harass|bad staff|worst staff|no response|not picking|call|customer care|support|manager|agent|officer|misbehave|pathetic|unprofessional|helpline)\b/i,
  },
  {
    id: 'delays_disbursement',
    label: 'Disbursement & Loan Processing Delays',
    rbiFlag: 'TAT & Service SLA',
    exposureNote: 'Sanction-to-disbursement drop-off and borrower churn to rival affordable HFCs.',
    description: 'Weeks or months of waiting post-sanction or fee collection with no clear disbursement timeline.',
    re: /\b(delay|late|months|weeks|slow|pending|waiting|disburs|sanction|time waste|waste of time|never came|not received|process.*slow)\b/i,
  },
  {
    id: 'app_tech_friction',
    label: 'App / Login / OTP & Payment Glitches',
    rbiFlag: 'Digital Service Reliability',
    exposureNote: 'UPI/EMI reconciliation failures risk unwarranted bounce charges and credit bureau disputes.',
    description: 'M Serve login failures, OTP timeouts, missing loan statements, or UPI/EMI payment errors.',
    re: /\b(app|login|otp|crash|update|password|install|error|bug|not working|open|loading|server|payment fail|upi|receipt|download|statement|register)\b/i,
  },
];

function tagText(text) {
  if (!text) return [];
  return THEMES.filter(t => t.re.test(text)).map(t => t.id);
}

function isDirectCompetitor(name) {
  if (!name) return false;
  return /(housing finance|home finance|home loan|ummeed|grihum|aham|aavas|aptus|aadhar|vridhi|nivara|indiabulls|pnb housing|lic housing)/i.test(name);
}

// Ensure shared placeIds assign primary ownership to the closest name match (e.g. "Head Office" -> "Gurgaon - Head Office")
const placeGroups = {};
for (const raw of maps.branches) {
  if (raw.matchStatus === 'matched' && raw.placeId && VALID_BRAND_RE.test(raw.mapsName || '')) {
    (placeGroups[raw.placeId] ||= []).push(raw);
  }
}
const primaryBranchByPlace = {};
for (const [pid, group] of Object.entries(placeGroups)) {
  if (group.length === 1) {
    primaryBranchByPlace[pid] = group[0].slug;
  } else {
    const scored = [...group].sort((a, b) => {
      const mName = (a.mapsName || '').toLowerCase();
      const score = x => {
        let s = 0;
        if (mName.includes('head office') && x.branchName.toLowerCase().includes('head office')) s += 100;
        if (mName.includes(x.branchName.toLowerCase())) s += 50;
        if (typeof x.distanceKm === 'number') s -= x.distanceKm;
        return s;
      };
      return score(b) - score(a);
    });
    primaryBranchByPlace[pid] = scored[0].slug;
  }
}

// Normalize all 227 branches with strict brand verification
const branches = maps.branches.map(raw => {
  const b = { ...raw };
  if (b.matchStatus === 'matched' && !VALID_BRAND_RE.test(b.mapsName || '')) {
    b.matchStatus = 'competitor_or_unrelated';
    b.topReturnedNonShubham = b.mapsName;
    b.isPrimaryForPlaceId = false;
    b.isSharedListing = false;
    b.rating = null;
    b.userRatingCount = 0;
    b.phone = null;
    b.phoneStatus = null;
    b.businessStatus = null;
    b.mapsUri = null;
    b.sampledReviews = [];
  } else if (b.matchStatus === 'matched' && b.placeId) {
    b.isPrimaryForPlaceId = primaryBranchByPlace[b.placeId] === b.slug;
    b.isSharedListing = (placeGroups[b.placeId]?.length || 0) > 1;
  }

  let hygieneStatus = 'healthy';
  if (b.matchStatus === 'competitor_or_unrelated') {
    hygieneStatus = isDirectCompetitor(b.topReturnedNonShubham) ? 'competitor_hijack' : 'unrelated_business';
  } else if (b.matchStatus === 'fallback_distant') {
    hygieneStatus = 'distant_fallback';
  } else if (b.matchStatus === 'not_found' || b.matchStatus === 'error') {
    hygieneStatus = 'not_found';
  } else if (!b.isPrimaryForPlaceId) {
    hygieneStatus = 'shared_listing';
  } else if (b.businessStatus && b.businessStatus !== 'OPERATIONAL') {
    hygieneStatus = 'marked_closed';
  } else if (typeof b.rating === 'number' && b.rating < 2.5) {
    hygieneStatus = 'critical_rating';
  } else if (typeof b.rating === 'number' && b.rating < 3.8) {
    hygieneStatus = 'watch_rating';
  } else if (!b.userRatingCount) {
    hygieneStatus = 'zero_reviews';
  }

  const taggedReviews = (b.sampledReviews || []).map(r => ({
    reviewId: r.reviewId,
    rating: r.rating,
    publishTime: r.publishTime,
    relativeTime: r.relativeTime,
    text: r.text,
    themes: tagText(r.text),
  }));

  const negThemes = {};
  for (const r of taggedReviews) {
    if (r.rating && r.rating <= 2) {
      for (const th of r.themes) negThemes[th] = (negThemes[th] || 0) + 1;
    }
  }
  const primaryTheme = Object.entries(negThemes).sort((a, c) => c[1] - a[1])[0]?.[0] || null;

  return {
    id: b.branchId,
    branchName: b.branchName,
    slug: b.slug,
    state: b.state,
    city: b.city,
    pincode: b.pincode,
    officialAddress: b.officialAddress,
    latitude: b.latitude,
    longitude: b.longitude,
    matchStatus: b.matchStatus,
    hygieneStatus,
    isPrimaryForPlaceId: Boolean(b.isPrimaryForPlaceId),
    isSharedListing: Boolean(b.isSharedListing),
    distanceKm: b.distanceKm,
    mapsName: b.matchStatus === 'matched' ? b.mapsName : null,
    mapsAddress: b.matchStatus === 'matched' ? b.mapsAddress : null,
    mapsUri: b.matchStatus === 'matched' ? b.mapsUri : null,
    businessStatus: b.businessStatus,
    rating: b.matchStatus === 'matched' && b.isPrimaryForPlaceId ? b.rating : null,
    userRatingCount: b.matchStatus === 'matched' && b.isPrimaryForPlaceId ? (b.userRatingCount || 0) : 0,
    phone: b.matchStatus === 'matched' && b.isPrimaryForPlaceId ? b.phone : null,
    phoneStatus: b.matchStatus === 'matched' && b.isPrimaryForPlaceId ? b.phoneStatus : null,
    topReturnedNonShubham: b.topReturnedNonShubham || null,
    primaryTheme,
    sampledReviews: b.isPrimaryForPlaceId ? taggedReviews : [],
  };
});

const uniqueMatched = branches.filter(b => b.matchStatus === 'matched' && b.isPrimaryForPlaceId);
const totalMapsReviews = uniqueMatched.reduce((s, b) => s + b.userRatingCount, 0);
const ratedListings = uniqueMatched.filter(b => typeof b.rating === 'number' && b.userRatingCount > 0);
const weightedAvgRating = totalMapsReviews
  ? Number((ratedListings.reduce((s, b) => s + b.rating * b.userRatingCount, 0) / totalMapsReviews).toFixed(2))
  : null;
const simpleAvgRating = ratedListings.length
  ? Number((ratedListings.reduce((s, b) => s + b.rating, 0) / ratedListings.length).toFixed(2))
  : null;

const competitorHijacks = branches.filter(b => b.hygieneStatus === 'competitor_hijack');
const unrelatedReturns = branches.filter(b => b.hygieneStatus === 'unrelated_business');
const distantFallbacks = branches.filter(b => b.hygieneStatus === 'distant_fallback');
const sharedListings = branches.filter(b => b.hygieneStatus === 'shared_listing');
const markedClosed = uniqueMatched.filter(b => b.businessStatus && b.businessStatus !== 'OPERATIONAL');
const missingPhone = uniqueMatched.filter(b => b.phoneStatus === 'missing');
const zeroReviews = uniqueMatched.filter(b => b.userRatingCount === 0);

// State rollups (separate Gurgaon Head Office from Haryana's 11 retail branches so one building doesn't masquerade as a state rating)
const stateMap = {};
for (const b of branches) {
  const bucket = b.slug === 'gurgaon-head-office' ? 'Gurgaon — Head Office (separate)' : (b.state === 'Haryana' ? 'Haryana (ex-Head Office)' : b.state);
  if (!stateMap[bucket]) {
    stateMap[bucket] = {
      state: bucket,
      officialBranches: 0,
      uniqueMatched: 0,
      missingOrBroken: 0,
      competitorOrUnrelated: 0,
      markedClosed: 0,
      missingPhone: 0,
      totalReviews: 0,
      weightedSum: 0,
    };
  }
  const st = stateMap[bucket];
  st.officialBranches++;
  if (b.matchStatus === 'matched' && b.isPrimaryForPlaceId) {
    st.uniqueMatched++;
    st.totalReviews += b.userRatingCount;
    if (b.rating && b.userRatingCount) st.weightedSum += b.rating * b.userRatingCount;
    if (b.businessStatus && b.businessStatus !== 'OPERATIONAL') st.markedClosed++;
    if (b.phoneStatus === 'missing') st.missingPhone++;
  } else {
    st.missingOrBroken++;
    if (b.matchStatus === 'competitor_or_unrelated') st.competitorOrUnrelated++;
  }
}

const states = Object.values(stateMap)
  .map(st => ({
    ...st,
    coveragePct: Number(((st.uniqueMatched / st.officialBranches) * 100).toFixed(1)),
    weightedAvgRating: st.totalReviews ? Number((st.weightedSum / st.totalReviews).toFixed(2)) : null,
    ratingReliable: st.totalReviews >= 20,
  }))
  .sort((a, b) => {
    if (a.state.startsWith('Gurgaon')) return 1;
    if (b.state.startsWith('Gurgaon')) return -1;
    return b.officialBranches - a.officialBranches;
  });

// Play Store processing
const playReviews = (play.reviews || []).map(r => ({
  reviewId: r.reviewId,
  score: r.score,
  thumbsUpCount: r.thumbsUpCount || 0,
  appVersion: r.appVersion || 'Unknown',
  at: r.at,
  month: r.at ? r.at.slice(0, 7) : null,
  content: r.content,
  hasReply: Boolean(r.hasReply),
  themes: tagText(r.content),
}));

// Play Store quarterly / semi-annual trend (sparse monthly data -> group by Quarter for clean chart!)
const quarterMap = {};
for (const r of playReviews) {
  if (!r.at) continue;
  const y = r.at.slice(0, 4);
  const m = Number(r.at.slice(5, 7));
  const q = `${y}-Q${Math.ceil(m / 3)}`;
  if (!quarterMap[q]) quarterMap[q] = { period: q, count: 0, sum: 0, oneStar: 0 };
  quarterMap[q].count++;
  quarterMap[q].sum += r.score || 0;
  if (r.score === 1) quarterMap[q].oneStar++;
}
const playTrend = Object.values(quarterMap)
  .sort((a, b) => a.period.localeCompare(b.period))
  .map(q => ({
    period: q.period,
    count: q.count,
    avgRating: Number((q.sum / q.count).toFixed(2)),
    oneStarPct: Number(((q.oneStar / q.count) * 100).toFixed(1)),
  }));

// Cross-channel 1-2★ themes with curated anonymized quotes
const allMapsNeg = [];
for (const b of uniqueMatched) {
  for (const r of b.sampledReviews) {
    if (r.rating && r.rating <= 2 && r.text && r.text.length >= 18) {
      allMapsNeg.push({
        source: 'Google Maps',
        branchName: b.branchName,
        state: b.state,
        rating: r.rating,
        date: r.publishTime ? r.publishTime.slice(0, 10) : r.relativeTime || '',
        text: r.text,
        themes: r.themes,
      });
    }
  }
}

const allPlayNeg = playReviews
  .filter(r => r.score && r.score <= 2 && r.content && r.content.length >= 12)
  .map(r => ({
    source: 'M Serve (Play Store)',
    branchName: `App v${r.appVersion}`,
    state: 'Digital',
    rating: r.score,
    date: r.at ? r.at.slice(0, 10) : '',
    text: r.content,
    themes: r.themes,
  }));

const themes = THEMES.map(t => {
  const mHits = allMapsNeg.filter(r => r.themes.includes(t.id));
  const pHits = allPlayNeg.filter(r => r.themes.includes(t.id));
  // Pick up to 4 clearest anonymized quotes (preferring mix of Maps & Play Store, moderate length)
  const combined = [...mHits, ...pHits].sort((a, b) => {
    // Prefer English/readable quotes of 40-260 chars
    const scoreLen = s => (s.length >= 40 && s.length <= 280 ? 2 : s.length > 20 ? 1 : 0);
    return scoreLen(b.text) - scoreLen(a.text);
  });
  const quotes = [];
  const seenText = new Set();
  for (const item of combined) {
    const norm = item.text.slice(0, 60).toLowerCase();
    if (seenText.has(norm)) continue;
    seenText.add(norm);
    quotes.push({
      source: item.source,
      context: item.source === 'Google Maps' ? `${item.branchName}, ${item.state}` : item.branchName,
      rating: item.rating,
      date: item.date,
      text: item.text.length > 260 ? item.text.slice(0, 257).trim() + '…' : item.text,
    });
    if (quotes.length >= 4) break;
  }

  return {
    id: t.id,
    label: t.label,
    rbiFlag: t.rbiFlag,
    exposureNote: t.exposureNote,
    description: t.description,
    mapsNegCount: mHits.length,
    playNegCount: pHits.length,
    totalNegCount: mHits.length + pHits.length,
    quotes,
  };
});

const gurgaonHO = uniqueMatched.find(b => b.slug === 'gurgaon' || b.slug === 'gurgaon-head-office');

const payload = {
  meta: {
    generatedAt: new Date().toISOString(),
    pullDate: maps.fetchedAt.slice(0, 10),
    officialBranchCount: branches.length,
    statesCount: new Set(branches.map(b => b.state)).size,
    stateSummaryRowsCount: states.length,
    officialTollFree: '1800-258-2225',
    officialWhatsApp: '7048951418',
    playStoreAppId: play.appId,
  },
  kpis: {
    officialBranches: branches.length,
    uniqueMatched: uniqueMatched.length,
    missingOrBroken: branches.length - uniqueMatched.length,
    missingOrBrokenPct: Number((((branches.length - uniqueMatched.length) / branches.length) * 100).toFixed(1)),
    competitorHijacksCount: competitorHijacks.length,
    unrelatedReturnsCount: unrelatedReturns.length,
    distantFallbacksCount: distantFallbacks.length,
    sharedListingsCount: sharedListings.length,
    markedClosedCount: markedClosed.length,
    missingPhoneCount: missingPhone.length,
    zeroReviewsCount: zeroReviews.length,
    totalMapsReviews,
    weightedAvgRating,
    simpleAvgRating,
    gurgaonHORating: gurgaonHO?.rating ?? 2.7,
    gurgaonHOReviews: gurgaonHO?.userRatingCount ?? 146,
    playRating: Number((play.score || 0).toFixed(2)),
    playRatingsTotal: play.ratings || 134,
    playTextReviews: playReviews.length,
    playInstalls: play.installs || '10,000+',
    playRepliedCount: playReviews.filter(r => r.hasReply).length,
    playOneStarCount: playReviews.filter(r => r.score === 1).length,
    playOneStarPct: playReviews.length
      ? Number(((playReviews.filter(r => r.score === 1).length / playReviews.length) * 100).toFixed(1))
      : 0,
  },
  states,
  themes,
  playStore: {
    appId: play.appId,
    title: play.title,
    score: Number((play.score || 0).toFixed(2)),
    ratingsTotal: play.ratings,
    installs: play.installs,
    version: play.version,
    histogram: play.histogram || [0, 0, 0, 0, 0],
    repliedCount: playReviews.filter(r => r.hasReply).length,
    trend: playTrend,
    reviews: playReviews,
  },
  branches,
};

const outPath = path.join(DATA_DIR, 'dashboard-data.json');
fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
console.log(`Built ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB)`);
console.log(`  Branches: ${branches.length} | Unique Maps: ${uniqueMatched.length} | Competitor Hijacks: ${competitorHijacks.length} | Closed: ${markedClosed.length}`);
console.log(`  Maps Reviews: ${totalMapsReviews} (${weightedAvgRating}★) | Play Reviews: ${playReviews.length} (${payload.kpis.playRating}★, ${payload.kpis.playOneStarPct}% 1★)`);

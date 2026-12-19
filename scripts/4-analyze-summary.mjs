#!/usr/bin/env node
/**
 * 4-analyze-summary.mjs
 * Computes comprehensive audit metrics and theme breakdown across:
 *   - data/maps-audit-latest.json (227 branches)
 *   - data/playstore-latest.json (M Serve app reviews)
 * Writes data/audit-summary.json and prints an executive summary.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');

const maps = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'maps-audit-latest.json'), 'utf8'));
const play = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'playstore-latest.json'), 'utf8'));

const THEMES = [
  {
    id: 'upfront_fees',
    label: 'Upfront / Filing / Processing Fees & Non-Refund',
    re: /\b(file charge|filing|processing fee|login fee|login charge|charges|refund|money taken|extra charge|hidden charge|penalty|bounce|foreclosure charge|cheat|fraud|scam|loot|paisa|paise)\b/i,
  },
  {
    id: 'delays_disbursement',
    label: 'Disbursement & Loan Processing Delays',
    re: /\b(delay|late|months|weeks|slow|pending|waiting|disburs|sanction|time waste|waste of time|never came|not received|process.*slow)\b/i,
  },
  {
    id: 'property_docs_noc',
    label: 'Property Papers / NOC / Loan Closure Delays',
    re: /\b(noc|document|papers|registry|original|foreclos|closure|close|closed|deed|collateral|release)\b/i,
  },
  {
    id: 'interest_rate_terms',
    label: 'Interest Rate Hike / EMI / Terms Mismatch',
    re: /\b(interest|roi|rate|emi|tenure|hidden|floating|increase|high rate|principal|statement|ledger|balance)\b/i,
  },
  {
    id: 'staff_conduct_support',
    label: 'Rude Staff / Unresponsive Support / Conduct',
    re: /\b(rude|behaviour|behavior|arrogant|harass|bad staff|worst staff|no response|not picking|call|customer care|support|manager|agent|officer|misbehave|pathetic|unprofessional|helpline)\b/i,
  },
  {
    id: 'app_tech_friction',
    label: 'App / Login / OTP / Payment Technical Glitches',
    re: /\b(app|login|otp|crash|update|password|install|error|bug|not working|open|loading|server|payment fail|upi|receipt|download|statement|register)\b/i,
  },
];

function tagText(text) {
  if (!text) return [];
  return THEMES.filter(t => t.re.test(text)).map(t => t.id);
}

const VALID_BRAND_RE = /shubham.*(housing|finance|home\s*loan|shdfc|development)/i;

// Re-classify any false-positive "Shubham Properties / Associates / Industries / Saree" matches
for (const b of maps.branches) {
  if (b.matchStatus === 'matched' && !VALID_BRAND_RE.test(b.mapsName || '')) {
    b.matchStatus = 'competitor_or_unrelated';
    b.topReturnedNonShubham = b.mapsName;
    b.isPrimaryForPlaceId = false;
    b.rating = null;
    b.userRatingCount = 0;
    b.sampledReviews = [];
  }
}

// 1. Maps match status breakdown
const statusCounts = {};
for (const b of maps.branches) {
  statusCounts[b.matchStatus] = (statusCounts[b.matchStatus] || 0) + 1;
}

const matched = maps.branches.filter(b => b.matchStatus === 'matched');
const uniqueMatched = matched.filter(b => b.isPrimaryForPlaceId);
const sharedDuplicates = matched.filter(b => !b.isPrimaryForPlaceId);
const distantFallback = maps.branches.filter(b => b.matchStatus === 'fallback_distant');
const competitorReturned = maps.branches.filter(b => b.matchStatus === 'competitor_or_unrelated');
const notFound = maps.branches.filter(b => b.matchStatus === 'not_found');

const closedListings = uniqueMatched.filter(b => b.businessStatus && b.businessStatus !== 'OPERATIONAL');

// Phone hygiene across unique matched listings
const phoneCounts = {};
for (const b of uniqueMatched) {
  phoneCounts[b.phoneStatus || 'missing'] = (phoneCounts[b.phoneStatus || 'missing'] || 0) + 1;
}

// Review counts & ratings (deduplicated by placeId!)
const totalMapsReviews = uniqueMatched.reduce((s, b) => s + (b.userRatingCount || 0), 0);
const ratedListings = uniqueMatched.filter(b => typeof b.rating === 'number' && b.userRatingCount > 0);
const weightedRatingSum = ratedListings.reduce((s, b) => s + b.rating * b.userRatingCount, 0);
const weightedAvgRating = totalMapsReviews ? Number((weightedRatingSum / totalMapsReviews).toFixed(2)) : null;
const simpleAvgRating = ratedListings.length
  ? Number((ratedListings.reduce((s, b) => s + b.rating, 0) / ratedListings.length).toFixed(2))
  : null;

const reviewBuckets = { '0': 0, '1-5': 0, '6-15': 0, '16-50': 0, '51+': 0 };
for (const b of uniqueMatched) {
  const c = b.userRatingCount || 0;
  if (c === 0) reviewBuckets['0']++;
  else if (c <= 5) reviewBuckets['1-5']++;
  else if (c <= 15) reviewBuckets['6-15']++;
  else if (c <= 50) reviewBuckets['16-50']++;
  else reviewBuckets['51+']++;
}

// Top by review volume
const topByVolume = [...uniqueMatched]
  .sort((a, b) => (b.userRatingCount || 0) - (a.userRatingCount || 0))
  .slice(0, 15)
  .map(b => ({
    branchName: b.branchName,
    state: b.state,
    mapsName: b.mapsName,
    rating: b.rating,
    reviews: b.userRatingCount,
    phoneStatus: b.phoneStatus,
  }));

// Worst rated (with >= 5 reviews)
const worstRated = [...uniqueMatched]
  .filter(b => (b.userRatingCount || 0) >= 5 && typeof b.rating === 'number')
  .sort((a, b) => a.rating - b.rating || b.userRatingCount - a.userRatingCount)
  .slice(0, 15)
  .map(b => ({
    branchName: b.branchName,
    state: b.state,
    mapsName: b.mapsName,
    rating: b.rating,
    reviews: b.userRatingCount,
  }));

// State-wise breakdown
const byState = {};
for (const b of maps.branches) {
  if (!byState[b.state]) {
    byState[b.state] = {
      state: b.state,
      officialBranches: 0,
      uniqueMatched: 0,
      missingOrBroken: 0,
      totalReviews: 0,
      weightedSum: 0,
      zeroReviewMatched: 0,
    };
  }
  const st = byState[b.state];
  st.officialBranches++;
  if (b.matchStatus === 'matched' && b.isPrimaryForPlaceId) {
    st.uniqueMatched++;
    st.totalReviews += b.userRatingCount || 0;
    if (b.rating && b.userRatingCount) st.weightedSum += b.rating * b.userRatingCount;
    if (!b.userRatingCount) st.zeroReviewMatched++;
  } else {
    st.missingOrBroken++;
  }
}
const stateRows = Object.values(byState)
  .map(st => ({
    state: st.state,
    officialBranches: st.officialBranches,
    uniqueMatched: st.uniqueMatched,
    missingOrBroken: st.missingOrBroken,
    totalReviews: st.totalReviews,
    weightedAvgRating: st.totalReviews ? Number((st.weightedSum / st.totalReviews).toFixed(2)) : null,
  }))
  .sort((a, b) => b.officialBranches - a.officialBranches);

// Collect all deduplicated Maps sampled reviews + Play Store reviews
const mapsReviews = [];
for (const b of uniqueMatched) {
  for (const r of b.sampledReviews || []) {
    mapsReviews.push({
      source: 'google_maps',
      branchName: b.branchName,
      state: b.state,
      rating: r.rating,
      date: r.publishTime,
      text: r.text,
      themes: tagText(r.text),
    });
  }
}

const playReviews = (play.reviews || []).map(r => ({
  source: 'play_store',
  rating: r.score,
  date: r.at,
  appVersion: r.appVersion,
  hasReply: r.hasReply,
  text: r.content,
  themes: tagText(r.content),
}));

const negMaps = mapsReviews.filter(r => r.rating && r.rating <= 2 && r.text);
const negPlay = playReviews.filter(r => r.rating && r.rating <= 2 && r.text);

const themeSummary = THEMES.map(t => ({
  id: t.id,
  label: t.label,
  mapsNegCount: negMaps.filter(r => r.themes.includes(t.id)).length,
  playNegCount: negPlay.filter(r => r.themes.includes(t.id)).length,
  totalNegCount:
    negMaps.filter(r => r.themes.includes(t.id)).length +
    negPlay.filter(r => r.themes.includes(t.id)).length,
})).sort((a, b) => b.totalNegCount - a.totalNegCount);

const playScoreDist = {};
for (const r of playReviews) {
  playScoreDist[r.rating] = (playScoreDist[r.rating] || 0) + 1;
}
const playReplied = playReviews.filter(r => r.hasReply).length;

const summary = {
  generatedAt: new Date().toISOString(),
  branchNetwork: {
    officialTotal: maps.totalBranches,
    statusCounts,
    uniqueMatchedListings: uniqueMatched.length,
    sharedDuplicateMatches: sharedDuplicates.length,
    distantFallbackCount: distantFallback.length,
    competitorReturnedCount: competitorReturned.length,
    notFoundCount: notFound.length,
    closedListingsCount: closedListings.length,
    closedListings: closedListings.map(b => ({ branchName: b.branchName, state: b.state, businessStatus: b.businessStatus })),
    phoneCounts,
  },
  mapsReviews: {
    totalDeduplicatedReviews: totalMapsReviews,
    weightedAvgRating,
    simpleAvgRating,
    ratedListingsCount: ratedListings.length,
    reviewBuckets,
    sampledTextReviewsTotal: mapsReviews.length,
    sampledNegTextReviews: negMaps.length,
    topByVolume,
    worstRated,
  },
  playStore: {
    appId: play.appId,
    title: play.title,
    score: Number((play.score || 0).toFixed(2)),
    ratingsTotal: play.ratings,
    reviewsMetaCount: play.reviewsCount,
    collectedTextReviews: playReviews.length,
    installs: play.installs,
    histogram: play.histogram,
    collectedScoreDist: playScoreDist,
    repliedCount: playReplied,
    negTextReviews: negPlay.length,
  },
  competitorHijacks: competitorReturned.map(b => ({
    branchName: b.branchName,
    state: b.state,
    returnedInstead: b.topReturnedNonShubham,
  })),
  themeSummary,
  stateRows,
};

fs.writeFileSync(path.join(DATA_DIR, 'audit-summary.json'), JSON.stringify(summary, null, 2));

console.log('=== SHUBHAM HOUSING FINANCE — LIVE AUDIT SUMMARY ===');
console.log(`Official branches scraped: ${maps.totalBranches} (across ${stateRows.length} states)`);
console.log('Maps Match Status:', JSON.stringify(statusCounts));
console.log(`  Unique local Maps listings: ${uniqueMatched.length}/${maps.totalBranches} (${((uniqueMatched.length/maps.totalBranches)*100).toFixed(1)}%)`);
console.log(`  Shared/duplicate listing hits: ${sharedDuplicates.length}`);
console.log(`  Distant fallback (>35km): ${distantFallback.length}`);
console.log(`  Competitor/unrelated returned: ${competitorReturned.length}`);
console.log(`  Not found at all: ${notFound.length}`);
console.log(`  Marked CLOSED on Maps: ${closedListings.length}`);
console.log('Phone Hygiene (unique matched):', JSON.stringify(phoneCounts));
console.log(`\nGoogle Maps Total Reviews (deduplicated): ${totalMapsReviews}`);
console.log(`  Weighted Avg Rating: ${weightedAvgRating}★ | Simple Avg Rating: ${simpleAvgRating}★`);
console.log('  Review Volume Buckets:', JSON.stringify(reviewBuckets));
console.log(`  Sampled reviews fetched: ${mapsReviews.length} (${negMaps.length} are 1-2★ with text)`);

console.log('\nPlay Store (M Serve):');
console.log(`  Rating: ${summary.playStore.score}★ | Ratings: ${play.ratings} | Text Reviews: ${playReviews.length} | Installs: ${play.installs} | Dev Replies: ${playReplied}/${playReviews.length}`);

console.log('\nTop 10 Branches by Google Maps Review Volume:');
for (const b of topByVolume.slice(0, 10)) {
  console.log(`  - [${b.state}] ${b.branchName}: ${b.rating ?? 'N/A'}★ (${b.reviews} reviews) [phone: ${b.phoneStatus}]`);
}

console.log('\nWorst Rated Branches (>= 5 reviews):');
for (const b of worstRated.slice(0, 10)) {
  console.log(`  - [${b.state}] ${b.branchName}: ${b.rating}★ (${b.reviews} reviews)`);
}

console.log('\nCompetitor / Unrelated Results Returned Instead of Shubham:');
for (const c of summary.competitorHijacks.slice(0, 15)) {
  console.log(`  - [${c.state}] ${c.branchName} -> "${c.returnedInstead}"`);
}

console.log('\n1-2★ Complaint Themes (Maps sampled + Play Store):');
for (const t of themeSummary) {
  console.log(`  - ${t.label}: ${t.totalNegCount} total (Maps: ${t.mapsNegCount}, Play: ${t.playNegCount})`);
}

console.log('\nState-wise Summary:');
for (const s of stateRows) {
  console.log(`  - ${s.state}: ${s.officialBranches} branches | ${s.uniqueMatched} matched | ${s.missingOrBroken} missing/broken | ${s.totalReviews} reviews | ${s.weightedAvgRating ?? 'N/A'}★`);
}

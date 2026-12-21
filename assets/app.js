/* Shubham Branch Trust Radar — Client Application */

let DATA = null;
let leafletMap = null;
let mapMarkersLayer = null;
let filteredBranches = [];

const THEME_LABELS = {
  staff_conduct_support: 'Staff & Support',
  app_tech_friction: 'App / Tech',
  upfront_fees: 'Upfront Fees',
  interest_rate_terms: 'ROI / Terms',
  delays_disbursement: 'Disbursement Delay',
  property_docs_noc: 'Property Docs / NOC',
};

const HYGIENE_META = {
  healthy: { label: 'Healthy (≥3.8★)', cls: 'badge-live', color: '#16a34a' },
  watch_rating: { label: 'Watch (2.5–3.7★)', cls: 'badge-warn', color: '#f59e0b' },
  critical_rating: { label: 'Critical (<2.5★)', cls: 'badge-danger', color: '#dc2626' },
  zero_reviews: { label: 'Matched · 0 Reviews', cls: 'badge-navy', color: '#2563eb' },
  competitor_hijack: { label: 'Competitor Hijack', cls: 'badge-danger', color: '#64748b' },
  unrelated_business: { label: 'Unrelated Business', cls: 'badge-danger', color: '#64748b' },
  distant_fallback: { label: 'Distant Fallback (>35km)', cls: 'badge-warn', color: '#64748b' },
  shared_listing: { label: 'Shared Listing', cls: 'badge-slate', color: '#64748b' },
  marked_closed: { label: 'Marked CLOSED', cls: 'badge-danger', color: '#64748b' },
  not_found: { label: 'Not Found', cls: 'badge-slate', color: '#64748b' },
};

const PHONE_LABELS = {
  official_tollfree: '<span class="badge badge-live">Official Toll-Free</span>',
  official_whatsapp: '<span class="badge badge-live">Official WhatsApp</span>',
  missing: '<span class="badge badge-warn">Missing Phone</span>',
  mobile_number: '<span class="badge badge-danger">Mobile Number</span>',
  landline_or_other: '<span class="badge badge-slate">Landline / Other</span>',
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function starsStr(rating) {
  if (typeof rating !== 'number') return '—';
  return `${rating.toFixed(1)}★`;
}

function ratingColorClass(rating) {
  if (typeof rating !== 'number') return '';
  if (rating < 2.5) return 'text-danger';
  if (rating < 3.8) return 'text-warn';
  return 'text-success';
}

async function init() {
  try {
    const res = await fetch('data/dashboard-data.json');
    if (!res.ok) throw new Error(`Failed to load dashboard-data.json (HTTP ${res.status})`);
    DATA = await res.json();
    renderAll();
    bindEvents();
  } catch (err) {
    const el = document.getElementById('load-error');
    el.textContent = `Error loading dashboard data: ${err.message}. Serve this folder via a local HTTP server (e.g. python3 -m http.server 8080).`;
    el.classList.remove('hidden');
  }
}

function renderAll() {
  const { meta, kpis } = DATA;
  document.getElementById('pull-date').textContent = meta.pullDate;
  document.getElementById('meta-branches').textContent = meta.officialBranchCount;

  document.getElementById('count-hygiene').textContent = `${kpis.missingOrBroken}`;
  document.getElementById('count-branches').textContent = `${kpis.officialBranches}`;
  document.getElementById('count-themes').textContent = `${DATA.themes.length}`;
  document.getElementById('count-play').textContent = `${kpis.playRating}★`;

  renderExecutiveBrief();
  renderHeadlineKpis();
  renderHygieneTab();
  populateBranchFilters();
  applyBranchFilters();
  renderThemesTab();
  renderPlayStoreTab();
}

function formatStateRatingCell(s) {
  if (!s.totalReviews) {
    return `<span class="mono" style="color:#64748b;">No listings / 0 rev (n=0)</span>`;
  }
  if (s.totalReviews < 20) {
    return `<span class="badge badge-slate">Indicative (n=${s.totalReviews})</span>`;
  }
  return `<span class="mono ${ratingColorClass(s.weightedAvgRating)}"><strong>${s.weightedAvgRating.toFixed(2)}★</strong></span> <span class="mono" style="color:#64748b;">(n=${s.totalReviews})</span>`;
}

function renderExecutiveBrief() {
  const { kpis } = DATA;
  const ratedBranchesCount = kpis.uniqueMatched - kpis.zeroReviewsCount;
  const invisibleCount = kpis.missingOrBroken + kpis.zeroReviewsCount;
  const nocTheme = DATA.themes.find(t => t.id === 'property_docs_noc');
  const nocTotal = nocTheme ? nocTheme.totalNegCount : 5;
  const nocMaps = nocTheme ? nocTheme.mapsNegCount : 4;
  const nocPlay = nocTheme ? nocTheme.playNegCount : 1;
  const playOneStarAllRatingsPct = Math.round((kpis.playOneStarCount / kpis.playRatingsTotal) * 100);

  const bullets = [
    `<strong>1. ${kpis.missingOrBroken} branches invisible on Maps, ${kpis.zeroReviewsCount} live but unrated (only ${ratedBranchesCount} of ${kpis.officialBranches} carry a rating):</strong> <strong>${kpis.missingOrBroken} have no unique local listing or a broken one</strong> (concentrated in Karnataka 0/9, Rajasthan 7/21, Gujarat 6/16, Tamil Nadu 11/27; plus ${kpis.markedClosedCount} marked CLOSED), and <strong>${kpis.zeroReviewsCount} matched listings have zero reviews</strong>.`,
    `<strong>2. Immediate branch fixes — worst ratings &amp; ${kpis.competitorHijacksCount} competitor hijacks:</strong> The two sharpest branch alerts are <strong>Belapur (1.3★ from 13 reviews)</strong> and <strong>Ahmedabad (1.0★ from 11 reviews)</strong>. Five branches return a rival HFC on Maps (fixable in a week): <strong>Deoli (RJ)</strong> &amp; <strong>Rajsamand (RJ)</strong> &rarr; <em>Ummeed</em>; <strong>Theni (TN)</strong> &rarr; <em>Aham</em>; <strong>Raebareli (UP)</strong> &amp; <strong>Shahjahanpur (UP)</strong> &rarr; <em>Grihum</em>.`,
    `<strong>3. Free digital quick win — 0 developer replies across all ${kpis.playTextReviews} M Serve Play Store reviews:</strong> Shubham has answered <strong>${kpis.playRepliedCount} of ${kpis.playTextReviews} written reviews</strong> (${kpis.playOneStarCount} of ${kpis.playTextReviews} written reviews = <strong>${kpis.playOneStarPct}%</strong> are 1★; ${kpis.playOneStarCount} of ${kpis.playRatingsTotal} total ratings = <strong>${playOneStarAllRatingsPct}%</strong>; app overall <strong>${kpis.playRating}★</strong>). ${nocTotal} public reviews (${nocMaps} Maps, ${nocPlay} Play) also mention delayed NOC/document return — worth an internal check given RBI's 30-day / ₹5,000-a-day directive.`,
  ];
  document.getElementById('exec-bullets').innerHTML = bullets
    .map(b => `<div class="exec-bullet">${b}</div>`)
    .join('');

  // Populate the key state spread table inside the 10-second brief
  const briefOrder = ['Tamil Nadu', 'Rajasthan', 'Gujarat', 'Karnataka', 'Delhi / NCR', 'Maharashtra', 'Uttar Pradesh', 'Madhya Pradesh'];
  const briefStates = briefOrder
    .map(name => DATA.states.find(s => s.state === name))
    .filter(Boolean);
  const briefTbody = document.getElementById('tbody-brief-states');
  if (briefTbody) {
    briefTbody.innerHTML = briefStates
      .map(s => {
        const covCls = s.coveragePct < 50 ? 'text-danger' : s.coveragePct < 75 ? 'text-warn' : 'text-success';
        return `
          <tr>
            <td><strong>${esc(s.state)}</strong></td>
            <td class="mono">${s.uniqueMatched} / ${s.officialBranches}</td>
            <td class="mono ${covCls}">${s.coveragePct.toFixed(1)}%</td>
            <td>${formatStateRatingCell(s)}</td>
          </tr>`;
      })
      .join('');
  }
}

function renderHeadlineKpis() {
  const { kpis } = DATA;
  const ratedBranchesCount = kpis.uniqueMatched - kpis.zeroReviewsCount;
  const invisibleCount = kpis.missingOrBroken + kpis.zeroReviewsCount;
  const invisiblePct = ((invisibleCount / kpis.officialBranches) * 100).toFixed(1);
  const gurgaonSharePct = Math.round((kpis.gurgaonHOReviews / kpis.totalMapsReviews) * 100);
  const playOneStarAllRatingsPct = Math.round((kpis.playOneStarCount / kpis.playRatingsTotal) * 100);
  const cards = [
    {
      label: 'Unlisted + Unrated',
      tag: `${invisiblePct}%`,
      value: `${kpis.missingOrBroken} + ${kpis.zeroReviewsCount}`,
      sub: `${kpis.missingOrBroken} invisible (missing/broken) + ${kpis.zeroReviewsCount} live with 0 reviews · ${ratedBranchesCount} rated`,
      cls: 'text-danger',
    },
    {
      label: 'Two Worst Rated Branches',
      tag: 'Call Today',
      value: `1.3★ · 1.0★`,
      sub: `Belapur 1.3★ (13 rev) · Ahmedabad 1.0★ (11 rev)`,
      cls: 'text-danger',
    },
    {
      label: `Maps Rating (${ratedBranchesCount} Rated)`,
      tag: `Not ${kpis.officialBranches}`,
      value: `${kpis.weightedAvgRating}★`,
      sub: `${kpis.totalMapsReviews} rev across ${ratedBranchesCount} rated branches · Gurgaon HO is ${kpis.gurgaonHOReviews}/${kpis.totalMapsReviews} (${gurgaonSharePct}%, ${kpis.gurgaonHORating}★)`,
      cls: 'text-warn',
    },
    {
      label: 'Competitor Hijacks + Closed',
      tag: 'Fix in 1 wk',
      value: `${kpis.competitorHijacksCount} + ${kpis.markedClosedCount}`,
      sub: `Deoli, Rajsamand, Theni, Raebareli, Shahjahanpur + ${kpis.markedClosedCount} closed`,
      cls: 'text-danger',
    },
    {
      label: 'Play Store Dev Replies',
      tag: 'Free Win',
      value: `${kpis.playRepliedCount} / ${kpis.playTextReviews}`,
      sub: `M Serve ${kpis.playRating}★ · ${kpis.playOneStarCount}/${kpis.playTextReviews} written (${kpis.playOneStarPct}%) are 1★ · ${playOneStarAllRatingsPct}% of ${kpis.playRatingsTotal} ratings`,
      cls: 'text-danger',
    },
  ];
  document.getElementById('headline-kpis').innerHTML = cards
    .map(
      c => `
      <article class="kpi-card">
        <div class="kpi-header">
          <span class="kpi-label">${c.label}</span>
          <span class="kpi-tag">${c.tag}</span>
        </div>
        <div class="kpi-value mono ${c.cls}">${c.value}</div>
        <div class="kpi-sub">${c.sub}</div>
      </article>`
    )
    .join('');
}

function renderHygieneTab() {
  const hijacks = DATA.branches.filter(b => b.hygieneStatus === 'competitor_hijack');
  const closed = DATA.branches.filter(b => b.hygieneStatus === 'marked_closed');
  const unrelated = DATA.branches.filter(b => b.hygieneStatus === 'unrelated_business');
  const worst = DATA.branches
    .filter(b => b.matchStatus === 'matched' && b.isPrimaryForPlaceId && b.userRatingCount >= 5 && typeof b.rating === 'number')
    .sort((a, b) => a.rating - b.rating || b.userRatingCount - a.userRatingCount)
    .slice(0, 12);

  document.getElementById('hijack-count').textContent = hijacks.length;
  document.getElementById('closed-count').textContent = closed.length;
  document.getElementById('unrelated-count').textContent = unrelated.length;

  document.getElementById('tbody-hijacks').innerHTML = hijacks
    .map(
      b => `
      <tr class="clickable" data-branch-slug="${esc(b.slug)}">
        <td><strong>${esc(b.branchName)}</strong></td>
        <td>${esc(b.state)}</td>
        <td><span class="badge badge-danger">${esc(b.topReturnedNonShubham)}</span></td>
      </tr>`
    )
    .join('');

  document.getElementById('tbody-closed').innerHTML = closed
    .map(
      b => `
      <tr class="clickable" data-branch-slug="${esc(b.slug)}">
        <td><strong>${esc(b.branchName)}</strong></td>
        <td>${esc(b.state)}</td>
        <td><span class="badge badge-warn">${esc(b.businessStatus)}</span></td>
        <td class="mono">${b.userRatingCount}</td>
      </tr>`
    )
    .join('');

  document.getElementById('tbody-unrelated').innerHTML = unrelated
    .map(
      b => `
      <tr class="clickable" data-branch-slug="${esc(b.slug)}">
        <td><strong>${esc(b.branchName)}</strong></td>
        <td>${esc(b.state)}</td>
        <td class="mono">${esc(b.pincode || '—')}</td>
        <td>${esc(b.topReturnedNonShubham)}</td>
      </tr>`
    )
    .join('');

  document.getElementById('tbody-worst').innerHTML = worst
    .map(
      b => `
      <tr class="clickable" data-branch-slug="${esc(b.slug)}">
        <td><strong>${esc(b.branchName)}</strong></td>
        <td>${esc(b.state)}</td>
        <td class="mono ${ratingColorClass(b.rating)}"><strong>${starsStr(b.rating)}</strong></td>
        <td class="mono">${b.userRatingCount}</td>
        <td>${PHONE_LABELS[b.phoneStatus] || '—'}</td>
      </tr>`
    )
    .join('');

  // Full 13-state spread table with n & Indicative flags (Haryana split into ex-HO retail branches + Gurgaon Head Office)
  const stateSpreadTbody = document.getElementById('tbody-state-spread');
  if (stateSpreadTbody) {
    const rows = [];
    for (const s of DATA.states) {
      if (s.state === 'Haryana') {
        const hoRev = DATA.kpis.gurgaonHOReviews || 146;
        const hoRating = DATA.kpis.gurgaonHORating || 2.7;
        const restBranches = s.officialBranches - 1;
        const restMatched = s.uniqueMatched - 1;
        const restCov = Number(((restMatched / restBranches) * 100).toFixed(1));
        const restRev = s.totalReviews - hoRev;
        const covCls = restCov < 50 ? 'text-danger' : restCov < 75 ? 'text-warn' : 'text-success';
        rows.push(`
          <tr>
            <td><strong>Haryana (ex-Head Office)</strong></td>
            <td class="mono">${restMatched} / ${restBranches}</td>
            <td class="mono ${covCls}">${restCov.toFixed(1)}%</td>
            <td><span class="badge badge-slate">Indicative (n=${restRev})</span></td>
          </tr>`);
        rows.push(`
          <tr style="background:#f8fafc;">
            <td><strong>Gurgaon — Head Office</strong> <span style="font-size:11px;color:#64748b;">(separated)</span></td>
            <td class="mono">1 / 1</td>
            <td class="mono text-success">100.0%</td>
            <td><span class="mono text-warn"><strong>${hoRating.toFixed(2)}★</strong></span> <span class="mono" style="color:#64748b;">(n=${hoRev})</span></td>
          </tr>`);
      } else {
        const covCls = s.coveragePct < 50 ? 'text-danger' : s.coveragePct < 75 ? 'text-warn' : 'text-success';
        rows.push(`
          <tr>
            <td><strong>${esc(s.state)}</strong></td>
            <td class="mono">${s.uniqueMatched} / ${s.officialBranches}</td>
            <td class="mono ${covCls}">${s.coveragePct.toFixed(1)}%</td>
            <td>${formatStateRatingCell(s)}</td>
          </tr>`);
      }
    }
    stateSpreadTbody.innerHTML = rows.join('');
  }

  // State coverage stacked bar chart
  const ctx = document.getElementById('chart-state-coverage');
  if (ctx && window.Chart) {
    new Chart(ctx, {
      type: 'bar',
      data: {
        labels: DATA.states.map(s => s.state),
        datasets: [
          {
            label: 'Unique Verified Maps Listing',
            data: DATA.states.map(s => s.uniqueMatched),
            backgroundColor: '#004a98',
            borderRadius: 4,
          },
          {
            label: 'Missing / Broken / Hijacked',
            data: DATA.states.map(s => s.missingOrBroken),
            backgroundColor: '#ef4444',
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true, grid: { color: '#e2e8f0' } },
          y: { stacked: true, grid: { display: false } },
        },
        plugins: {
          legend: { position: 'top' },
        },
      },
    });
  }
}

function populateBranchFilters() {
  const sel = document.getElementById('filter-state');
  for (const s of DATA.states) {
    const opt = document.createElement('option');
    opt.value = s.state;
    opt.textContent = `${s.state} (${s.officialBranches})`;
    sel.appendChild(opt);
  }
}

function applyBranchFilters() {
  const q = document.getElementById('filter-search').value.trim().toLowerCase();
  const st = document.getElementById('filter-state').value;
  const hyg = document.getElementById('filter-hygiene').value;
  const ph = document.getElementById('filter-phone').value;
  const sort = document.getElementById('filter-sort').value;

  let list = DATA.branches.filter(b => {
    if (st && b.state !== st) return false;
    if (hyg && b.hygieneStatus !== hyg) return false;
    if (ph && b.phoneStatus !== ph) return false;
    if (q) {
      const hay = `${b.branchName} ${b.city} ${b.state} ${b.pincode} ${b.officialAddress} ${b.topReturnedNonShubham || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === 'reviews_desc') {
    list.sort((a, b) => (b.userRatingCount || 0) - (a.userRatingCount || 0) || a.branchName.localeCompare(b.branchName));
  } else if (sort === 'rating_asc') {
    list.sort((a, b) => (a.rating ?? 99) - (b.rating ?? 99) || (b.userRatingCount || 0) - (a.userRatingCount || 0));
  } else if (sort === 'rating_desc') {
    list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || (b.userRatingCount || 0) - (a.userRatingCount || 0));
  } else {
    list.sort((a, b) => a.branchName.localeCompare(b.branchName));
  }

  filteredBranches = list;
  document.getElementById('table-showing-count').textContent = `Showing ${list.length} of ${DATA.branches.length} branches`;

  document.getElementById('tbody-branches').innerHTML = list
    .map(b => {
      const hm = HYGIENE_META[b.hygieneStatus] || { label: b.hygieneStatus, cls: 'badge-slate' };
      const themePill = b.primaryTheme
        ? `<span class="badge badge-warn">${esc(THEME_LABELS[b.primaryTheme] || b.primaryTheme)}</span>`
        : '—';
      const subNote =
        b.topReturnedNonShubham
          ? `<div style="font-size:11px;color:#b91c1c;margin-top:2px;">Returned: ${esc(b.topReturnedNonShubham)}</div>`
          : '';
      return `
        <tr class="clickable" data-branch-slug="${esc(b.slug)}">
          <td>
            <strong>${esc(b.branchName)}</strong>
            <div style="font-size:11px;color:#64748b;">${esc(b.pincode || '')}</div>
            ${subNote}
          </td>
          <td>${esc(b.state)}</td>
          <td><span class="badge ${hm.cls}">${hm.label}</span></td>
          <td class="mono ${ratingColorClass(b.rating)}"><strong>${starsStr(b.rating)}</strong></td>
          <td class="mono">${b.userRatingCount}</td>
          <td>${b.phoneStatus ? PHONE_LABELS[b.phoneStatus] : '<span style="color:#94a3b8;">—</span>'}</td>
          <td>${themePill}</td>
        </tr>`;
    })
    .join('');

  if (leafletMap) renderMapMarkers(list);
}

function initMapIfNeeded() {
  if (leafletMap || !window.L) return;
  const el = document.getElementById('india-map');
  if (!el) return;
  leafletMap = L.map('india-map', { scrollWheelZoom: false }).setView([22.5, 79.0], 5);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 18,
  }).addTo(leafletMap);
  mapMarkersLayer = L.layerGroup().addTo(leafletMap);
  renderMapMarkers(filteredBranches.length ? filteredBranches : DATA.branches);
}

function renderMapMarkers(list) {
  if (!mapMarkersLayer) return;
  mapMarkersLayer.clearLayers();
  for (const b of list) {
    if (typeof b.latitude !== 'number' || typeof b.longitude !== 'number') continue;
    const hm = HYGIENE_META[b.hygieneStatus] || { label: b.hygieneStatus, color: '#64748b' };
    const radius = b.userRatingCount >= 50 ? 9 : b.userRatingCount >= 10 ? 7 : 5.5;
    const marker = L.circleMarker([b.latitude, b.longitude], {
      radius,
      fillColor: hm.color,
      color: '#ffffff',
      weight: 1.5,
      opacity: 1,
      fillOpacity: 0.88,
    });
    marker.bindPopup(
      `<strong>${esc(b.branchName)}</strong> (${esc(b.state)})<br/>
       Status: <b>${hm.label}</b><br/>
       Rating: <b>${starsStr(b.rating)}</b> (${b.userRatingCount} reviews)<br/>
       ${b.topReturnedNonShubham ? `Returned instead: <i>${esc(b.topReturnedNonShubham)}</i><br/>` : ''}
       <a href="#" onclick="window.__openBranchModal('${esc(b.slug)}');return false;">Inspect branch details →</a>`
    );
    marker.addTo(mapMarkersLayer);
  }
}

function renderThemesTab() {
  const matrixTbody = document.getElementById('tbody-exposure-matrix');
  if (matrixTbody) {
    matrixTbody.innerHTML = DATA.themes
      .map(
        t => `
        <tr>
          <td><strong>${esc(t.label)}</strong></td>
          <td><span class="badge ${t.id === 'property_docs_noc' ? 'badge-danger' : 'badge-warn'}">${esc(t.rbiFlag)}</span></td>
          <td class="mono">${t.mapsNegCount}</td>
          <td class="mono">${t.playNegCount}</td>
          <td style="font-size:12.5px;color:#475569;">${esc(t.exposureNote || t.description)}</td>
        </tr>`
      )
      .join('');
  }

  document.getElementById('themes-cards').innerHTML = DATA.themes
    .map(
      t => `
      <article class="theme-card ${t.id === 'property_docs_noc' ? 'border-danger' : ''}">
        <div class="theme-head">
          <h3>${esc(t.label)}</h3>
          <span class="badge ${t.id === 'property_docs_noc' ? 'badge-danger' : 'badge-warn'}">${esc(t.rbiFlag)}</span>
        </div>
        <p class="card-sub">${esc(t.exposureNote || t.description)}</p>
        <div class="theme-counts">
          <span class="badge badge-slate">Maps 1–2★: ${t.mapsNegCount}</span>
          <span class="badge badge-slate">Play Store 1–2★: ${t.playNegCount}</span>
        </div>
        ${
          t.quotes.length
            ? t.quotes
                .map(
                  q => `
              <div class="quote-box">
                “${esc(q.text)}”
                <div class="quote-meta">
                  <span><strong>${esc(q.source)}</strong> · ${esc(q.context)}</span>
                  <span class="mono">${q.rating}★ · ${esc(q.date)}</span>
                </div>
              </div>`
                )
                .join('')
            : '<p class="card-sub">No verbatim quotes captured.</p>'
        }
      </article>`
    )
    .join('');
}

function renderPlayStoreTab() {
  const { playStore, kpis } = DATA;
  const pkpis = [
    { label: 'Play Store Rating', tag: 'Live', value: `${playStore.score}★`, sub: `${playStore.ratingsTotal} total ratings · ${playStore.installs} installs`, cls: 'text-warn' },
    { label: '1★ Share (Written Reviews)', tag: `${kpis.playOneStarCount} of ${kpis.playTextReviews}`, value: `${kpis.playOneStarPct}%`, sub: `Written reviews (46/63 = 73%) · vs 34% of ${playStore.ratingsTotal} total star ratings`, cls: 'text-danger' },
    { label: 'Developer Reply Rate', tag: '0 Replies', value: '0%', sub: `0 of ${kpis.playTextReviews} reviews answered`, cls: 'text-danger' },
    { label: 'Current Version', tag: 'Android', value: `v${playStore.version || '—'}`, sub: 'M Serve – Shubham Housing Finance', cls: '' },
  ];
  document.getElementById('play-kpis').innerHTML = pkpis
    .map(
      c => `
      <article class="kpi-card">
        <div class="kpi-header">
          <span class="kpi-label">${c.label}</span>
          <span class="kpi-tag">${c.tag}</span>
        </div>
        <div class="kpi-value mono ${c.cls}">${c.value}</div>
        <div class="kpi-sub">${c.sub}</div>
      </article>`
    )
    .join('');

  // Trend chart
  const trendCtx = document.getElementById('chart-play-trend');
  if (trendCtx && window.Chart) {
    new Chart(trendCtx, {
      type: 'bar',
      data: {
        labels: playStore.trend.map(t => t.period),
        datasets: [
          {
            type: 'line',
            label: 'Avg Rating',
            data: playStore.trend.map(t => t.avgRating),
            borderColor: '#004a98',
            backgroundColor: '#004a98',
            tension: 0.25,
            yAxisID: 'y',
          },
          {
            type: 'bar',
            label: 'Written Reviews',
            data: playStore.trend.map(t => t.count),
            backgroundColor: 'rgba(247, 147, 30, 0.35)',
            borderRadius: 4,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 1, max: 5, position: 'left', title: { display: true, text: 'Avg Stars' } },
          y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Reviews' } },
        },
      },
    });
  }

  // Histogram chart
  const histCtx = document.getElementById('chart-play-hist');
  if (histCtx && window.Chart) {
    new Chart(histCtx, {
      type: 'bar',
      data: {
        labels: ['1★', '2★', '3★', '4★', '5★'],
        datasets: [
          {
            label: 'Ratings Count',
            data: playStore.histogram,
            backgroundColor: ['#dc2626', '#f97316', '#f59e0b', '#3b82f6', '#16a34a'],
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } },
      },
    });
  }

  renderPlayReviews();
}

function renderPlayReviews() {
  const q = document.getElementById('play-search').value.trim().toLowerCase();
  const star = document.getElementById('play-star-filter').value;
  const list = DATA.playStore.reviews.filter(r => {
    if (star && String(r.score) !== star) return false;
    if (q && !(r.content || '').toLowerCase().includes(q)) return false;
    return true;
  });

  document.getElementById('play-reviews-list').innerHTML = list.length
    ? list
        .map(
          r => `
          <article class="review-item">
            <div class="review-top">
              <span class="badge ${r.score <= 2 ? 'badge-danger' : r.score === 3 ? 'badge-warn' : 'badge-live'}">${r.score}★</span>
              <span class="mono" style="color:#64748b;">${esc((r.at || '').slice(0, 10))} · v${esc(r.appVersion)}</span>
            </div>
            <p class="review-text">${esc(r.content || '(No text)')}</p>
          </article>`
        )
        .join('')
    : '<p class="card-sub">No matching reviews.</p>';
}

function openBranchModal(slug) {
  const b = DATA.branches.find(x => x.slug === slug);
  if (!b) return;
  const hm = HYGIENE_META[b.hygieneStatus] || { label: b.hygieneStatus, cls: 'badge-slate' };

  document.getElementById('modal-branch-title').textContent = `${b.branchName} (${b.state})`;
  document.getElementById('modal-branch-sub').textContent = b.officialAddress || '';

  const reviewsHtml = b.sampledReviews.length
    ? b.sampledReviews
        .map(
          r => `
          <div class="quote-box">
            “${esc(r.text || '(Rating only, no text)')}”
            <div class="quote-meta">
              <span>${r.themes.map(th => THEME_LABELS[th] || th).join(', ') || 'General'}</span>
              <span class="mono">${r.rating}★ · ${esc(r.relativeTime || (r.publishTime || '').slice(0, 10))}</span>
            </div>
          </div>`
        )
        .join('')
    : '<p class="card-sub">No sampled Google Maps text reviews available for this branch.</p>';

  document.getElementById('modal-body').innerHTML = `
    <div class="modal-kv">
      <div class="kv-item">
        <span class="kv-label">Maps Audit Status</span>
        <span class="badge ${hm.cls}">${hm.label}</span>
        ${b.topReturnedNonShubham ? `<div style="margin-top:6px;color:#b91c1c;">Returned instead: <strong>${esc(b.topReturnedNonShubham)}</strong></div>` : ''}
      </div>
      <div class="kv-item">
        <span class="kv-label">Google Maps Rating &amp; Volume</span>
        <strong class="mono ${ratingColorClass(b.rating)}">${starsStr(b.rating)}</strong> (${b.userRatingCount} reviews)
      </div>
      <div class="kv-item">
        <span class="kv-label">Phone on Google Maps</span>
        ${b.phone ? `<span class="mono">${esc(b.phone)}</span> ` : ''}${b.phoneStatus ? PHONE_LABELS[b.phoneStatus] : '—'}
      </div>
      <div class="kv-item">
        <span class="kv-label">Matched Listing Name</span>
        ${b.mapsName ? esc(b.mapsName) : 'No verified local listing'}
        ${b.mapsUri ? `<div><a href="${esc(b.mapsUri)}" target="_blank" rel="noopener noreferrer">Open on Google Maps ↗</a></div>` : ''}
      </div>
    </div>
    <h4 style="margin:0 0 8px;font-size:14px;color:#0f2b46;">Sampled Anonymized Google Maps Reviews (${b.sampledReviews.length})</h4>
    ${reviewsHtml}
  `;
  document.getElementById('branch-modal').classList.remove('hidden');
}
window.__openBranchModal = openBranchModal;

function exportCsv() {
  const headers = ['Branch', 'State', 'Pincode', 'Maps Status', 'Rating', 'Reviews', 'Phone Status', 'Phone', 'Returned Instead', 'Official Address'];
  const rows = filteredBranches.map(b => [
    b.branchName,
    b.state,
    b.pincode || '',
    b.hygieneStatus,
    b.rating ?? '',
    b.userRatingCount,
    b.phoneStatus || '',
    b.phone || '',
    b.topReturnedNonShubham || '',
    b.officialAddress || '',
  ]);
  const csv = [headers, ...rows]
    .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `shubham-branch-trust-audit-${DATA.meta.pullDate}.csv`;
  a.click();
}

function bindEvents() {
  // Tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      document.querySelectorAll('.tab-panel').forEach(p => {
        p.classList.toggle('active', p.id === `tab-${target}`);
      });
      if (target === 'branches') {
        setTimeout(() => {
          initMapIfNeeded();
          if (leafletMap) leafletMap.invalidateSize();
        }, 60);
      }
    });
  });

  // Branch filters
  ['filter-search', 'filter-state', 'filter-hygiene', 'filter-phone', 'filter-sort'].forEach(id => {
    document.getElementById(id).addEventListener('input', applyBranchFilters);
    document.getElementById(id).addEventListener('change', applyBranchFilters);
  });

  // Play Store filters
  ['play-search', 'play-star-filter'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderPlayReviews);
    document.getElementById(id).addEventListener('change', renderPlayReviews);
  });

  // Row clicks (delegated)
  document.addEventListener('click', e => {
    const tr = e.target.closest('tr[data-branch-slug]');
    if (tr) openBranchModal(tr.dataset.branchSlug);
  });

  // Modal close
  document.getElementById('modal-close').addEventListener('click', () => {
    document.getElementById('branch-modal').classList.add('hidden');
  });
  document.getElementById('branch-modal').addEventListener('click', e => {
    if (e.target.id === 'branch-modal') document.getElementById('branch-modal').classList.add('hidden');
  });

  // Export CSV & PDF
  document.getElementById('btn-export-csv').addEventListener('click', exportCsv);
  document.getElementById('btn-download-pdf').addEventListener('click', () => window.print());
}

document.addEventListener('DOMContentLoaded', init);

import './styles.css';
import {
  TEMPLATES,
  splitEqual,
  formatMoney,
  parseMoneyToCents,
  netDebts,
  debtsFromEvents,
  rotationSchedule,
  aggregateProgress,
} from './lib/logic.js';
import { makeCommitment, verifyCommitment, generateCircleKey, encryptJson, decryptJson, sha256Hex, randomId, base64UrlEncode, base64UrlDecode } from './lib/crypto.js';
import { createIdentity, createPasskeyIdentity, validatePayAddress } from './lib/anoma.js';
import { syncCircleCloudflare, createCloudflareInvite } from './lib/cloudflareSync.js';

// Professional stroke icons (Lucide-style), no emoji in UI chrome
const ICON_PATHS = {
  home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22v-8h6v8"/>',
  split: '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  gift: '<rect x="3" y="8" width="18" height="4"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  list: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  payout: '<circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M8 7h8M8 11h8M8 15h5"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  sparkles: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
};
const icon = (name, size = 20) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;
const KIND_ICON = { split: 'scissors', gift: 'gift', recurring: 'list', payout: 'payout', surprise: 'sparkles', rotation: 'refresh' };


// Peek Crew mascot, exactly as the mock: dome body, closed happy eyes, gripping hand, burst marks
const MASCOT_FILL = { orange: '#ff7e01', white: '#ffffff', green: '#03c763', purple: '#8b3dff' };
function mascot(color = 'orange', cls = '') {
  const fill = MASCOT_FILL[color] || MASCOT_FILL.orange;
  return `<svg class="mascot ${cls}" viewBox="0 0 180 130" aria-hidden="true">
    <g class="burst" stroke="${fill === '#ffffff' ? '#ff7e01' : fill}" stroke-width="7" stroke-linecap="round">
      <path d="M14 62 L30 52"/><path d="M18 84 L34 80"/><path d="M26 40 L38 34"/>
      <path d="M166 62 L150 52"/><path d="M162 84 L146 80"/><path d="M154 40 L142 34"/>
    </g>
    <path d="M38 118 C38 58 58 22 90 22 C122 22 142 58 142 118 Z" fill="${fill}" stroke="#5101ab" stroke-width="4" stroke-linejoin="round"/>
    <path class="eye" d="M62 72 q8 -9 16 0" fill="none" stroke="#5101ab" stroke-width="5" stroke-linecap="round"/>
    <path class="eye" d="M102 72 q8 -9 16 0" fill="none" stroke="#5101ab" stroke-width="5" stroke-linecap="round"/>
    <path d="M80 88 q10 9 20 0" fill="none" stroke="#5101ab" stroke-width="5" stroke-linecap="round"/>
    <g class="hand">
      <ellipse cx="58" cy="116" rx="20" ry="13" fill="${fill}" stroke="#5101ab" stroke-width="4"/>
      <path d="M48 108 v10 M58 106 v12 M68 108 v10" stroke="#5101ab" stroke-width="3.5" stroke-linecap="round"/>
    </g>
  </svg>`;
}

const themeToggle = (cls = '') => `<button class="theme-btn ${cls}" data-action="toggle-theme" aria-label="Toggle dark mode" title="Dark mode">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 21)}</button>`;
const pageTop = () => `<div class="page-top"><span class="composer-brand">Y<b>O</b>URCIRCLE</span>${themeToggle()}</div>`;
const peekCrew = (cls='') => `<div class="peek-crew ${cls}" aria-hidden="true">${mascot('orange','m1')}${mascot('white','m2')}${mascot('green','m3')}</div>`;

const DEFAULT_SYNC_BASE = 'https://yourcircle.yourcirclefun.workers.dev';

const STORE_KEY = 'your-circle-v1';
const app = document.querySelector('#app');

const ACTION_META = {
  split: { label: 'Split a bill', emoji: '🧾', blurb: 'One expense, fair shares, private requests.' },
  gift: { label: 'Send a gift', emoji: '🎁', blurb: 'A private gift with a short message.' },
  recurring: { label: 'Recurring dues', emoji: '🔁', blurb: 'Repeating contributions, gentle aggregate nudges.' },
  payout: { label: 'Group payout', emoji: '🌍', blurb: 'Pay several members privately in one confirm.' },
  surprise: { label: 'Surprise pot', emoji: '🤫', blurb: 'Collect together. They see nothing until reveal.' },
  rotation: { label: 'Savings rotation', emoji: '🔄', blurb: 'Everyone contributes, one person takes the pot in turn.' },
};

function seedState() {
  const you = { id: 'you', name: 'You', isYou: true };
  const ada = { id: 'ada', name: 'Ada' };
  const tunde = { id: 'tunde', name: 'Tunde' };
  const zara = { id: 'zara', name: 'Zara' };
  const members = [you, ada, tunde, zara];
  const dinnerShares = splitEqual(24000, 4).map((cents, i) => ({
    memberId: members[i].id,
    cents,
    paid: i < 2,
  }));
  return {
    identity: { name: '', payAddress: '', method: '' },
    circles: [
      {
        id: 'demo-sunday-table',
        name: 'Sunday Table',
        emoji: '🍽️',
        template: 'dinner',
        demo: true,
        members,
        events: [
          {
            id: 'demo-dinner',
            kind: 'split',
            title: 'Dinner split',
            amountCents: 24000,
            payerId: 'ada',
            shares: dinnerShares,
            status: 'open',
            createdAt: new Date(Date.now() - 86400000).toISOString(),
          },
          {
            id: 'demo-rotation',
            kind: 'rotation',
            title: 'Monthly savings rotation',
            amountCents: 5000,
            schedule: rotationSchedule(members.map((m) => m.id), 5000),
            currentRound: 1,
            status: 'active',
            createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
          },
          {
            id: 'demo-surprise',
            kind: 'surprise',
            title: 'Zara birthday surprise',
            amountCents: 9000,
            recipientId: 'zara',
            contributions: [
              { memberId: 'you', cents: 3000 },
              { memberId: 'ada', cents: 3000 },
            ],
            revealAt: new Date(Date.now() + 3 * 86400000).toISOString(),
            status: 'collecting',
            createdAt: new Date(Date.now() - 3600000).toISOString(),
          },
        ],
        createdAt: new Date().toISOString(),
      },
    ],
    activeCircleId: 'demo-sunday-table',
    circleKeys: {},
    payments: [],
    syncBase: DEFAULT_SYNC_BASE,
  };
}

let state = loadState();
let view = new URLSearchParams(location.search).get('view') || 'home';
let composer = new URLSearchParams(location.search).get('composer') ? { kind: new URLSearchParams(location.search).get('composer'), audience: 'stranger', title: 'Dinner split', amount: '240' } : null;
let createDraft = null; // { template }
let tourStep = -1;
let toast = '';
let busy = '';
let receiptChecks = {};
let joinPayload = readJoinPayload();
let payDraft = null; // create-payment sheet
let payPage = null; // { id, key, title, targetCents, creator, totalCents, count, loaded }
let payCreated = null; // { link, title }

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) { const parsed = JSON.parse(raw); return { ...seedState(), ...parsed, syncBase: parsed.syncBase || DEFAULT_SYNC_BASE }; }
  } catch { /* fall through to seed */ }
  return seedState();
}

function saveState() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function esc(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function activeCircle() {
  return state.circles.find((c) => c.id === state.activeCircleId) || state.circles[0];
}

function memberName(circle, id) {
  return circle.members.find((m) => m.id === id)?.name || 'Member';
}

function showToast(message) {
  toast = message;
  render();
  setTimeout(() => { toast = ''; render(); }, 4200);
}

function readJoinPayload() {
  const match = location.hash.match(/#join=([A-Za-z0-9_-]+)/);
  if (!match) return null;
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(match[1])));
  } catch {
    return null;
  }
}

function inviteLinkFor(circle, extra = {}) {
  const payload = {
    v: 1,
    circleName: circle.name,
    emoji: circle.emoji,
    template: circle.template,
    inviter: state.identity.name || 'A friend',
    memberNames: circle.members.map((m) => m.name),
    remoteId: circle.remoteId || null,
    circleKey: state.circleKeys[circle.id] || null,
    ...extra,
  };
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  return `${location.origin}${location.pathname}#join=${encoded}`;
}

// ---------- Audience Mirror ----------
function mirrorRows(kind, draft, circle) {
  const amount = draft.amountCents ? formatMoney(draft.amountCents) : 'the amount';
  const title = draft.title || ACTION_META[kind].label;
  const recipient = draft.recipientId ? memberName(circle, draft.recipientId) : 'the recipient';
  const views = {
    stranger: {
      label: 'Stranger',
      icon: 'eye',
      headline: 'What the public chain would reveal',
      rows: [
        ['Deposit into shielded pool', 'Public: wallet, amount, time'],
        ['Withdrawal from pool', 'Public: wallet, amount, time'],
        [`"${title}"`, 'Hidden inside the shielded transfer'],
        ['Who paid whom', 'Hidden'],
        [amount, 'Hidden inside the pool'],
      ],
      note: 'Edges are public, the payment inside is private. We show both, honestly.',
    },
    circle: {
      label: 'Circle',
      icon: 'users',
      headline: 'What your circle sees',
      rows: [
        [`"${title}"`, kind === 'surprise' ? 'Hidden from the recipient until reveal' : 'Visible to members'],
        ['Progress', 'Aggregate only, e.g. "2 of 4 in"'],
        ['Individual shares', 'Only your own share is shown to you'],
        ['Gift messages', 'Recipient only'],
      ],
      note: 'No public chasing, no naming who has not paid.',
    },
    recipient: {
      label: 'Recipient',
      icon: 'gift',
      headline: `What ${recipient} sees`,
      rows: [
        ['Amount received', kind === 'surprise' ? 'Nothing until reveal day' : 'Visible to them'],
        ['Who sent it', kind === 'gift' || kind === 'surprise' ? 'Your name, if you sign it' : 'The circle, not a wallet history'],
        ['Your other payments', 'Hidden'],
        ['Your balance and history', 'Hidden'],
      ],
      note: 'They see the gift, not your financial life.',
    },
    backend: {
      label: 'Our backend',
      icon: 'lock',
      headline: 'What our backend can read',
      rows: [
        ['Names, amounts, messages', 'Encrypted on your device. Unreadable.'],
        ['Circle membership', 'Anonymous account IDs only'],
        ['Activity timing', 'Timestamps and row counts'],
        ['Your Anoma private keys', 'Never leave your device'],
      ],
      note: 'Sync without surveillance: ciphertext in, ciphertext out.',
    },
  };
  return views;
}

function mirrorHtml(kind, draft, circle, audience) {
  const views = mirrorRows(kind, draft, circle);
  const current = views[audience] || views.stranger;
  return `
    <section class="mirror" aria-label="Audience Mirror">
      <div class="mirror-head">
        <div>
          <p class="eyebrow mirror-eyebrow">${icon('eye',20)} Privacy Mirror</p>
          <h3>${esc(current.headline)}</h3>
        </div>
        <span class="private-pill">${icon('lock',14)} Private</span>
      </div>
      <div class="segmented" role="tablist" aria-label="Choose audience">
        ${Object.entries(views).map(([key, v]) => `
          <button type="button" role="tab" aria-selected="${key === audience}"
            class="segment ${key === audience ? 'active' : ''}"
            data-action="mirror-audience" data-audience="${key}">${icon(v.icon,15)} ${v.label}</button>`).join('')}
      </div>
      <dl class="mirror-rows">
        ${current.rows.map(([k, v], i) => `<div class="mirror-row"><span class="row-disc ${i % 2 ? 'green' : 'orange'}">${icon(i % 2 ? 'shield' : 'eye', 19)}</span><span class="row-text"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></span><span class="row-end ${i % 2 ? 'green' : 'orange'}">${icon(i % 2 ? 'lock' : 'check', 16)}</span></div>`).join('')}
      </dl>
      <p class="mirror-note">${esc(current.note)}</p>
    </section>`;
}

// ---------- Views ----------
function headerHtml() {
  const item = (key, icon, label, action, extra='') => `<button class="${view === key && !composer ? 'active' : ''}" data-action="${action}" ${extra}><span class="nav-icon" aria-hidden="true">${icon}</span>${label}</button>`;
  return `
    <header class="topbar">
      <button class="brand" data-action="nav" data-view="home" aria-label="Your Circle home">
        <span class="brand-friends" aria-hidden="true"><i class="bf o"></i><i class="bf w"></i><i class="bf g"></i></span>
        <span class="brand-word">Y<b>O</b>URCIRCLE</span>
      </button>
      <button class="theme-toggle" data-action="toggle-theme" aria-label="Toggle dark mode">${document.documentElement.dataset.theme === 'dark' ? icon('sun',20) : icon('moon',20)}</button>
      <span class="demo-badge" title="Shielded settlement is simulated in this hackathon build">Demo</span>
    </header>
    <nav class="bottomnav" aria-label="Primary">
      ${item('home',icon('home',22),'Home','nav','data-view="home"')}
      <button class="${composer ? 'active' : ''}" data-action="open-composer" data-kind="split"><span class="nav-icon" aria-hidden="true">${icon('split',22)}</span>Split</button>
      ${item('circle',icon('users',22),'Circle','nav','data-view="circle"')}
      ${item('identity',icon('user',22),'You','nav','data-view="identity"')}
    </nav>`;
}

function homeHtml() {
  const circle = activeCircle();
  return `
    <main class="page">
      <section class="mock-hero">
        <div class="mock-hero-top"><p class="mock-hero-brand">Y<b>O</b>URCIRCLE</p><span class="hero-top-actions">${themeToggle('on-purple')}<span class="bell-btn" aria-hidden="true">${icon('bell',21)}<i></i></span></span></div>
        <h1>YOUR PEOPLE.<br />YOUR MONEY.</h1>
        ${peekCrew()}
      </section>
      <section class="mock-sheet">
        <button class="sheet-circle" data-action="nav" data-view="circle">
          <span class="avatars" aria-hidden="true">${circle.members.slice(0,4).map((m,i)=>`<i class="av c${i}">${esc(m.name.slice(0,1))}</i>`).join('')}</span>
          <span class="sheet-circle-main"><strong>${esc(circle.name)}</strong><small>${icon('lock',13)} ${circle.members.length} people · private</small></span>
          <span class="chev" aria-hidden="true">${icon('chevron',26)}</span>
        </button>
        <div class="action-pills">
          <button class="pill-btn orange" data-action="open-composer" data-kind="split">${icon('scissors',21)} Split</button>
          <button class="pill-btn green" data-action="open-composer" data-kind="gift">${icon('gift',21)} Gift</button>
          <button class="pill-btn lavender" data-action="open-composer" data-kind="recurring">${icon('list',21)} Dues</button>
          <button class="pill-btn outline" data-action="open-composer" data-kind="payout">${icon('payout',21)} Payout</button>
        </div>
        <div class="sheet-progress">
          <span class="avatars small" aria-hidden="true">${circle.members.slice(0,3).map((m,i)=>`<i class="av c${i}">${esc(m.name.slice(0,1))}</i>`).join('')}</span>
          <strong>2 of ${circle.members.length} in</strong>
          <span class="dots" aria-hidden="true"><i class="on"></i><i class="on"></i><i class="check">${icon('check',11)}</i><i></i><i></i></span>
        </div>
        <div class="progress"><span style="width:50%"></span></div>
      </section>
      <section class="section pay-home">
        <div class="pay-card">
          ${mascot('orange','pay-mascot')}
          <div class="pay-card-main"><h2>Create a payment</h2><p>Send a link. They choose what to add.</p></div>
          <button class="btn confirm-btn pay-create-btn" data-action="open-pay-create">${icon('payout',19)} Create</button>
        </div>
        ${(state.payments || []).map((pay) => `
          <div class="pay-row">
            <span class="row-disc green">${icon('gift',19)}</span>
            <span class="row-text"><strong>${esc(pay.title)}</strong><small>${pay.closed ? 'Closed · ' : ''}${pay.count || 0} in · ${formatMoney(pay.totalCents || 0)}${pay.targetCents ? ' of ' + formatMoney(pay.targetCents) : ''}</small></span>
            <button class="btn tiny" data-action="copy-pay-link" data-id="${pay.id}">Copy link</button>
            <button class="btn tiny ghost" data-action="refresh-pay" data-id="${pay.id}">Refresh</button>
          </div>`).join('')}
      </section>
      <section class="section tour-row">
        <button class="btn primary" data-action="start-tour">${icon('play',18)} 60-second judge tour</button>
        <button class="btn secondary" data-action="nav" data-view="receipts">${icon('receipt',18)} Receipts</button>
        <p class="honest-line">Demo: settlement is simulated. No funds move.</p>
      </section>
      <section class="section">
        <div class="section-head">
          <h2>Start a circle</h2>
          
        </div>
        <div class="template-grid">
          ${TEMPLATES.map((t) => `
            <button class="template-card" data-action="create-template" data-template="${t.id}">
              <span class="template-emoji" aria-hidden="true">${icon('users',26)}</span>
              <strong>${esc(t.name)}</strong>
              <span>${esc(t.blurb)}</span>
            </button>`).join('')}
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>Your circles</h2>
          
        </div>
        <div class="circle-list">
          ${state.circles.map((c) => `
            <button class="circle-row ${c.id === state.activeCircleId ? 'active' : ''}" data-action="open-circle" data-id="${c.id}">
              <span class="circle-emoji" aria-hidden="true">${icon('users',24)}</span>
              <span class="circle-row-main"><strong>${esc(c.name)}</strong><small>${c.members.length} members · ${c.events.length} actions${c.demo ? ' · demo' : ''}${c.remoteId ? ' · synced' : ''}</small></span>
              <span aria-hidden="true">${icon('chevron',22)}</span>
            </button>`).join('')}
        </div>
      </section>

    </main>`;
}

function eventHtml(circle, event) {
  const meta = ACTION_META[event.kind] || ACTION_META.split;
  let detail = '';
  if (event.kind === 'split' && event.shares) {
    const paid = event.shares.filter((s) => s.paid).length;
    const progress = aggregateProgress(paid, event.shares.length);
    detail = `
      <p class="event-sub">${esc(memberName(circle, event.payerId))} fronted ${formatMoney(event.amountCents)} · ${progress.label}</p>
      <div class="progress"><span style="width:${progress.percent}%"></span></div>
      <ul class="share-list">
        ${event.shares.map((share) => `
          <li>
            <span>${esc(memberName(circle, share.memberId))} · ${formatMoney(share.cents)}</span>
            ${share.paid
              ? '<span class="pill ok">Paid</span>'
              : `<button class="btn tiny" data-action="mark-share-paid" data-event="${event.id}" data-member="${share.memberId}">Mark paid</button>`}
          </li>`).join('')}
      </ul>`;
  } else if (event.kind === 'surprise') {
    const contributed = (event.contributions || []).reduce((a, c) => a + c.cents, 0);
    const percent = Math.min(100, Math.round((contributed / event.amountCents) * 100));
    const revealed = event.status === 'revealed';
    detail = `
      <p class="event-sub">${revealed
        ? `Revealed to ${esc(memberName(circle, event.recipientId))} 🎉`
        : `${esc(memberName(circle, event.recipientId))} sees nothing until ${new Date(event.revealAt).toLocaleDateString()}`}</p>
      <div class="progress"><span style="width:${percent}%"></span></div>
      <p class="event-sub">${formatMoney(contributed)} of ${formatMoney(event.amountCents)} collected · ${percent}%</p>
      ${revealed ? '' : `
        <div class="row-actions">
          <button class="btn tiny" data-action="contribute-surprise" data-event="${event.id}">Add my share</button>
          <button class="btn tiny ghost" data-action="reveal-surprise" data-event="${event.id}">Reveal now (demo)</button>
        </div>`}`;
  } else if (event.kind === 'rotation' && event.schedule) {
    detail = `
      <p class="event-sub">Each pays ${formatMoney(event.amountCents)} · pot ${formatMoney(event.amountCents * circle.members.length)} per round</p>
      <ul class="share-list">
        ${event.schedule.map((round) => `
          <li><span>Round ${round.round} · ${esc(memberName(circle, round.recipientId))} takes ${formatMoney(round.potCents)}</span>
          <span class="pill ${round.round === event.currentRound ? 'warn' : ''}">${round.round === event.currentRound ? 'Current' : round.round < event.currentRound ? 'Done' : 'Upcoming'}</span></li>`).join('')}
      </ul>`;
  } else if (event.kind === 'gift') {
    detail = `<p class="event-sub">To ${esc(memberName(circle, event.recipientId))}${event.message ? ` · “${esc(event.message)}”` : ''} · simulated shielded transfer</p>`;
  } else if (event.kind === 'recurring') {
    detail = `<p class="event-sub">${formatMoney(event.amountCents)} ${esc(event.frequency || 'monthly')} · schedule and reminder, no automatic debit</p>`;
  } else if (event.kind === 'payout') {
    detail = `<p class="event-sub">${(event.shares || []).length} members paid privately in one confirm · simulated settlement</p>`;
  }
  return `
    <article class="event-card">
      <div class="event-head">
        <span class="event-emoji" aria-hidden="true">${icon(KIND_ICON[event.kind] || 'receipt',24)}</span>
        <div><h3>${esc(event.title)}</h3><p>${meta.label} · ${new Date(event.createdAt).toLocaleDateString()}</p></div>
        <strong>${formatMoney(event.amountCents)}</strong>
      </div>
      ${detail}
    </article>`;
}


const MASCOT_COLORS = ['orange','white','green','purple'];
function mascotPeople(count, total = 0) {
  const slots = Math.max(count, 0);
  if (!slots) return `<div class="mascot-people empty-people">${mascot('white','person-mascot waiting')}<p>Your people will appear here as mascots. No names.</p></div>`;
  return `<div class="mascot-people" aria-label="${count} people in, shown as mascots with no names">
    ${Array.from({length: slots}, (_, i) => `<span class="person-slot" style="--i:${i}">${mascot(MASCOT_COLORS[i % 4],'person-mascot')}<span class="person-check">${icon('check',13)}</span></span>`).join('')}
  </div>`;
}
function paymentCircleHtml() {
  const pays = state.payments || [];
  const pay = pays.find((x) => x.id === state.activePaymentId) || pays[0];
  if (!pay) return `<section class="section payment-circle">
    <div class="section-head"><h2>Your payment circle</h2></div>
    ${mascotPeople(0)}
    <p class="hint center">Create a payment, send one shared link to your people, and each person who adds appears here as a mascot. No names, no amounts per person.</p>
    <button class="btn confirm-btn" data-action="open-pay-create">${icon('payout',19)} Create a payment</button>
  </section>`;
  const pct = pay.targetCents ? Math.min(100, Math.round(((pay.totalCents||0)/pay.targetCents)*100)) : 0;
  return `<section class="section payment-circle">
    <div class="section-head"><h2>${esc(pay.title)}</h2><button class="btn tiny ghost" data-action="refresh-pay" data-id="${pay.id}">Refresh</button></div>
    ${pays.length > 1 ? `<div class="pay-switcher" role="tablist" aria-label="Your circle payments">${pays.map((x,i) => `<button class="pay-chip ${x.id===pay.id?'active':''}" data-action="select-pay" data-id="${x.id}">${mascot(MASCOT_COLORS[i%4],'chip-mascot')}<span>${esc(x.title)}</span>${x.closed?'<small>Closed</small>':`<small>${x.count||0} in</small>`}</button>`).join('')}</div>` : ''}
    <button class="btn secondary new-pay-btn" data-action="open-pay-create">${icon('payout',19)} New circle payment</button>
    ${mascotPeople(pay.count || 0)}
    <p class="people-pill center-pill">${icon('users',16)} ${pay.count || 0} in · ${formatMoney(pay.totalCents || 0)}${pay.targetCents ? ' of ' + formatMoney(pay.targetCents) : ''}</p>
    ${pay.targetCents ? `<div class="progress pay-progress"><span style="width:${pct}%"></span></div>` : ''}
    ${pay.closed ? '<p class="people-pill center-pill">Closed · no new payments</p>' : ''}
    <div class="hero-actions">
      ${pay.closed ? '' : `<button class="btn confirm-btn" data-action="share-pay-created" data-id="${pay.id}">${icon('gift',19)} Send shared link</button>
      <button class="btn secondary" data-action="copy-pay-link" data-id="${pay.id}">Copy link</button>`}
      <button class="btn ${pay.closed ? 'confirm-btn' : 'danger'}" data-action="${pay.closed ? 'reopen-pay' : 'close-pay'}" data-id="${pay.id}">${pay.closed ? 'Reopen payment' : 'Close payment'}</button>
    </div>
    <p class="hint center">One shared link for everyone. Each person chooses what to add.</p>
  </section>`;
}

function circleHtml() {
  const circle = activeCircle();
  const debts = debtsFromEvents(circle.events);
  const netted = netDebts(debts);
  return `
    <main class="page">${pageTop()}
      <section class="circle-hero mock-circle-hero">${mascot('green','hero-mascot')}
        <div>
          
          <h1>Circle</h1>
          <p class="people-pill">${icon('users',16)} ${circle.members.length} people · private</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary" data-action="copy-invite">Copy invite link</button>
          <button class="btn secondary" data-action="share-invite">Share invite card</button>
        </div>
      </section>

      
      ${paymentCircleHtml()}
<section class="section">
        <div class="section-head"><h2>Do something together</h2></div>
        <div class="action-grid">
          ${Object.entries(ACTION_META).map(([kind, meta]) => `
            <button class="action-card kind-${kind}" data-action="open-composer" data-kind="${kind}">
              <span class="action-ic" aria-hidden="true">${icon(KIND_ICON[kind],24)}</span><strong>${meta.label}</strong>
            </button>`).join('')}
        </div>
      </section>

      <section class="section two-col">
        <div>
          <div class="section-head"><h2>Activity</h2></div>
          <div class="event-list">
            ${circle.events.length ? [...circle.events].reverse().map((e) => eventHtml(circle, e)).join('') : '<p class="empty">No actions yet. Split your first bill above.</p>'}
          </div>
        </div>
        <aside class="side-stack">
          <section class="panel">
            <h2>Settle up, privately</h2>
            ${debts.length ? `
              <p>${debts.length} open ${debts.length === 1 ? 'debt' : 'debts'} become <strong>${netted.length} private ${netted.length === 1 ? 'payment' : 'payments'}</strong>.</p>
              <ul class="share-list">
                ${netted.map((p) => `<li><span>${esc(memberName(circle, p.from))} → ${esc(memberName(circle, p.to))}</span><strong>${formatMoney(p.cents)}</strong></li>`).join('')}
              </ul>`
            : '<p>All settled. Nothing owed inside this circle. 🎉</p>'}
          </section>
          <section class="panel">
            <h2>Members</h2>
            <ul class="share-list">
              ${circle.members.map((m) => `<li><span>${esc(m.name)}${m.isYou ? ' (you)' : ''}</span><span class="pill">${m.payAddress ? 'Pay Address ✓' : 'Invite pending'}</span></li>`).join('')}
            </ul>
            <form data-form="add-member" class="inline-form">
              <label class="sr-only" for="member-name">Member name</label>
              <input id="member-name" name="name" placeholder="Add a member by name" autocomplete="off" />
              <button class="btn secondary" type="submit">Add</button>
            </form>
          </section>
        </aside>
      </section>
    </main>`;
}

function identityHtml() {
  const identity = state.identity;
  return `
    <main class="page narrow">${pageTop()}
      ${mascot('white','page-mascot')}<h1 class="page-title">Your Pay Address</h1>
      <p class="lede small">Made on your phone. Your keys never leave it.</p>
      <section class="panel">
        <label for="identity-name">Display name inside your circles</label>
        <input id="identity-name" value="${esc(identity.name)}" placeholder="e.g. Lightyagah" autocomplete="name" />
        ${identity.payAddress ? `
          <div class="pay-address">
            <span>Pay Address · ${esc(identity.method || 'device keyring')} · ${identity.payAddress.length} characters</span>
            <code>${esc(identity.payAddress)}</code>
            <button class="btn secondary" data-action="copy-pay-address">Copy Pay Address</button>
          </div>`
        : '<p class="empty">No Pay Address yet. Create one in a tap, no seed phrase shown, no wallet required.</p>'}
        <div class="row-actions">
          <button class="btn primary" data-action="create-identity" ${busy ? 'disabled' : ''}>${busy === 'identity' ? 'Creating…' : identity.payAddress ? 'Create a fresh Pay Address' : 'Create my Pay Address'}</button>
          <button class="btn secondary" data-action="create-passkey" ${busy ? 'disabled' : ''}>Use a passkey</button>
        </div>
        <p class="hint">Passkey uses WebAuthn PRF where supported. If your browser cannot, we fall back to a device keyring and tell you plainly.</p>
      </section>
      <section class="panel">
        <h2>Check a Pay Address</h2>
        <p>Real SDK validation, including the checksum. Break one character and payment is blocked.</p>
        <form data-form="validate-address" class="stack-form">
          <label for="validate-input">Pay Address</label>
          <textarea id="validate-input" name="address" rows="3" placeholder="Paste a Pay Address">${esc(identity.payAddress)}</textarea>
          <button class="btn secondary" type="submit">Validate with SDK</button>
          <p id="validate-result" class="hint" role="status"></p>
        </form>
      </section>
    </main>`;
}

function receiptsHtml() {
  const circle = activeCircle();
  const receipts = circle.events.filter((e) => e.commitment);
  return `
    <main class="page narrow">${pageTop()}
      ${peekCrew('small-crew')}<h1 class="page-title">Receipts</h1>
      <p class="lede small">Proof of what you choose to show. Nothing more.</p>
      ${receipts.length ? receipts.map((event) => {
        const check = receiptChecks[event.id];
        return `
        <article class="panel">
          <h2>${esc(event.title)}</h2>
          <p>${ACTION_META[event.kind]?.label || event.kind} · ${formatMoney(event.amountCents)}</p>
          <p class="mono">Commitment ${esc(event.commitment.slice(0, 24))}…</p>
          <div class="row-actions">
            <button class="btn secondary" data-action="verify-receipt" data-event="${event.id}">Verify revealed fields</button>
            <button class="btn ghost" data-action="download-receipt" data-event="${event.id}">Download receipt JSON</button>
          </div>
          ${check ? `<p class="hint" role="status">${check ? '✅ Verified: revealed fields match the commitment. Hidden fields stay hidden.' : '❌ Verification failed: fields were changed.'}</p>` : ''}
        </article>`;
      }).join('') : '<section class="panel"><p class="empty">No receipts yet. Confirm any action in your circle and its commitment receipt appears here.</p></section>'}
    </main>`;
}

function settingsHtml() {
  const circle = activeCircle();
  return `
    <main class="page narrow">
      <p class="eyebrow">Encrypted sync</p>
      <h1>Sync across phones</h1>
      <p class="lede small">Free Cloudflare backend. Circle content is encrypted on this device before upload; the server stores ciphertext plus anonymous membership and timing metadata.</p>
      <section class="panel">
        <form data-form="sync-settings" class="stack-form">
          <label for="sync-base">Sync server URL</label>
          <input id="sync-base" name="base" value="${esc(state.syncBase || '')}" placeholder="https://yourcircle.example.workers.dev" inputmode="url" />
          <p class="hint">Free Cloudflare Worker + D1 backend. It stores ciphertext only and cannot read names, amounts or messages.</p>
          <div class="row-actions">
            <button class="btn secondary" type="submit">Save sync server</button>
            <button class="btn primary" type="button" data-action="sync-now" ${busy ? 'disabled' : ''}>${busy === 'sync' ? 'Syncing…' : `Sync ${esc(circle.name)} now`}</button>
          </div>
          <p class="hint" role="status">${circle.remoteId ? `This circle is linked to encrypted sync (${esc(circle.remoteId.slice(0, 8))}…).` : 'This circle is local only until first sync.'}${circle.demo ? ' Demo circles stay local; create your own circle to sync it.' : ''}</p>
        </form>
      </section>
      <section class="panel">
        <h2>Your data</h2>
        <p>Export includes circle keys. Treat the file like a key: anyone holding it can read your circles.</p>
        <div class="row-actions">
          <button class="btn secondary" data-action="export-data">Export backup JSON</button>
          <button class="btn ghost" data-action="reset-demo">Reset demo data</button>
        </div>
      </section>
      <section class="panel">
        <h2>Real vs simulated</h2>
        <ul class="plain-list">
          <li>✅ Real: SDK keyring, Pay Address encode/validate/decode, split/netting/rotation math, AES-GCM circle encryption, commitment receipts.</li>
          <li>🧪 Simulated: shielded settlement and private balances, clearly labelled. No funds move, no fake hashes.</li>
          <li>🔐 Backend sees ciphertext, anonymous account IDs, membership and timestamps. Never names, amounts or messages.</li>
        </ul>
      </section>
    </main>`;
}

// ---------- Theme, loader, success ----------
let showLoader = !new URLSearchParams(location.search).has('noloader');
let successMessage = '';
let explorePopup = false;
function initTheme() {
  const saved = new URLSearchParams(location.search).get('theme') || localStorage.getItem('your-circle-theme');
  const theme = saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
}
initTheme();
setTimeout(() => { showLoader = false; render(); }, 1750);

function loaderHtml() {
  if (!showLoader) return '';
  return `<div class="loader" role="status" aria-label="Loading Your Circle">
    ${peekCrew('loader-crew')}
    <div class="loader-word">Y<b>O</b>URCIRCLE</div>
    <div class="loadbar"><span></span></div>
    <div style="font-weight:900">Gathering your people…</div>
  </div>`;
}
function successHtml() {
  if (explorePopup) return `<div class="modal-backdrop"><div class="modal explore-modal" role="dialog" aria-label="Explore YOURCIRCLE">
    ${peekCrew('small-crew')}
    <h2 class="page-title">${esc(successMessage || 'Added privately')}</h2>
    <p class="hint center">You are in the circle now, as a mascot with no name. Want to see what else YOURCIRCLE does? Split bills, gift together, save in turns, all private.</p>
    <button class="btn confirm-btn" data-action="explore-app">${icon('sparkles',19)} Explore YOURCIRCLE</button>
    <button class="btn secondary" data-action="explore-create">Create my own circle payment</button>
    <button class="btn ghost" data-action="explore-close">Maybe later</button>
  </div></div>`;
  if (!successMessage) return '';
  const colors = ['#ff7e01', '#03c763', '#ffffff', '#b388ff'];
  const confetti = Array.from({ length: 34 }, (_, i) =>
    `<span class="confetti" style="left:${(i * 29) % 100}%;background:${colors[i % 4]};animation-delay:${(i % 7) * 0.06}s"></span>`).join('');
  return `<div class="success" role="dialog" aria-label="Success">${confetti}
    <div class="check">✓</div>
    <h2 style="color:#fff">${esc(successMessage)}</h2>
    <p style="font-weight:800;opacity:.9">Simulated shielded settlement · commitment receipt saved</p>
    <button class="btn primary" data-action="close-success">Back to circle</button>
  </div>`;
}

// ---------- Composer ----------
function composerHtml() {
  if (!composer) return '';
  const circle = activeCircle();
  const meta = ACTION_META[composer.kind];
  const draft = { title: composer.title || meta.label, amountCents: parseMoneyToCents(composer.amount || '') || 0, recipientId: composer.recipientId };
  const needsRecipient = ['gift', 'surprise'].includes(composer.kind);
  const color = composer.kind === 'rotation' || composer.kind === 'gift' ? 'green' : composer.kind === 'surprise' ? 'white' : 'orange';
  const views = mirrorRows(composer.kind, draft, circle);
  const current = views[composer.audience] || views.stranger;
  return `<div class="modal-backdrop" data-action="close-composer-backdrop">
    <div class="modal composer-modal" role="dialog" aria-modal="true" aria-label="${esc(meta.label)}">
      <div class="composer-top"><span class="composer-brand">Y<b>O</b>URCIRCLE</span><span class="hero-top-actions">${themeToggle()}
      <button class="close-btn" data-action="close-composer" aria-label="Close">${icon('check',0) ? '' : ''}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button></span></div>
      <form data-form="composer" class="composer-form">
        ${mascot(color, 'composer-mascot')}
        <input class="composer-title-input" name="title" value="${esc(composer.title || '')}" placeholder="${esc(meta.label)}" aria-label="Title" required />
        <label class="composer-amount-wrap"><span>$</span><input class="composer-amount-input" name="amount" value="${esc(composer.amount || '')}" placeholder="240" inputmode="decimal" aria-label="Amount in dollars" required /></label>
        <p class="people-pill">${icon('users',16)} ${circle.members.length} people</p>
        ${needsRecipient ? `<label class="compact-label">For<select name="recipientId">${circle.members.filter((m) => !m.isYou).map((m) => `<option value="${m.id}" ${composer.recipientId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
        ${composer.kind === 'gift' ? `<input name="message" value="${esc(composer.message || '')}" placeholder="Message (only they see it)" aria-label="Message" />` : ''}
        ${composer.kind === 'recurring' ? `<label class="compact-label">How often<select name="frequency"><option ${composer.frequency === 'weekly' ? 'selected' : ''}>weekly</option><option ${composer.frequency !== 'weekly' ? 'selected' : ''}>monthly</option></select></label>` : ''}
        <section class="mirror simple-mirror" aria-label="Privacy Mirror">
          <div class="mirror-head"><p class="eyebrow mirror-eyebrow">${icon('eye',20)} Privacy Mirror</p><span class="private-pill">${icon('lock',14)} Private</span></div>
          <div class="segmented" role="tablist" aria-label="Choose audience">
            ${Object.entries(views).map(([key, v]) => `<button type="button" role="tab" aria-selected="${key === composer.audience}" class="segment ${key === composer.audience ? 'active' : ''}" data-action="mirror-audience" data-audience="${key}">${v.label}</button>`).join('')}
          </div>
          <dl class="mirror-rows">
            <div class="mirror-row"><span class="row-disc orange">${icon('eye',19)}</span><span class="row-text"><dt>What others see</dt><dd>${esc(current.rows[0][1])}</dd></span><span class="row-end orange">${icon('check',16)}</span></div>
            <div class="mirror-row"><span class="row-disc green">${icon('shield',19)}</span><span class="row-text"><dt>What stays private</dt><dd>${esc(current.rows[3] ? current.rows[3][0] + ' · ' + current.rows[3][1] : current.note)}</dd></span><span class="row-end green">${icon('lock',16)}</span></div>
          </dl>
        </section>
        <button class="btn confirm-btn" type="submit" ${busy ? 'disabled' : ''}>${busy === 'confirm' ? 'Confirming…' : icon('lock',19) + ' Confirm privately'}</button>
        <p class="hint center">Demo settlement. No funds move.</p>
      </form>
    </div></div>`;
}
function readComposerForm() {
  const form = document.querySelector('[data-form="composer"]');
  if (!form || !composer) return;
  const data = new FormData(form);
  composer.title = data.get('title') || '';
  composer.amount = data.get('amount') || '';
  composer.recipientId = data.get('recipientId') || composer.recipientId;
  composer.message = data.get('message') || '';
  composer.frequency = data.get('frequency') || composer.frequency;
}

// ---------- Create circle ----------
function createHtml() {
  if (!createDraft) return '';
  const template = TEMPLATES.find((t) => t.id === createDraft.template) || TEMPLATES[0];
  return `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Create circle">
    <div class="modal-head"><div><p class="eyebrow">${template.emoji} ${esc(template.name)}</p><h2>Start your circle</h2><p class="hint">${esc(template.blurb)}</p></div>
    <button class="close-btn" data-action="close-create" aria-label="Close">✕</button></div>
    <form data-form="create-circle" class="stack-form">
      <label>Circle name<input name="name" placeholder="Sunday Table" required /></label>
      <label>Your name<input name="yourName" value="${esc(state.identity.name)}" placeholder="Your name" /></label>
      <label>Members (comma separated)<input name="members" placeholder="Ada, Tunde, Zara" /></label>
      <button class="btn primary" type="submit">Create circle</button>
      <p class="hint">A circle encryption key is generated on this device. It travels only inside invite links you share.</p>
    </form></div></div>`;
}

// ---------- Judge tour ----------
const TOUR = [
  { view: 'home', text: 'Welcome to YOURCIRCLE. One private circle for splits, gifts, dues and payouts. The Audience Mirror below is the whole idea. Sync is encrypted on-device, quietly in the background.' },
  { view: 'circle', text: 'This is Sunday Table, a seeded demo circle. Activity is visible only inside the circle, progress is aggregate: 2 of 5 in, nobody named.' },
  { view: 'circle', composer: 'split', text: 'Every action opens the Audience Mirror before confirming. Tap Stranger, Circle, Recipient and Our backend to see exactly who sees what.' },
  { view: 'identity', text: 'Identity is real: create a Pay Address with the official Anoma SDK, locally. Private keys never leave the device.' },
  { view: 'receipts', text: 'Receipts are commitment receipts, labelled honestly. They prove revealed fields match, never claimed as zero-knowledge proofs.' },
];
function tourHtml() {
  if (tourStep < 0) return '';
  const step = TOUR[tourStep];
  return `<div class="tour-card" role="dialog" aria-label="Judge tour">
    <p class="eyebrow">Judge tour · ${tourStep + 1} of ${TOUR.length}</p>
    <p style="font-weight:800;line-height:1.55">${esc(step.text)}</p>
    <div class="row-actions">
      <button class="btn primary" data-action="tour-next">${tourStep === TOUR.length - 1 ? 'Finish tour' : 'Next →'}</button>
      <button class="btn ghost" data-action="tour-end">Exit</button>
    </div></div>`;
}
function applyTourStep() {
  const step = TOUR[tourStep];
  if (!step) return;
  view = step.view;
  composer = step.composer ? { kind: step.composer, audience: 'stranger', title: 'Dinner split', amount: '240' } : null;
  render();
}

// ---------- Join ----------
function joinHtml() {
  if (!joinPayload) return '';
  return `<div class="join-banner"><div>
    <span>${esc(joinPayload.emoji || '⭕')} ${esc(joinPayload.inviter || 'A friend')} invited you to join “${esc(joinPayload.circleName || 'a circle')}” — private payments for us.</span>
    <button class="btn primary" data-action="accept-join">Join circle</button>
    <button class="btn ghost" data-action="dismiss-join">Not now</button>
  </div></div>`;
}


// ---------- Payments: create, send, they choose the amount ----------
function payLinkFor(pay) {
  if (pay.code) return `${location.origin}/p/${pay.code}#k=${pay.key}`;
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ id: pay.id, key: pay.key })));
  return `${location.origin}${location.pathname}#pay=${encoded}`;
}
function shortCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return [...crypto.getRandomValues(new Uint8Array(7))].map((b) => alphabet[b % alphabet.length]).join('');
}
async function fetchPayment(id, key) {
  const res = await fetch(`${state.syncBase}/api/payments/${id}`);
  if (!res.ok) throw new Error('Payment not found.');
  const data = await res.json();
  const meta = await decryptJson(key, data.payment.ciphertext, data.payment.nonce);
  let totalCents = 0;
  for (const c of data.contributions) {
    try { const item = await decryptJson(key, c.ciphertext, c.nonce); totalCents += item.amountCents || 0; } catch { /* skip unreadable */ }
  }
  return { ...meta, totalCents, count: data.contributions.length, closed: Boolean(data.closed) };
}
async function loadPayPage() {
  const short = location.pathname.match(/^\/p\/([A-Za-z0-9]{6,10})$/);
  const keyMatch = location.hash.match(/#k=([A-Za-z0-9_-]+)/);
  if (short && keyMatch) {
    try {
      payPage = { loaded: false }; render();
      const res = await fetch(`${state.syncBase}/api/links/${short[1]}`);
      if (!res.ok) throw new Error('not found');
      const { id } = await res.json();
      const meta = await fetchPayment(id, keyMatch[1]);
      payPage = { id, key: keyMatch[1], ...meta, loaded: true };
    } catch { payPage = { error: 'This payment link could not be opened.' }; }
    render(); return;
  }
  const match = location.hash.match(/#pay=([A-Za-z0-9_-]+)/);
  if (!match) return;
  try {
    const { id, key } = JSON.parse(new TextDecoder().decode(base64UrlDecode(match[1])));
    payPage = { id, key, loaded: false };
    render();
    const meta = await fetchPayment(id, key);
    payPage = { id, key, ...meta, loaded: true };
  } catch { payPage = { error: 'This payment link could not be opened.' }; }
  render();
}
function payHtml() {
  if (payCreated) return `<div class="modal-backdrop"><div class="modal composer-modal" role="dialog" aria-label="Payment created">
    <div class="composer-form">${peekCrew('small-crew')}
      <h2 class="page-title">Payment ready</h2>
      <p class="hint center">Send this link to your people. Each person chooses what to add.</p>
      <input readonly value="${esc(payCreated.link)}" aria-label="Payment link" onclick="this.select()" />
      <button class="btn confirm-btn" data-action="share-pay-link">${icon('gift',19)} Send payment link</button>
      <button class="btn secondary" data-action="close-pay-created">Done</button>
    </div></div></div>`;
  if (payDraft) return `<div class="modal-backdrop" data-action="close-pay-backdrop"><div class="modal composer-modal" role="dialog" aria-label="Create a payment">
    <div class="composer-top"><span class="composer-brand">Y<b>O</b>URCIRCLE</span>
    <button class="close-btn" data-action="close-pay-create" aria-label="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
    <form data-form="create-payment" class="composer-form">
      ${mascot('orange','composer-mascot')}
      <input class="composer-title-input" name="title" placeholder="Birthday gift" aria-label="Payment title" required />
      <label class="composer-amount-wrap"><span>$</span><input class="composer-amount-input" name="target" placeholder="0" inputmode="decimal" aria-label="Target amount, optional" /></label>
      <p class="hint center">Target is optional. They choose what to add.</p>
      <button class="btn confirm-btn" type="submit" ${busy ? 'disabled' : ''}>${busy === 'pay' ? 'Creating…' : icon('payout',19) + ' Create payment link'}</button>
    </form></div></div>`;
  if (!payPage) return '';
  if (payPage.error) return `<div class="modal-backdrop"><div class="modal composer-modal"><div class="composer-form">${mascot('white','composer-mascot')}<h2 class="page-title">Hmm</h2><p class="hint center">${esc(payPage.error)}</p><button class="btn secondary" data-action="close-pay-page">Go home</button></div></div></div>`;
  const pct = payPage.targetCents ? Math.min(100, Math.round(((payPage.totalCents || 0) / payPage.targetCents) * 100)) : 0;
  return `<div class="modal-backdrop"><div class="modal composer-modal" role="dialog" aria-label="Add to payment">
    <div class="composer-top"><span class="composer-brand">Y<b>O</b>URCIRCLE</span>${themeToggle()}</div>
    <form data-form="add-to-payment" class="composer-form">
      ${mascot('green','composer-mascot')}
      <h2 class="composer-title">${esc((payPage.title || 'Payment').toUpperCase())}</h2>
      <p class="hint center">${payPage.creator ? esc(payPage.creator) + ' started this. ' : ''}Add whatever you like.</p>
      <div class="pay-explainer" aria-label="How this works">
        <p><strong>New here?</strong> This is a private circle payment.</p>
        <ol>
          <li>Choose any amount you like. There is no fixed price.</li>
          <li>Tap <strong>Add privately</strong>. You appear in the circle as a mascot, with no name.</li>
          <li>Nobody sees who added what. Only the total and how many people are in.</li>
        </ol>
      </div>
      ${payPage.loaded ? `<p class="people-pill">${icon('users',16)} ${payPage.count} in · ${formatMoney(payPage.totalCents || 0)}${payPage.targetCents ? ' of ' + formatMoney(payPage.targetCents) : ''}</p>
      ${payPage.targetCents ? `<div class="progress pay-progress"><span style="width:${pct}%"></span></div>` : ''}${mascotPeople(payPage.count || 0)}` : '<p class="hint center">Loading…</p>'}
      ${payPage.closed ? '<p class="people-pill center-pill">This payment is closed</p>' : `<label class="composer-amount-wrap"><span>$</span><input class="composer-amount-input" name="amount" placeholder="25" inputmode="decimal" aria-label="Your amount" required /></label>`}
      <section class="mirror simple-mirror" aria-label="Privacy Mirror">
        <div class="mirror-head"><p class="eyebrow mirror-eyebrow">${icon('eye',20)} Privacy Mirror</p><span class="private-pill">${icon('lock',14)} Private</span></div>
        <dl class="mirror-rows">
          <div class="mirror-row"><span class="row-disc orange">${icon('eye',19)}</span><span class="row-text"><dt>What others see</dt><dd>A private payment</dd></span><span class="row-end orange">${icon('check',16)}</span></div>
          <div class="mirror-row"><span class="row-disc green">${icon('shield',19)}</span><span class="row-text"><dt>What stays private</dt><dd>Who added what</dd></span><span class="row-end green">${icon('lock',16)}</span></div>
        </dl>
      </section>
      ${payPage.closed ? '' : `<button class="btn confirm-btn" type="submit" ${busy ? 'disabled' : ''}>${busy === 'pay' ? 'Adding…' : icon('lock',19) + ' Add privately'}</button>`}
      <button class="btn ghost" type="button" data-action="open-pay-create">Create your own payment</button>
      <p class="hint center">Demo settlement. No funds move.</p>
    </form></div></div>`;
}

// ---------- Render ----------
function render() {
  const pages = { home: homeHtml, circle: circleHtml, identity: identityHtml, receipts: receiptsHtml, settings: settingsHtml };
  app.innerHTML = `${loaderHtml()}${headerHtml()}${joinHtml()}${(pages[view] || homeHtml)()}${composerHtml()}${createHtml()}${payHtml()}${tourHtml()}${successHtml()}${toast ? `<div class="toast" role="status">${esc(toast)}</div>` : ''}`;
}

// ---------- Helpers ----------
async function copyText(text, message) {
  try { await navigator.clipboard.writeText(text); showToast(message); }
  catch { showToast(text); }
}
function downloadJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function confirmComposer() {
  readComposerForm();
  const circle = activeCircle();
  const amountCents = parseMoneyToCents(composer.amount);
  if (!amountCents) { showToast('Enter an amount above $0.'); return; }
  busy = 'confirm'; render();
  const kind = composer.kind;
  const event = {
    id: randomId(), kind,
    title: composer.title || ACTION_META[kind].label,
    amountCents, status: 'open', createdAt: new Date().toISOString(),
    settlement: 'simulated',
  };
  if (kind === 'split') {
    event.payerId = 'you';
    event.shares = splitEqual(amountCents, circle.members.length).map((cents, i) => ({ memberId: circle.members[i].id, cents, paid: circle.members[i].isYou }));
  } else if (kind === 'gift') {
    event.recipientId = composer.recipientId || circle.members.find((m) => !m.isYou)?.id;
    event.message = composer.message || '';
    event.status = 'sent';
  } else if (kind === 'surprise') {
    event.recipientId = composer.recipientId || circle.members.find((m) => !m.isYou)?.id;
    event.contributions = [{ memberId: 'you', cents: Math.min(amountCents, Math.ceil(amountCents / Math.max(1, circle.members.length - 1))) }];
    event.revealAt = new Date(Date.now() + 3 * 86400000).toISOString();
    event.status = 'collecting';
  } else if (kind === 'recurring') {
    event.frequency = composer.frequency || 'monthly';
    event.status = 'active';
  } else if (kind === 'payout') {
    event.shares = splitEqual(amountCents, circle.members.length).map((cents, i) => ({ memberId: circle.members[i].id, cents, paid: true }));
    event.status = 'paid';
  } else if (kind === 'rotation') {
    event.schedule = rotationSchedule(circle.members.map((m) => m.id), amountCents);
    event.currentRound = 1;
    event.status = 'active';
  }
  const fields = { circle: circle.name, kind, title: event.title, amountCents, createdAt: event.createdAt, settlement: 'simulated' };
  const { salt, commitment } = await makeCommitment(fields);
  event.commitment = commitment;
  event.commitmentSalt = salt;
  event.commitmentFields = fields;
  circle.events.push(event);
  saveState();
  busy = '';
  composer = null;
  successMessage = kind === 'split' ? 'Split sent, privately' : 'Settled, privately';
  render();
}

// ---------- Events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const circle = activeCircle();
  if (action === 'toggle-theme') {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('your-circle-theme', next);
    render();
  } else if (action === 'nav') { view = el.dataset.view; composer = null; render(); window.scrollTo({ top: 0 }); }
  else if (action === 'open-circle') { state.activeCircleId = el.dataset.id; saveState(); view = 'circle'; render(); }
  else if (action === 'create-template') { createDraft = { template: el.dataset.template }; render(); }
  else if (action === 'close-create') { createDraft = null; render(); }
  else if (action === 'open-composer') { composer = { kind: el.dataset.kind, audience: 'stranger', title: '', amount: '', recipientId: circle.members.find((m) => !m.isYou)?.id }; render(); }
  else if (action === 'close-composer') { composer = null; render(); }
  else if (action === 'close-composer-backdrop' && e.target === el) { composer = null; render(); }
  else if (action === 'mirror-audience') { readComposerForm(); if (composer) composer.audience = el.dataset.audience; render(); }
  else if (action === 'close-success') { successMessage = ''; view = 'circle'; render(); }
  else if (action === 'start-tour') { tourStep = 0; applyTourStep(); }
  else if (action === 'tour-next') { tourStep += 1; if (tourStep >= TOUR.length) { tourStep = -1; composer = null; view = 'home'; render(); } else applyTourStep(); }
  else if (action === 'tour-end') { tourStep = -1; composer = null; render(); }
  else if (action === 'dismiss-join') { joinPayload = null; history.replaceState(null, '', location.pathname); render(); }
  else if (action === 'accept-join') {
    const names = (joinPayload.memberNames || []).filter((n) => n !== 'You');
    const joined = {
      id: randomId(), name: joinPayload.circleName || 'Joined circle', emoji: joinPayload.emoji || '⭕',
      template: joinPayload.template || 'dinner', remoteId: joinPayload.remoteId || null,
      members: [{ id: 'you', name: state.identity.name || 'You', isYou: true }, ...names.map((name) => ({ id: randomId(), name }))],
      events: [], createdAt: new Date().toISOString(),
    };
    if (joinPayload.circleKey) state.circleKeys[joined.id] = joinPayload.circleKey;
    state.circles.push(joined);
    state.activeCircleId = joined.id;
    joinPayload = null;
    history.replaceState(null, '', location.pathname);
    saveState(); view = 'circle';
    showToast(`Welcome to ${joined.name} 🎉`);
  }
  else if (action === 'copy-invite' || action === 'share-invite') {
    let link = inviteLinkFor(circle);
    if (circle.remoteId && state.syncBase) {
      try {
        const invite = await createCloudflareInvite({ base: state.syncBase, remoteCircleId: circle.remoteId });
        link = inviteLinkFor(circle, { inviteToken: invite.token });
      } catch { /* local link still works for the demo */ }
    }
    if (action === 'share-invite' && navigator.share) {
      try { await navigator.share({ title: 'YOURCIRCLE', text: `Join my circle — private payments for us.`, url: link }); return; } catch { /* fall through to copy */ }
    }
    copyText(link, 'Invite link copied. It carries the circle key in the fragment, share it only with your people.');
  }
  else if (action === 'mark-share-paid') {
    const event = circle.events.find((ev) => ev.id === el.dataset.event);
    const share = event?.shares?.find((s) => s.memberId === el.dataset.member);
    if (share) { share.paid = true; saveState(); showToast('Marked paid. Aggregate progress updated, nobody chased publicly.'); }
  }
  else if (action === 'contribute-surprise') {
    const event = circle.events.find((ev) => ev.id === el.dataset.event);
    if (event) {
      const remaining = event.amountCents - event.contributions.reduce((a, c) => a + c.cents, 0);
      if (remaining > 0) event.contributions.push({ memberId: 'you', cents: Math.min(remaining, 3000) });
      saveState(); showToast('Added to the surprise pot 🤫');
    }
  }
  else if (action === 'reveal-surprise') {
    const event = circle.events.find((ev) => ev.id === el.dataset.event);
    if (event) { event.status = 'revealed'; saveState(); successMessage = 'Surprise revealed 🎉'; render(); }
  }
  else if (action === 'create-identity' || action === 'create-passkey') {
    const nameInput = document.querySelector('#identity-name');
    if (nameInput) state.identity.name = nameInput.value.trim();
    busy = 'identity'; render();
    try {
      const identity = action === 'create-passkey'
        ? await createPasskeyIdentity(state.identity.name)
        : await createIdentity();
      state.identity.payAddress = identity.payAddress;
      state.identity.method = identity.method;
      const you = circle.members.find((m) => m.isYou);
      if (you) { you.payAddress = identity.payAddress; if (state.identity.name) you.name = state.identity.name; }
      saveState();
      showToast('Real Pay Address created locally ✓');
    } catch (error) {
      showToast(error.message || 'Could not create identity in this browser.');
    } finally { busy = ''; render(); }
  }
  else if (action === 'copy-pay-address') copyText(state.identity.payAddress, 'Pay Address copied.');
  else if (action === 'verify-receipt') {
    const event = circle.events.find((ev) => ev.id === el.dataset.event);
    if (event) receiptChecks[event.id] = await verifyCommitment(event.commitmentFields, event.commitmentSalt, event.commitment);
    render();
  }
  else if (action === 'download-receipt') {
    const event = circle.events.find((ev) => ev.id === el.dataset.event);
    if (event) downloadJson(`yourcircle-receipt-${event.id}.json`, {
      type: 'commitment-receipt', note: 'Commitment only. Not a zero-knowledge proof; does not prove settlement.',
      fields: event.commitmentFields, salt: event.commitmentSalt, commitment: event.commitment,
    });
  }
  else if (action === 'open-pay-create') { payDraft = {}; payPage = null; history.replaceState(null, '', location.pathname); render(); }
  else if (action === 'close-pay-create' || (action === 'close-pay-backdrop' && e.target === el)) { payDraft = null; render(); }
  else if (action === 'close-pay-created') { payCreated = null; view = 'circle'; render(); }
  else if (action === 'close-pay-page') { payPage = null; history.replaceState(null, '', location.pathname); render(); }
  else if (action === 'share-pay-link') {
    if (navigator.share) { try { await navigator.share({ title: 'YOURCIRCLE', text: 'Add what you like, privately.', url: payCreated.link }); } catch { /* cancelled */ } }
    else copyText(payCreated.link, 'Payment link copied. Send it to your people.');
  }
  else if (action === 'share-pay-created') {
    const pay = (state.payments || []).find((x) => x.id === el.dataset.id);
    if (pay) { const link = payLinkFor(pay);
      if (navigator.share) { try { await navigator.share({ title: 'YOURCIRCLE', text: 'Add what you like, privately.', url: link }); } catch { /* cancelled */ } }
      else copyText(link, 'Shared link copied. Send it to your people.'); }
  }
  else if (action === 'copy-pay-link') {
    const pay = (state.payments || []).find((x) => x.id === el.dataset.id);
    if (pay) copyText(payLinkFor(pay), 'Payment link copied. Send it to your people.');
  }
  else if (action === 'refresh-pay') {
    const pay = (state.payments || []).find((x) => x.id === el.dataset.id);
    if (pay) { try { const meta = await fetchPayment(pay.id, pay.key); pay.totalCents = meta.totalCents; pay.count = meta.count; pay.closed = meta.closed; saveState(); showToast('Payment updated.'); } catch { showToast('Could not refresh yet.'); } }
  }
  else if (action === 'close-pay' || action === 'reopen-pay') {
    const pay = (state.payments || []).find((x) => x.id === el.dataset.id);
    if (pay) {
      const closing = action === 'close-pay';
      if (closing && !confirm('Close this circle payment? Nobody will be able to add to it.')) return;
      try {
        const res = await fetch(`${state.syncBase}/api/payments/${pay.id}/${closing ? 'close' : 'reopen'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ownerHash: await sha256Hex(pay.key) }) });
        if (!res.ok) throw new Error('failed');
        pay.closed = closing; saveState();
        showToast(closing ? 'Payment closed.' : 'Payment reopened.');
      } catch { showToast('Could not update the payment yet.'); }
    }
  }
  else if (action === 'select-pay') { state.activePaymentId = el.dataset.id; saveState(); render(); }
  else if (action === 'explore-app') { explorePopup = false; successMessage = ''; payPage = null; history.replaceState(null, '', '/'); view = 'home'; render(); window.scrollTo({ top: 0 }); }
  else if (action === 'explore-create') { explorePopup = false; successMessage = ''; payPage = null; history.replaceState(null, '', '/'); payDraft = {}; render(); }
  else if (action === 'explore-close') { explorePopup = false; successMessage = ''; render(); }
  else if (action === 'export-data') downloadJson('yourcircle-backup.json', state);
  else if (action === 'reset-demo') {
    const theme = document.documentElement.dataset.theme;
    state = seedState(); saveState(); view = 'home'; composer = null; receiptChecks = {};
    document.documentElement.dataset.theme = theme;
    showToast('Demo data reset.');
  }
  else if (action === 'sync-now') {
    if (!state.syncBase) { showToast('Save a sync server URL first.'); return; }
    if (circle.demo) { showToast('Demo circles stay local. Create your own circle to sync it.'); return; }
    busy = 'sync'; render();
    try {
      if (!state.circleKeys[circle.id]) state.circleKeys[circle.id] = await generateCircleKey();
      const result = await syncCircleCloudflare({
        base: state.syncBase,
        circle, circleKey: state.circleKeys[circle.id],
        identityName: state.identity.name, payAddress: state.identity.payAddress,
      });
      if (result?.remoteId) circle.remoteId = result.remoteId;
      if (result?.circle) Object.assign(circle, result.circle);
      saveState();
      showToast('Encrypted sync complete 🔐');
    } catch (error) {
      showToast(`Sync failed: ${error.message || 'check the sync server URL.'}`);
    } finally { busy = ''; render(); }
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const data = new FormData(form);
  const circle = activeCircle();
  if (form.dataset.form === 'create-payment') {
    const title = String(data.get('title') || '').trim() || 'Payment';
    const targetCents = parseMoneyToCents(data.get('target') || '') || 0;
    busy = 'pay'; render();
    try {
      const key = await generateCircleKey();
      const encrypted = await encryptJson(key, { title, targetCents, creator: state.identity.name || 'A friend' });
      let res, code;
      for (let attempt = 0; attempt < 4; attempt++) {
        code = shortCode();
        res = await fetch(`${state.syncBase}/api/payments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...encrypted, code, ownerHash: await sha256Hex(key) }) });
        if (res.status !== 409) break;
      }
      if (!res.ok) throw new Error('create failed');
      const { id } = await res.json();
      const pay = { id, key, code, title, targetCents, totalCents: 0, count: 0, createdAt: new Date().toISOString() };
      state.payments = [pay, ...(state.payments || [])]; state.activePaymentId = pay.id;
      saveState(); payDraft = null; payCreated = { link: payLinkFor(pay), title };
    } catch { showToast('Could not create the payment. Check your connection.'); }
    busy = ''; render();
  }
  else if (form.dataset.form === 'add-to-payment') {
    const amountCents = parseMoneyToCents(data.get('amount') || '');
    if (!amountCents) { showToast('Enter an amount above $0.'); return; }
    busy = 'pay'; render();
    try {
      const encrypted = await encryptJson(payPage.key, { amountCents, at: new Date().toISOString() });
      const res = await fetch(`${state.syncBase}/api/payments/${payPage.id}/contributions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(encrypted) });
      if (!res.ok) throw new Error('add failed');
      const meta = await fetchPayment(payPage.id, payPage.key);
      payPage = { ...payPage, ...meta, loaded: true };
      const mine = (state.payments || []).find((x) => x.id === payPage.id);
      if (mine) { mine.totalCents = meta.totalCents; mine.count = meta.count; mine.closed = meta.closed; saveState(); }
      successMessage = `Added ${formatMoney(amountCents)} privately`;
      explorePopup = true;
    } catch { showToast('Could not add yet. Check your connection.'); }
    busy = ''; render();
  }
  else if (form.dataset.form === 'composer') await confirmComposer();
  else if (form.dataset.form === 'create-circle') {
    const template = TEMPLATES.find((t) => t.id === createDraft.template) || TEMPLATES[0];
    const yourName = String(data.get('yourName') || '').trim();
    if (yourName) state.identity.name = yourName;
    const memberNames = String(data.get('members') || '').split(',').map((n) => n.trim()).filter(Boolean);
    const created = {
      id: randomId(), name: String(data.get('name') || 'My circle').trim(), emoji: template.emoji,
      template: template.id,
      members: [{ id: 'you', name: yourName || 'You', isYou: true, payAddress: state.identity.payAddress || '' },
        ...memberNames.map((name) => ({ id: randomId(), name }))],
      events: [], createdAt: new Date().toISOString(),
    };
    state.circleKeys[created.id] = await generateCircleKey();
    state.circles.push(created);
    state.activeCircleId = created.id;
    createDraft = null;
    saveState(); view = 'circle';
    showToast(`${created.name} is live 🎉 Copy an invite link for your people.`);
  }
  else if (form.dataset.form === 'add-member') {
    const name = String(data.get('name') || '').trim();
    if (name) { circle.members.push({ id: randomId(), name }); saveState(); showToast(`${name} added. Send them an invite link.`); }
  }
  else if (form.dataset.form === 'sync-settings') {
    state.syncBase = String(data.get('base') || '').trim().replace(/\/$/, '');
    saveState(); showToast('Sync server saved.');
  }
  else if (form.dataset.form === 'validate-address') {
    const resultEl = document.querySelector('#validate-result');
    try {
      const result = await validatePayAddress(String(data.get('address') || ''));
      if (resultEl) resultEl.textContent = result.valid
        ? `✅ Valid Pay Address (${result.length} characters), SDK checksum passed.`
        : '❌ Invalid Pay Address. Payment would be blocked.';
    } catch (error) {
      if (resultEl) resultEl.textContent = `Could not validate: ${error.message}`;
    }
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'identity-name') { state.identity.name = e.target.value; saveState(); }
  if (composer && e.target.closest('[data-form="composer"]')) {
    readComposerForm();
    const mirrorEl = document.querySelector('#composer-mirror');
    if (mirrorEl) {
      mirrorEl.innerHTML = mirrorHtml(composer.kind, {
        title: composer.title || ACTION_META[composer.kind].label,
        amountCents: parseMoneyToCents(composer.amount || '') || 0,
        recipientId: composer.recipientId,
      }, activeCircle(), composer.audience);
    }
  }
});

render();
if (new URLSearchParams(location.search).get('paydemo')) { state.payments = [{ id: 'demo', key: 'demo', title: 'Birthday gift', targetCents: 20000, totalCents: 12500, count: 5 }, { id: 'demo2', key: 'demo', title: 'Rent', targetCents: 80000, totalCents: 30000, count: 2, closed: true }]; state.activePaymentId = 'demo'; view = 'circle'; render(); }
loadPayPage();

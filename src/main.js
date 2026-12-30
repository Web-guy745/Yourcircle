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
import { makeCommitment, verifyCommitment, generateCircleKey, randomId, base64UrlEncode, base64UrlDecode } from './lib/crypto.js';
import { createIdentity, createPasskeyIdentity, validatePayAddress } from './lib/anoma.js';
import { syncCircleCloudflare, createCloudflareInvite } from './lib/cloudflareSync.js';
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
    syncBase: DEFAULT_SYNC_BASE,
  };
}

let state = loadState();
let view = 'home';
let composer = null; // { kind, audience }
let createDraft = null; // { template }
let tourStep = -1;
let toast = '';
let busy = '';
let receiptChecks = {};
let joinPayload = readJoinPayload();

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
      icon: '🌐',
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
      icon: '👥',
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
      icon: '💌',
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
      icon: '🔐',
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
          <p class="eyebrow">Audience Mirror</p>
          <h3>${esc(current.headline)}</h3>
        </div>
        <span class="mirror-icon" aria-hidden="true">${current.icon}</span>
      </div>
      <div class="segmented" role="tablist" aria-label="Choose audience">
        ${Object.entries(views).map(([key, v]) => `
          <button type="button" role="tab" aria-selected="${key === audience}"
            class="segment ${key === audience ? 'active' : ''}"
            data-action="mirror-audience" data-audience="${key}">${v.icon} ${v.label}</button>`).join('')}
      </div>
      <dl class="mirror-rows">
        ${current.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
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
      <button class="theme-toggle" data-action="toggle-theme" aria-label="Toggle dark mode">${document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙'}</button>
      <span class="demo-badge" title="Shielded settlement is simulated in this hackathon build">Demo</span>
    </header>
    <nav class="bottomnav" aria-label="Primary">
      ${item('home','⌂','Home','nav','data-view="home"')}
      <button class="${composer ? 'active' : ''}" data-action="open-composer" data-kind="split"><span class="nav-icon" aria-hidden="true">⇄</span>Split</button>
      ${item('circle','👥','Circle','nav','data-view="circle"')}
      ${item('identity','◎','You','nav','data-view="identity"')}
    </nav>`;
}

function homeHtml() {
  const circle = activeCircle();
  return `
    <main class="page">
      <section class="mock-hero">
        <p class="mock-hero-brand">Y<b>O</b>URCIRCLE</p>
        <h1>YOUR PEOPLE.<br />YOUR MONEY.</h1>
        <p class="mock-hero-sub">Nobody else's business. Split, gift, save in turns and pay out, privately.</p>
        <div class="peek-crew" aria-hidden="true"><div class="blob o"><i></i></div><div class="blob w"><i></i></div><div class="blob g"><i></i></div></div>
      </section>
      <section class="mock-sheet">
        <button class="sheet-circle" data-action="nav" data-view="circle">
          <span class="avatars" aria-hidden="true">${circle.members.slice(0,4).map((m,i)=>`<i class="av c${i}">${esc(m.name.slice(0,1))}</i>`).join('')}</span>
          <span class="sheet-circle-main"><strong>${esc(circle.name)}</strong><small>🔒 ${circle.members.length} people · private</small></span>
          <span class="chev" aria-hidden="true">›</span>
        </button>
        <div class="action-pills">
          <button class="pill-btn orange" data-action="open-composer" data-kind="split">✂ Split</button>
          <button class="pill-btn green" data-action="open-composer" data-kind="gift">🎁 Gift</button>
          <button class="pill-btn lavender" data-action="open-composer" data-kind="recurring">▤ Dues</button>
          <button class="pill-btn outline" data-action="open-composer" data-kind="payout">⊕ Payout</button>
        </div>
        <div class="sheet-progress">
          <span class="avatars small" aria-hidden="true">${circle.members.slice(0,3).map((m,i)=>`<i class="av c${i}">${esc(m.name.slice(0,1))}</i>`).join('')}</span>
          <strong>2 of ${circle.members.length} in</strong>
          <span class="dots" aria-hidden="true"><i class="on"></i><i class="on"></i><i class="check">✓</i><i></i><i></i></span>
        </div>
        <div class="progress"><span style="width:50%"></span></div>
        <div class="hero-actions">
          <button class="btn primary" data-action="start-tour">▶ 60-second judge tour</button>
          <button class="btn secondary" data-action="nav" data-view="receipts">Receipts</button>
        </div>
        <p class="honest-line">Real AnomaPay identity and Pay Addresses. Shielded settlement simulated and labelled, no funds move, no fake transaction hashes.</p>
      </section>
      <section class="section mirror-section">
        ${mirrorHtml('split', { title: 'Dinner split', amountCents: 24000 }, circle, 'stranger')}
      </section>

      <section class="section">
        <div class="section-head">
          <h2>Start a circle</h2>
          <p>Pick a pattern your people already recognise.</p>
        </div>
        <div class="template-grid">
          ${TEMPLATES.map((t) => `
            <button class="template-card" data-action="create-template" data-template="${t.id}">
              <span class="template-emoji" aria-hidden="true">${t.emoji}</span>
              <strong>${esc(t.name)}</strong>
              <span>${esc(t.blurb)}</span>
            </button>`).join('')}
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2>Your circles</h2>
          <p>${state.syncBase ? 'Encrypted Cloudflare sync ready.' : 'Local mode.'}</p>
        </div>
        <div class="circle-list">
          ${state.circles.map((c) => `
            <button class="circle-row ${c.id === state.activeCircleId ? 'active' : ''}" data-action="open-circle" data-id="${c.id}">
              <span class="circle-emoji" aria-hidden="true">${esc(c.emoji)}</span>
              <span class="circle-row-main"><strong>${esc(c.name)}</strong><small>${c.members.length} members · ${c.events.length} actions${c.demo ? ' · demo' : ''}${c.remoteId ? ' · synced' : ''}</small></span>
              <span aria-hidden="true">→</span>
            </button>`).join('')}
        </div>
      </section>

      <section class="section real-sim">
        <article><h3>✅ Real today</h3><p>Anoma SDK keyrings and Pay Addresses, address validation, split and netting math, encrypted sync design, commitment receipts with verification.</p></article>
        <article><h3>🧪 Simulated, labelled</h3><p>Shielded mint → transfer → burn settlement and private balances. Live settlement needs Heliax backend credentials.</p></article>
        <article><h3>🔐 Private by design</h3><p>Circle content is encrypted on your device before sync. Our backend stores ciphertext and membership metadata, never readable amounts or messages.</p></article>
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
        <span class="event-emoji" aria-hidden="true">${meta.emoji}</span>
        <div><h3>${esc(event.title)}</h3><p>${meta.label} · ${new Date(event.createdAt).toLocaleDateString()}</p></div>
        <strong>${formatMoney(event.amountCents)}</strong>
      </div>
      ${detail}
    </article>`;
}

function circleHtml() {
  const circle = activeCircle();
  const debts = debtsFromEvents(circle.events);
  const netted = netDebts(debts);
  return `
    <main class="page">
      <section class="circle-hero mock-circle-hero"><div class="blob-big green" aria-hidden="true"><i></i></div>
        <div>
          <p class="eyebrow">${circle.demo ? 'Demo circle' : 'Your circle'}${circle.remoteId ? ' · encrypted sync on' : ''}</p>
          <h1>${esc(circle.emoji)} ${esc(circle.name)}</h1>
          <p class="lede small">${circle.members.map((m) => esc(m.name)).join(' · ')}</p>
        </div>
        <div class="hero-actions">
          <button class="btn primary" data-action="copy-invite">Copy invite link</button>
          <button class="btn secondary" data-action="share-invite">Share invite card</button>
        </div>
      </section>

      <section class="section">
        <div class="section-head"><h2>Do something together</h2><p>Every action opens the Audience Mirror before you confirm.</p></div>
        <div class="action-grid">
          ${Object.entries(ACTION_META).map(([kind, meta]) => `
            <button class="action-card kind-${kind}" data-action="open-composer" data-kind="${kind}">
              <span aria-hidden="true">${meta.emoji}</span><strong>${meta.label}</strong><small>${meta.blurb}</small>
            </button>`).join('')}
        </div>
      </section>

      <section class="section two-col">
        <div>
          <div class="section-head"><h2>Activity</h2><p>Visible only inside this circle.</p></div>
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
    <main class="page narrow">
      <p class="eyebrow">Real AnomaPay identity</p>
      <h1>Your Pay Address</h1>
      <p class="lede small">Generated locally with the official Anoma App SDK. Your private keyring never leaves this device and is never uploaded.</p>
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
    <main class="page narrow">
      <p class="eyebrow">Selective disclosure</p>
      <h1>Commitment receipts</h1>
      <p class="lede small">Prove chosen fields match what was committed, without revealing the rest. A commitment is not a zero-knowledge proof and does not prove settlement happened. We label it exactly.</p>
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
let showLoader = true;
let successMessage = '';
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
    <div class="friends"><div class="blob o"><i></i></div><div class="blob w"><i></i></div><div class="blob g"><i></i></div></div>
    <div class="loader-word">Y<b>O</b>URCIRCLE</div>
    <div class="loadbar"><span></span></div>
    <div style="font-weight:900">Gathering your people…</div>
  </div>`;
}
function successHtml() {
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
  const draft = {
    title: composer.title || meta.label,
    amountCents: parseMoneyToCents(composer.amount || '') || 0,
    recipientId: composer.recipientId,
  };
  const needsRecipient = ['gift', 'surprise'].includes(composer.kind);
  return `<div class="modal-backdrop" data-action="close-composer-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(meta.label)}">
      <div class="modal-head"><div class="composer-hero"><div class="blob-big ${composer.kind === 'rotation' || composer.kind === 'gift' ? 'green' : 'orange'}" aria-hidden="true"><i></i></div><h2 class="composer-title">${esc((composer.title || meta.label).toUpperCase())}</h2><p class="composer-amount">${draft.amountCents ? formatMoney(draft.amountCents) : '$240'}</p><p class="people-pill">👥 ${circle.members.length} people · ${esc(circle.name)}</p><p class="hint">${meta.blurb}</p></div>
      <button class="close-btn" data-action="close-composer" aria-label="Close">✕</button></div>
      <form data-form="composer" class="stack-form">
        <label>Title<input name="title" value="${esc(composer.title || '')}" placeholder="${esc(meta.label)}" required /></label>
        <label>Amount in $<input name="amount" value="${esc(composer.amount || '')}" placeholder="240" inputmode="decimal" required /></label>
        ${needsRecipient ? `<label>Recipient<select name="recipientId">${circle.members.filter((m) => !m.isYou).map((m) => `<option value="${m.id}" ${composer.recipientId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
        ${composer.kind === 'gift' ? `<label>Message (recipient only)<input name="message" value="${esc(composer.message || '')}" placeholder="Happy birthday!" /></label>` : ''}
        ${composer.kind === 'recurring' ? `<label>Frequency<select name="frequency"><option ${composer.frequency === 'weekly' ? 'selected' : ''}>weekly</option><option ${composer.frequency !== 'weekly' ? 'selected' : ''}>monthly</option></select></label><p class="hint">Schedule and reminder only. No automatic debit, ever.</p>` : ''}
        ${composer.kind === 'surprise' ? '<p class="hint">The recipient sees nothing until reveal. Contributions show as aggregate progress only.</p>' : ''}
        <div id="composer-mirror">${mirrorHtml(composer.kind, draft, circle, composer.audience)}</div>
        <button class="btn confirm-btn" type="submit" ${busy ? 'disabled' : ''}>${busy === 'confirm' ? 'Confirming…' : '🔒 Confirm privately'}</button>
        <p class="hint">Demo settlement: simulated shielded transfer, clearly labelled. No funds move.</p>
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

// ---------- Render ----------
function render() {
  const pages = { home: homeHtml, circle: circleHtml, identity: identityHtml, receipts: receiptsHtml, settings: settingsHtml };
  app.innerHTML = `${loaderHtml()}${headerHtml()}${joinHtml()}${(pages[view] || homeHtml)()}${composerHtml()}${createHtml()}${tourHtml()}${successHtml()}${toast ? `<div class="toast" role="status">${esc(toast)}</div>` : ''}`;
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
  if (form.dataset.form === 'composer') await confirmComposer();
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

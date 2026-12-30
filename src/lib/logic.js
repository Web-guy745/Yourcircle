// Pure money/group logic for Your Circle. All amounts are integer cents
// (minor units) so splits always sum exactly to the total.

export function splitEqual(totalCents, count) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new Error('total must be a non-negative integer of cents');
  if (!Number.isInteger(count) || count < 1) throw new Error('count must be at least 1');
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
}

export function splitWeighted(totalCents, weights) {
  if (!weights.length || weights.some((w) => !(w > 0))) throw new Error('weights must be positive');
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (totalCents * w) / sum);
  const floors = raw.map(Math.floor);
  let remainder = totalCents - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((value, i) => ({ i, frac: value - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i] += 1;
    remainder -= 1;
  }
  return floors;
}

export function formatMoney(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const value = abs % 100 === 0 ? String(abs / 100) : (abs / 100).toFixed(2);
  return `${sign}$${value}`;
}

export function parseMoneyToCents(text) {
  const value = Number(String(text).replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

// debts: [{ from, to, cents }] -> minimum-ish set of payments via greedy
// netting on each person's overall balance. Returns [{ from, to, cents }].
export function netDebts(debts) {
  const balance = new Map();
  for (const d of debts) {
    if (d.from === d.to || d.cents <= 0) continue;
    balance.set(d.from, (balance.get(d.from) || 0) - d.cents);
    balance.set(d.to, (balance.get(d.to) || 0) + d.cents);
  }
  const debtors = [...balance.entries()]
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, cents: -v }))
    .sort((a, b) => b.cents - a.cents);
  const creditors = [...balance.entries()]
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, cents: v }))
    .sort((a, b) => b.cents - a.cents);
  const payments = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const cents = Math.min(debtors[i].cents, creditors[j].cents);
    if (cents > 0) payments.push({ from: debtors[i].id, to: creditors[j].id, cents });
    debtors[i].cents -= cents;
    creditors[j].cents -= cents;
    if (debtors[i].cents === 0) i += 1;
    if (creditors[j].cents === 0) j += 1;
  }
  return payments;
}

// Unpaid split shares become debts owed to whoever fronted the expense.
export function debtsFromEvents(events) {
  const debts = [];
  for (const event of events) {
    if (event.kind !== 'split' || !Array.isArray(event.shares)) continue;
    for (const share of event.shares) {
      if (!share.paid && share.memberId !== event.payerId) {
        debts.push({ from: share.memberId, to: event.payerId, cents: share.cents });
      }
    }
  }
  return debts;
}

export function rotationSchedule(memberIds, contributionCents) {
  return memberIds.map((recipientId, index) => ({
    round: index + 1,
    recipientId,
    eachPaysCents: contributionCents,
    potCents: contributionCents * memberIds.length,
  }));
}

export function aggregateProgress(paidCount, totalCount) {
  if (totalCount <= 0) return { paidCount: 0, totalCount: 0, percent: 0, label: '0 of 0' };
  const percent = Math.round((paidCount / totalCount) * 100);
  return { paidCount, totalCount, percent, label: `${paidCount} of ${totalCount} in · ${percent}%` };
}

export const TEMPLATES = [
  { id: 'dinner', emoji: '🍽️', name: 'Dinner split', blurb: 'Meals, trips and nights out, split fairly.', defaultAction: 'split' },
  { id: 'rent', emoji: '🏠', name: 'Rent & bills', blurb: 'Roommates, utilities and shared home costs.', defaultAction: 'split' },
  { id: 'rotation', emoji: '🔄', name: 'Savings rotation', blurb: 'Everyone contributes, one person takes the pot in turn.', defaultAction: 'rotation' },
  { id: 'family', emoji: '💛', name: 'Family support', blurb: 'Quiet help for the people closest to you.', defaultAction: 'gift' },
  { id: 'dues', emoji: '🤝', name: 'Club dues', blurb: 'Recurring contributions without public chasing.', defaultAction: 'recurring' },
  { id: 'surprise', emoji: '🎁', name: 'Surprise gift', blurb: 'Collect together. They see nothing until the reveal.', defaultAction: 'surprise' },
];

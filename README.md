# YOURCIRCLE
Private money for your people. Social privacy layer on AnomaPay for the BNB Chain Privacy Hackathon (AnomaPay track).

One private circle for bill splits, gifts, recurring dues, savings rotation, surprise gift pots and group payouts. Every action opens the **Audience Mirror** before confirming: what a stranger, your circle, the recipient and our backend can each see.

## Run
```bash
npm install
npm run dev     # http://127.0.0.1:5173
npm test        # logic tests
npm run build   # production build to dist/
```

## Real vs simulated (honest labelling)
- ✅ Real: Anoma App SDK keyring creation, Pay Address generation/validation, split/weighted/netting/rotation math, AES-GCM circle encryption, SHA-256 commitment receipts with verification, encrypted Cloudflare Workers + D1 sync (worker in `worker/`, schema in `cloudflare/schema.sql`, live API at https://yourcircle.favouralagbala9.workers.dev).
- 🧪 Simulated: shielded mint → transfer → burn settlement and private balances. Live settlement needs Heliax backend credentials. No funds move and no fake transaction hashes are shown.
- 🔐 Backend, when configured, stores ciphertext plus anonymous account IDs, membership and timestamps. Names, amounts and messages are encrypted on-device; Anoma private keys never leave the device. Circle keys travel only inside invite-link fragments.

## Brand and motion
Playful Peek Crew identity, brighter electric purple/orange/green palette, light and dark mode (system preference first, persistent toggle), animated loading splash in both renditions, spring page transitions, staggered cards, Privacy Mirror reveal order, success confetti, reduced-motion support. Global copy: "savings rotation / save in turns", dollar amounts.

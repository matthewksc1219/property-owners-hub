# PropertyOwnersHub v1.1.0

Property / Owners' Corporation platform — pure front-end PWA, zero dependencies, local-first. Resident data stays on the device; nothing is uploaded.

Features: management-fee records (record only, never collect; one-tap monthly charges, arrears aging, collection rate), repair follow-up, meeting agenda/minutes/decisions, 9 notice templates (copy/print/read aloud, never auto-sent), resident register with CSV import/export, financial reports (CSV/print), expiry reminders, Simple/Advanced dual mode, Traditional/Simplified Chinese + English, elder large text and accessibility options, local AI insights plus up to 5 bring-your-own agents (local/free first, keys device-only), role permissions + PIN lock, ad-free, free for everyone (no ads, no paywall).

Use: open `index.html`; first open needs network, then works offline. Tests: `node tests/test_core.js`. Docs in `docs/`.
Boundaries: no money collection, no auto-sent notices, not legal/accounting advice. GitHub only, not Cloudflare.

## License

MIT License — open source, free for anyone to use. See [LICENSE](LICENSE).

- **Encrypted backup**: AES-GCM export (passphrase min 8 characters, never stored), auto-detected on import, wrong passphrase leaves data unchanged; CSV formula-injection guard

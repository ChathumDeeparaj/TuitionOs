NOTE: The stack in this plan is replaced by MERN. See AGENTS.md. Use this file for scope only.

# TuitionOS Starter: Low-cost product plan (MERN edition)

Version 1.1 | 13 December 2026 | For a solo software engineer on a MacBook M2

This plan replaces the earlier Django version. It defines scope, data model, order of work and release checks. It is a proposed scope, not an implemented or tested product. Prices, free-tier limits, legal obligations and provider terms are hypotheses that must be verified before relying on them.

## Goal and assumptions

Build a responsive tuition management web app for one Sri Lankan teacher with 50 to 150 students, then extend to small institutes. Validate with three to five teacher interviews while building. Use synthetic data until the release gate passes. Keep the option to serve many institutes (multi-tenant) from day one.

Assumed pace is 10 to 15 hours a week alongside other commitments, so expect about 20 weeks to a first pilot. Allow more time if needed.

## Stack

- Node.js (LTS), Express, MongoDB with Mongoose
- React with Vite and React Router, Bootstrap
- JavaScript (ES modules) with Zod validation. TypeScript only if approved later.
- Sessions with `express-session` and a Mongo store, `argon2` password hashing, a maintained CSRF approach, `helmet`, `express-rate-limit`
- Tests: Vitest or Jest, Supertest, `mongodb-memory-server` configured as a replica set
- Git, private GitHub repository, VS Code with Antigravity, npm workspaces (`/server`, `/client`)
- Free development path: MongoDB Atlas free cluster (a replica set, so transactions work), local development on the Mac
- No Redis, queues, microservices, cloud file storage, SMS API or payment gateway in v1

## MVP scope

**Roles:** owner (all institute functions), staff (students, classes, attendance), cashier (fees and receipts). A small operation may use the owner role only. The platform operator uses a separate restricted account; no institute user receives platform privileges.

**Students:** student number, name, grade, one or more guardian phone numbers, active status, opaque QR token. CSV import with preview, per-row errors, duplicate detection and explicit commit. The import supports an **opening balance** column so existing arrears from notebooks or Excel become an opening invoice.

**Classes and enrollment:** subject, grade, teacher display name, monthly fee in integer cents, schedule text, active status. One student can enroll in several classes. Enroll, withdraw and reactivate keep history.

**Sessions and attendance:** explicit class sessions created manually. Manual check-in from a tap list on a phone, one record per student per session, corrections kept as history. QR cards and a camera scanner are optional for the first pilot. Unpaid students can always attend; fee status is shown only to authorized roles.

**Fees:**
- Owner-controlled monthly invoice generation, one invoice per enrollment per month, amount fixed at issue
- Cash or bank transfer payments with a reference and an idempotency key
- One payment can be **allocated across several invoices**, oldest first. No overpayment or advance credit in v1.
- Sequential receipt number per institute, printable receipt using a Sinhala/Tamil-capable font
- Full reversal of a payment by the owner with a reason; nothing is deleted
- Balance is always calculated from records, never a stored "paid" flag

**WhatsApp reminders:** a "Who owes" list with a button that opens a `wa.me` link carrying an editable pre-filled message (English, Sinhala or Tamil template). Each reminder is logged. No WhatsApp API and no per-message cost.

**Dashboard and export:** active students and classes, attendance counts, month's net receipts (after reversals), outstanding balance, unpaid list. CSV exports with formula-injection protection and permission checks.

**Defer:** multi-branch, online payments, automatic subscription billing, student or parent logins, SMS or WhatsApp API, exams, learning content, offline attendance, native apps, teacher commissions, AI features. Subscriptions for TuitionOS itself are tracked manually, outside the app, and kept separate from tuition fees.

## Data model

| Collection | Main fields and rules |
|---|---|
| Institute | name, active |
| User | login identity, argon2 password hash, MFA settings |
| Membership | institute, user, role, active; unique per user and institute |
| Student | institute, student number, name, grade, guardian phones, QR token, active; unique number per institute |
| TuitionClass | institute, name, subject, grade, teacher name, monthly fee in cents, schedule, active |
| Enrollment | institute, student, class, dates, active; one per student and class |
| ClassSession | institute, class, starts at, status; unique per class and start |
| Attendance | institute, session, enrollment, recorded at and by; unique per session and enrollment; corrections append history |
| Invoice | institute, enrollment, month, amount in cents, issued at, opening-balance flag; unique per enrollment and month |
| Payment | institute, amount in cents, method, reference, date, receipt number, idempotency key, recorded by; never edited or deleted |
| PaymentAllocation | institute, payment, invoice, amount in cents |
| PaymentReversal | institute, payment, reason, actor, timestamp; unique per payment |
| ReminderLog | institute, student, channel, template, sent at, by |
| Counter | institute, name, value; atomic receipt numbering |
| AuditEvent | institute, actor, action, record ID, timestamp, safe metadata |

**Tenant and integrity rules (MongoDB has no foreign keys):**
- Every document carries `institute`. All queries go through a scoped helper that takes the institute from the authenticated membership, never from client input.
- Every referenced ID is checked in the service layer to belong to the same institute.
- Compound unique indexes enforce the uniqueness rules above, and duplicate-key errors are handled deliberately.
- Payments, allocations, receipt numbers and reversals run inside MongoDB transactions.
- Reject input keys that start with `$` or contain `.`, and never pass request bodies directly into models.
- Money is stored as integer LKR cents. Timestamps are UTC; display and billing dates use Asia/Colombo.
- No card details and no national ID numbers are stored.

## Roadmap (about 20 weeks at 10 to 15 hours a week)

| Weeks | Deliverable | Check |
|---|---|---|
| 1-2 | Interview teachers; project setup; institutes, auth, roles | Two fictional institutes cannot access each other |
| 3 | UI shell, protected routes, role-based navigation | Usable on phone and laptop |
| 4-5 | Students and CSV import with opening balances | 50 synthetic rows import, one error row reported |
| 6-7 | Classes, enrollment, sessions | One student in two classes; duplicates blocked |
| 8-9 | Monthly invoices | Running generation twice creates one invoice per student per month |
| 10-11 | Payments, allocation, receipts, reversals | Double submit and parallel payments record once; balances exact |
| 12 | WhatsApp reminder links | Link opens with the correct number and amount |
| 13-14 | Attendance | Repeated scan creates one record; unpaid student can attend |
| 15 | Dashboard and CSV export | Totals reconcile with a hand-computed fixture |
| 16-17 | Security review, MFA | No unresolved critical or high findings |
| 18 | Encrypted backup and restore drill | A documented restore succeeds |
| 19-20 | Approved deployment and one teacher pilot | Teacher completes a real workflow with support |

## Cost and first sales

- Development costs nothing beyond the computer and internet: local development, GitHub private repository and a MongoDB Atlas free cluster. Use fictional data only on free infrastructure.
- Free tiers change. Check current limits and terms for Atlas, the API host and the frontend host before relying on them. Some free hosts sleep when idle, which is a poor experience for a teacher marking attendance at class start.
- Free database tiers may have no automatic backups. Do not put real student or fee records on any database without a tested backup and restore (see the release gate).
- Buy a domain only after a teacher agrees to pilot. A provider URL with HTTPS is enough for the pilot.
- Pricing is a hypothesis to test in interviews: for example Rs. 1,490 per teacher per month. Compare it with real hosting, backup and message costs before committing. Work out how many customers cover your running costs before treating it as income.
- Offer a short demo, manual onboarding and a manual monthly bank transfer for your own subscription. Keep that separate from tuition fee records.

## Release gate (do not skip)

- Two fictional institutes: negative tests for direct IDs, lists, forms, exports, receipts, QR tokens and every role. Cross-tenant reads and writes fail closed.
- Transaction and concurrency tests on a replica set: duplicate attendance, repeated payment submission, parallel payments, receipt numbering, reversal. Exact money and audit tests.
- HTTPS only, secure session cookies, CSRF protection, validated origins and CORS allowlist, login rate limits, MFA for owner accounts, safe password recovery, NoSQL injection and mass-assignment checks, dependency and secret scanning. No real data in logs, fixtures or AI prompts.
- Encrypted off-site backups and an isolated restore drill with recorded time taken. Written recovery steps, retention and operator access.
- Verified current Sri Lankan data protection obligations, hosting and processing terms, guardian notices or consent where required, and a retention and deletion process. Customer approval before real data. This plan does not certify legal compliance.
- Mobile and desktop workflow check, a small realistic load test, failures fixed, and explicit approval before deployment or importing customer data. Do not call a demo production-ready.

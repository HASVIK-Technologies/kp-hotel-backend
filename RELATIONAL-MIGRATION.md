# Relational migration notes

Replaces the pk/sk compatibility layer with normalized tables (migration `20261207000000_relational_schema`).

## Deploy
1. Back up the database (Neon: create a branch). Stop writes from the old backend.
2. `npm ci && npm run db:deploy` – copies data, verifies counts/totals inside the transaction, renames old tables to `legacy_*`.
3. `npm run check && npm run build`, set `KP_TEST_DATABASE_URL` for the integration tests.
4. Smoke-test from the frontend: login, booking + hold expiry, online payment (mock), invoices, cheque/refund/credit note, enquiries, settings, tax rules.
5. When satisfied, run `prisma/post-cutover-cleanup.sql` to drop the `legacy_*` tables.

## Deliberate choices
- JSONB retained only for snapshots and opaque payloads: `bookings.tax_rule_snapshot`, `invoices.tax_rule_snapshot`, `enquiries.details`, `audit_logs.detail`.
- Refunds are a separate table; the API still returns them as payments with `kind: "REFUND"`.
- `invoice_items`, `invoices` are immutable by trigger; corrections are credit notes.
- API response shapes are unchanged, so the frontend contract is stable.
- Old `GstinClaim`/`InvoiceNumber` guards became unique constraints on `customers.gstin` and `invoices.number`.

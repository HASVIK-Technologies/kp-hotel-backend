-- Run MANUALLY, only after the new backend has been validated in production and a backup exists.
-- Drops the read-only legacy_* copies that the relational migration kept for rollback/reconciliation.
BEGIN;
DROP TABLE IF EXISTS
  "legacy_user", "legacy_room", "legacy_booking", "legacy_customer", "legacy_gstin_claim", "legacy_invoice",
  "legacy_invoice_ledger", "legacy_payment", "legacy_invoice_number", "legacy_payment_order", "legacy_mock_order",
  "legacy_mock_payment", "legacy_room_inventory", "legacy_audit_log", "legacy_enquiry", "legacy_newsletter",
  "legacy_hotel_setting", "legacy_tax_rule_setting", "legacy_stored_item";
COMMIT;

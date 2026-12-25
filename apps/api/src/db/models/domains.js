// Table to domain grouping used by the model generator and the model loader.
export const DOMAINS = {
  identity: ['users', 'roles', 'permissions', 'role_permissions', 'user_roles', 'user_sessions', 'addresses', 'customer_profiles', 'otp_codes', 'login_attempts'],
  sellers: ['regions', 'districts', 'crafts', 'sellers', 'seller_users', 'seller_documents', 'seller_verification_events', 'seller_bank_accounts', 'seller_categories'],
  catalogue: ['categories', 'products', 'product_variants', 'product_media', 'product_provenance', 'provenance_evidence', 'product_status_history', 'collections', 'collection_products'],
  inventory: ['inventory_items', 'inventory_movements', 'stock_reservations'],
  shopping: ['carts', 'cart_items', 'wishlist_items', 'coupons', 'coupon_redemptions'],
  orders: ['orders', 'order_addresses', 'seller_orders', 'order_items', 'order_status_history', 'return_requests', 'shipments', 'shipment_items', 'shipment_events'],
  payments: ['payments', 'payment_events', 'refunds', 'webhook_events', 'idempotency_keys'],
  finance: ['commission_rules', 'commission_entries', 'seller_settlements', 'settlement_items', 'payout_transactions'],
  engagement: ['product_reviews', 'enquiries', 'enquiry_notes', 'support_tickets', 'support_messages', 'support_attachments', 'enquiry_quotations'],
  content: ['cms_pages', 'homepage_sections', 'banners', 'faqs', 'policy_versions'],
  platform: ['notification_events', 'notification_templates', 'notifications', 'notification_attempts', 'communication_consents', 'consent_events', 'audit_logs', 'system_settings', 'job_heartbeats'],
};

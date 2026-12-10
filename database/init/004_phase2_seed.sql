-- RETINA RICE Phase 2 Seed Data (CA-Configurable GST/HSN Settings)
-- Note: Owners & Staff accounts are bootstrapped securely via environment variables (no hardcoded passwords in SQL/code).

INSERT INTO gst_tax_settings (
    setting_code, category, label, bag_size_kg, hsn_code, gst_rate_percent, ca_confirmed, notes
)
VALUES
    ('RICE_25_KG', 'rice', 'Rice (25 kg pack — CA confirmation pending)', 25, 'Pending CA', 0.00, FALSE, 'GST depends on retail/wholesale packing rules; CA to confirm.'),
    ('RICE_26_KG', 'rice', 'Rice (26 kg pack — CA confirmation pending)', 26, 'Pending CA', 0.00, FALSE, 'GST depends on retail/wholesale packing rules; CA to confirm.'),
    ('RICE_30_KG', 'rice', 'Rice (30 kg pack — CA confirmation pending)', 30, 'Pending CA', 0.00, FALSE, 'GST depends on bulk >25 kg packing rules; CA to confirm.'),
    ('RICE_50_KG', 'rice', 'Rice (50 kg pack — CA confirmation pending)', 50, 'Pending CA', 0.00, FALSE, 'GST depends on bulk >25 kg packing rules; CA to confirm.'),
    ('WHEAT_BULK', 'wheat', 'Wheat Wholesale Pack (CA confirmation pending)', NULL, 'Pending CA', 0.00, FALSE, 'GST rate and HSN code pending CA confirmation.'),
    ('PULSES_BULK', 'pulses', 'Pulses Wholesale Pack (CA confirmation pending)', NULL, 'Pending CA', 0.00, FALSE, 'GST rate and HSN code pending CA confirmation.'),
    ('FLOUR_BULK', 'flour', 'Flour Wholesale Pack (CA confirmation pending)', NULL, 'Pending CA', 0.00, FALSE, 'GST rate and HSN code pending CA confirmation.')
ON CONFLICT (setting_code) DO NOTHING;

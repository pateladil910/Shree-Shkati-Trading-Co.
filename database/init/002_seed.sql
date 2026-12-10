-- RETINA RICE Seed Data (Idempotent)
-- Strictly avoids inventing prices, certificates, years in business, or customer reviews.

INSERT INTO business_settings (setting_key, setting_value, category, is_public)
VALUES
    ('business_name', 'RETINA RICE', 'identity', TRUE),
    ('tagline_en', 'Wholesale Rice, Wheat, Pulses & Flour Supply', 'identity', TRUE),
    ('tagline_gu', 'જથ્થાબંધ ચોખા, ઘઉં, કઠોળ અને લોટનો પુરવઠો', 'identity', TRUE),
    ('address_en', 'To be updated (Configure via Business Settings)', 'contact', TRUE),
    ('address_gu', 'અપડેટ કરવાનું બાકી (બિઝનેસ સેટિંગ્સ દ્વારા સેટ કરો)', 'contact', TRUE),
    ('gst_number', 'Pending update / CA confirmation', 'compliance', TRUE),
    ('gst_note_en', 'GST rate and HSN code depend on packing and are pending CA confirmation.', 'compliance', TRUE),
    ('gst_note_gu', 'GST દર અને HSN કોડ પેકિંગ પર આધારિત છે અને અમારા CA દ્વારા પુષ્ટિ થયા પછી અપડેટ થશે.', 'compliance', TRUE),
    ('business_hours_en', 'To be updated (Configure via Business Settings)', 'contact', TRUE),
    ('business_hours_gu', 'અપડેટ કરવાનું બાકી (બિઝનેસ સેટિંગ્સ દ્વારા સેટ કરો)', 'contact', TRUE),
    ('whatsapp_number', '', 'contact', TRUE),
    ('contact_phone', 'To be updated', 'contact', TRUE),
    ('contact_email', 'To be updated', 'contact', TRUE)
ON CONFLICT (setting_key) DO NOTHING;

INSERT INTO owners (full_name, role_title_en, role_title_gu, display_order)
VALUES
    ('Patel Alpeshkumar Prahaladbhai', 'Partner', 'ભાગીદાર', 1),
    ('Patel Manishkumar Prahaladbhai', 'Partner', 'ભાગીદાર', 2),
    ('Patel Mukeshkumar Revabhai', 'Partner', 'ભાગીદાર', 3)
ON CONFLICT (full_name) DO NOTHING;

INSERT INTO products (
    slug, category, name_en, name_gu, variety, grade, brand, bag_sizes_kg,
    description_en, description_gu, sort_order
)
VALUES
    (
        'basmati-1121-steam',
        'rice',
        '1121 Steam Basmati Rice',
        '1121 સ્ટીમ બાસમતી ચોખા',
        '1121 Steam',
        'Extra Long Grain • Sortex Clean',
        'RETINA RICE',
        ARRAY[25, 26, 30, 50],
        'Wholesale 1121 Steam Basmati suitable for bulk trade, catering, and retail packing.',
        'જથ્થાબંધ વેપાર, કેટરિંગ અને રિટેલ પેકિંગ માટે 1121 સ્ટીમ બાસમતી ચોખા.',
        10
    ),
    (
        'basmati-1121-sella',
        'rice',
        '1121 Golden / Creamy Sella Basmati',
        '1121 સેલા બાસમતી ચોખા',
        '1121 Sella',
        'Extra Long Grain • Parboiled',
        'RETINA RICE',
        ARRAY[25, 26, 30, 50],
        'Parboiled 1121 Sella Basmati supplied in wholesale bulk packs.',
        'જથ્થાબંધ પેકિંગમાં ઉપલબ્ધ 1121 સેલા બાસમતી ચોખા.',
        20
    ),
    (
        'gujarat-kolam-rice',
        'rice',
        'Kolam / Lachkari Wholesale Rice',
        'કોલમ / લચકારી ચોખા',
        'Kolam / Lachkari',
        'Medium-Slender • Sortex Clean',
        'RETINA RICE',
        ARRAY[25, 26, 30, 50],
        'Everyday wholesale Kolam rice available across standard 25, 26, 30, and 50 kg bags.',
        '25, 26, 30 અને 50 કિલો બેગમાં ઉપલબ્ધ જથ્થાબંધ કોલમ ચોખા.',
        30
    ),
    (
        'sona-masoori-rice',
        'rice',
        'Sona Masoori Rice',
        'સોના મસૂરી ચોખા',
        'Sona Masoori',
        'Medium Grain • Steam / Raw',
        'RETINA RICE',
        ARRAY[25, 26, 30, 50],
        'Lightweight medium-grain Sona Masoori supplied for wholesale distribution.',
        'જથ્થાબંધ વિતરણ માટે હળવા મધ્યમ દાણાના સોના મસૂરી ચોખા.',
        40
    ),
    (
        'parmal-pr11-rice',
        'rice',
        'Parmal (PR-11 / PR-14) Rice',
        'પરમલ (PR-11 / PR-14) ચોખા',
        'Parmal PR-11 / PR-14',
        'Long Grain • Steam / Sella',
        'RETINA RICE',
        ARRAY[25, 26, 30, 50],
        'Consistent wholesale Parmal rice for institutional kitchens and bulk buyers.',
        'સંસ્થાકીય રસોડા અને જથ્થાબંધ ખરીદદારો માટે પરમલ ચોખા.',
        50
    ),
    (
        'jeera-zeera-rice',
        'rice',
        'Jeera / Zeera Rice',
        'જીરા / ઝીરા ચોખા',
        'Jeera',
        'Short-Slender Grain • Sortex Clean',
        'RETINA RICE',
        ARRAY[25, 26, 30, 50],
        'Fine-grain Jeera rice packed in wholesale quantities for traders and hotels.',
        'વેપારીઓ અને હોટલ માટે જથ્થાબંધ પેકિંગમાં જીરા ચોખા.',
        60
    ),
    (
        'wholesale-wheat',
        'wheat',
        'Wholesale Milling & Sharbati Wheat',
        'જથ્થાબંધ ઘઉં (શરબતી / લોકવન)',
        'Sharbati / Lokwan',
        'Cleaned Bulk Grain',
        'RETINA RICE',
        ARRAY[30, 50],
        'Cleaned wholesale wheat bags supplied for traders, chakkis, and bulk buyers.',
        'વેપારીઓ અને ચક્કીઓ માટે સાફ કરેલા જથ્થાબંધ ઘઉં.',
        70
    ),
    (
        'wholesale-pulses',
        'pulses',
        'Wholesale Pulses (Toor, Moong, Chana Dal)',
        'જથ્થાબંધ કઠોળ (તુવેર, મગ, ચણા દાળ)',
        'Toor / Moong / Chana',
        'Sortex Clean Wholesale Grade',
        'RETINA RICE',
        ARRAY[25, 30, 50],
        'Bulk wholesale pulses supplied in standard 25, 30, and 50 kg commercial sacks.',
        '25, 30 અને 50 કિલો કોમર્શિયલ બેગમાં જથ્થાબંધ કઠોળ.',
        80
    ),
    (
        'wholesale-flour',
        'flour',
        'Wholesale Wheat Flour & Besan',
        'જથ્થાબંધ ઘઉંનો લોટ અને બેસન',
        'Chakki Atta / Besan',
        'Commercial Wholesale Pack',
        'RETINA RICE',
        ARRAY[25, 30, 50],
        'Commercial wholesale flour bags for bakeries, caterers, and wholesale traders.',
        'બેકરી, કેટરર્સ અને જથ્થાબંધ વેપારીઓ માટે કોમર્શિયલ લોટ.',
        90
    )
ON CONFLICT (slug) DO NOTHING;

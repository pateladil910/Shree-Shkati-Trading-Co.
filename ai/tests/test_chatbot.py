from app.chatbot import generate_rule_based_reply
from app.main import ChatRequest, ChatResponse, app

SAMPLE_CONTEXT = {
    "business": {
        "business_name": "RETINA RICE",
        "gst_number": "Pending update / CA confirmation",
        "gst_note_en": "GST rate and HSN code depend on packing and are pending CA confirmation.",
        "address_en": "To be updated",
        "business_hours_en": "To be updated",
    },
    "owners": [
        {"full_name": "Patel Alpeshkumar Prahaladbhai"},
        {"full_name": "Patel Manishkumar Prahaladbhai"},
        {"full_name": "Patel Mukeshkumar Revabhai"},
    ],
    "products": [
        {
            "id": 1,
            "slug": "basmati-1121-steam",
            "category": "rice",
            "name_en": "1121 Steam Basmati Rice",
            "name_gu": "1121 સ્ટીમ બાસમતી ચોખા",
            "variety": "1121 Steam",
            "grade": "Extra Long Grain • Sortex Clean",
            "bag_sizes_kg": [25, 26, 30, 50],
            "description_en": "Wholesale 1121 Steam Basmati.",
            "description_gu": "જથ્થાબંધ 1121 સ્ટીમ બાસમતી ચોખા.",
        }
    ],
}


def test_fastapi_routes_registered():
    paths = {route.path for route in app.routes}
    assert "/health" in paths
    assert "/chat" in paths
    assert "/suggestions" in paths


def test_bag_weight_conversion():
    data = generate_rule_based_reply("How much is 40 bags of 26 kg?", "en", SAMPLE_CONTEXT)
    assert data["intent"] == "unit_conversion"
    assert "1,040.00 kg" in data["reply"]
    assert "10.40 quintals" in data["reply"]
    assert data["action"]["type"] == "prefill_enquiry"
    ChatResponse(**data)


def test_tons_to_bags_conversion():
    data = generate_rule_based_reply("Convert 5 tons to 25 kg bags", "en", SAMPLE_CONTEXT)
    assert "5,000.00 kg" in data["reply"]
    assert "200.00 bags" in data["reply"]
    ChatResponse(**data)


def test_product_lookup_returns_prefill_action():
    req = ChatRequest(
        message="Tell me about 1121 steam basmati",
        language="en",
        context=SAMPLE_CONTEXT,
    )
    data = generate_rule_based_reply(req.message, req.language, req.context)
    assert data["intent"] == "product_detail"
    assert "25 kg, 26 kg, 30 kg, 50 kg" in data["reply"]
    assert data["action"]["prefill"]["productId"] == 1


def test_never_invents_prices_or_certificates():
    price_data = generate_rule_based_reply("What is the price per kg?", "en", SAMPLE_CONTEXT)
    assert price_data["intent"] == "pricing_enquiry"
    assert "₹" not in price_data["reply"]

    cert_data = generate_rule_based_reply(
        "How many years in business and ISO certificates?", "en", SAMPLE_CONTEXT
    )
    assert cert_data["intent"] == "policy_accuracy"


def test_gujarati_script_switches_response_to_gujarati():
    data = generate_rule_based_reply("ચોખાની જાતો બતાવો", "en", SAMPLE_CONTEXT)
    assert data["language"] == "gu"
    assert "1121" in data["reply"]

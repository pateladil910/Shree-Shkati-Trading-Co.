"""Workable bilingual AI assistant for RETINA RICE wholesale operations.

Uses live catalog & business context supplied by the Node.js backend, performs
exact wholesale bag/kg/quintal/ton calculations, supports English and Gujarati,
and never invents prices, certificates, years in business, or customer reviews.
"""

from __future__ import annotations

import re
from typing import Any

import httpx

from app.config import AIConfig

DEFAULT_OWNERS = [
    "Patel Alpeshkumar Prahaladbhai",
    "Patel Manishkumar Prahaladbhai",
    "Patel Mukeshkumar Revabhai",
]

SUGGESTIONS_EN = [
    "Show wholesale rice varieties",
    "Convert 5 tons into 26 kg bags",
    "What bag sizes are available?",
    "Send a bulk enquiry",
]

SUGGESTIONS_GU = [
    "જથ્થાબંધ ચોખાની જાતો બતાવો",
    "5 ટનમાં 26 કિલોની કેટલી બેગ થાય?",
    "કઈ બેગ સાઇઝ ઉપલબ્ધ છે?",
    "જથ્થાબંધ પૂછપરછ મોકલો",
]


def detect_language(message: str, requested_language: str = "en") -> str:
    if any("\u0a80" <= ch <= "\u0aff" for ch in message):
        return "gu"
    if requested_language == "gu":
        return "gu"
    return "en"


def _format_products_summary(products: list[dict[str, Any]], lang: str, category: str | None = None) -> str:
    filtered = [
        p for p in products if category is None or str(p.get("category", "")).lower() == category
    ]
    if not filtered:
        return (
            "હાલમાં આ કેટેગરીમાં કોઈ ઉત્પાદન ઉપલબ્ધ નથી."
            if lang == "gu"
            else "No matching products were found in that category."
        )

    lines = []
    for p in filtered[:6]:
        name = p.get("name_gu") if lang == "gu" and p.get("name_gu") else p.get("name_en", p.get("variety", "Product"))
        grade = p.get("grade", "")
        sizes = ", ".join(f"{s} kg" for s in p.get("bag_sizes_kg", [25, 26, 30, 50]))
        lines.append(f"• {name} ({grade}) — {sizes}")
    return "\n".join(lines)


def _try_weight_calculation(message: str, lang: str) -> dict[str, Any] | None:
    text = message.lower()

    # Pattern 1: "<N> bags of <S> kg" or "<S> kg x <N> bags"
    bag_match = re.search(
        r"(\d+(?:\.\d+)?)\s*(?:bags?|બોરી|બેગ)\s*(?:of|x|\*|@|ના)?\s*(\d{2})\s*(?:kg|કિલો)",
        text,
    ) or re.search(
        r"(\d{2})\s*(?:kg|કિલો)\s*(?:x|\*|of|ના)?\s*(\d+(?:\.\d+)?)\s*(?:bags?|બોરી|બેગ)",
        text,
    )

    if bag_match:
        first = float(bag_match.group(1))
        second = float(bag_match.group(2))
        if first in (25, 26, 30, 50) and second not in (25, 26, 30, 50):
            bag_size, bag_count = int(first), second
        else:
            bag_count, bag_size = first, int(second)

        total_kg = bag_count * bag_size
        quintals = total_kg / 100.0
        tons = total_kg / 1000.0
        reply = (
            f"{bag_count:g} બેગ × {bag_size} કિલો = {total_kg:,.2f} કિલો ({quintals:,.2f} ક્વિન્ટલ / {tons:,.3f} ટન)."
            if lang == "gu"
            else f"{bag_count:g} bags × {bag_size} kg = {total_kg:,.2f} kg ({quintals:,.2f} quintals / {tons:,.3f} metric tons)."
        )
        return {
            "reply": reply,
            "intent": "unit_conversion",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": {
                "type": "prefill_enquiry",
                "prefill": {
                    "bagSizeKg": bag_size if bag_size in (25, 26, 30, 50) else None,
                    "quantityValue": bag_count,
                    "quantityUnit": "bags",
                },
            },
        }

    # Pattern 2: "<N> tons / quintals / kg" conversion (optionally into a specific bag size)
    unit_match = re.search(
        r"(\d+(?:\.\d+)?)\s*(tons?|tonnes?|mt|ટન|quintals?|કવિન્ટલ|ક્વિન્ટલ|kg|કિલો)",
        text,
    )
    if unit_match and any(
        kw in text
        for kw in ("convert", "how many", "bag", "bags", "kg", "quintal", "ton", "કેટલી", "કેટલા", "કિલો", "બેગ", "ટન")
    ):
        qty = float(unit_match.group(1))
        raw_unit = unit_match.group(2)
        if raw_unit.startswith(("ton", "mt", "ટન")):
            total_kg = qty * 1000.0
            unit_label = "tons"
        elif raw_unit.startswith(("quintal", "કવિન્ટલ", "ક્વિન્ટલ")):
            total_kg = qty * 100.0
            unit_label = "quintals"
        else:
            total_kg = qty
            unit_label = "kg"

        size_match = re.search(r"\b(25|26|30|50)\s*(?:kg|કિલો)", text)
        target_sizes = [int(size_match.group(1))] if size_match else [25, 26, 30, 50]
        bag_lines = [f"• {sz} kg: {total_kg / sz:,.2f} bags" for sz in target_sizes]
        quintals = total_kg / 100.0
        tons = total_kg / 1000.0

        if lang == "gu":
            reply = (
                f"{qty:g} {unit_label} = {total_kg:,.2f} કિલો ({quintals:,.2f} ક્વિન્ટલ / {tons:,.3f} ટન).\n"
                + "બેગ પ્રમાણે ગણતરી:\n"
                + "\n".join(bag_lines)
            )
        else:
            reply = (
                f"{qty:g} {unit_label} = {total_kg:,.2f} kg ({quintals:,.2f} quintals / {tons:,.3f} tons).\n"
                + "Equivalent bag counts:\n"
                + "\n".join(bag_lines)
            )

        return {
            "reply": reply,
            "intent": "unit_conversion",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": {
                "type": "prefill_enquiry",
                "prefill": {
                    "bagSizeKg": target_sizes[0] if len(target_sizes) == 1 else None,
                    "quantityValue": qty,
                    "quantityUnit": unit_label,
                },
            },
        }

    return None


def _match_specific_product(text: str, products: list[dict[str, Any]]) -> dict[str, Any] | None:
    for product in products:
        tokens = [
            str(product.get("slug", "")).replace("-", " "),
            str(product.get("variety", "")),
            str(product.get("name_en", "")),
        ]
        for token in tokens:
            words = [w.lower() for w in re.findall(r"[a-zA-Z0-9]+", token) if len(w) >= 3]
            if any(w in text for w in words if w not in ("rice", "wholesale", "clean", "grain", "pack")):
                return product
    return None


def generate_rule_based_reply(
    message: str,
    requested_language: str = "en",
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    lang = detect_language(message, requested_language)
    ctx = context or {}
    business = ctx.get("business") or {}
    owners = ctx.get("owners") or [{"full_name": name} for name in DEFAULT_OWNERS]
    products = ctx.get("products") or []
    text = message.strip().lower()

    # 1. Exact weight / bag unit calculation
    calc_result = _try_weight_calculation(message, lang)
    if calc_result:
        return calc_result

    # 2. Guardrail: Never invent prices, certificates, years in business, or customer reviews
    if re.search(r"\b(price|prices|rate|rates|cost|rupee|rupees|rs|inr|quote|quotation)\b", text) or any(
        kw in text for kw in ("ભાવ", "રેટ", "કિંમત", "કોટેશન")
    ):
        reply = (
            "જથ્થાબંધ ભાવ બજાર, લોટ, ગ્રેડ અને પેકિંગ (25/26/30/50 કિલો) પ્રમાણે બદલાય છે, તેથી અમે અહીં અંદાજિત ભાવ દર્શાવતા નથી. ચોક્કસ ક્વોટેશન માટે કૃપા કરીને બલ્ક ઇન્ક્વાયરી ફોર્મ ભરો અથવા WhatsApp પર સંપર્ક કરો."
            if lang == "gu"
            else "Wholesale rates vary daily by lot, grade, quantity, and packing (25/26/30/50 kg), so we do not publish fixed or estimated prices here. Please submit a Bulk Enquiry below and our team will share an exact quotation."
        )
        return {
            "reply": reply,
            "intent": "pricing_enquiry",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": {"type": "open_enquiry", "prefill": {}},
        }

    if any(
        kw in text
        for kw in ("certif", "iso", "fssai", "award", "years", "experience", "since", "review", "rating", "testimonial")
    ):
        reply = (
            "અમે અહીં કોઈ અપ્રમાણિત પ્રમાણપત્રો, વ્યવસાયના વર્ષો કે ગ્રાહક સમીક્ષાઓ દર્શાવતા નથી. અધિકૃત બિઝનેસ વિગતો માટે અમારા ભાગીદારોનો સીધો સંપર્ક કરો."
            if lang == "gu"
            else "RETINA RICE only displays verified company details—we do not invent or publish unverified certificates, years in business, or customer reviews. You can contact our partners directly via the Bulk Enquiry form."
        )
        return {
            "reply": reply,
            "intent": "policy_accuracy",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": None,
        }

    # 3. GST & HSN inquiry
    if any(kw in text for kw in ("gst", "hsn", "tax", "જીએસટી")):
        gst_num = business.get("gst_number", "Pending update / CA confirmation")
        gst_note = (
            business.get("gst_note_gu")
            if lang == "gu"
            else business.get("gst_note_en")
        ) or "GST rate and HSN code depend on packing and are pending CA confirmation."
        reply = (
            f"GST નંબર: {gst_num}\nનોંધ: {gst_note}"
            if lang == "gu"
            else f"GST Number: {gst_num}\nNote: {gst_note}"
        )
        return {
            "reply": reply,
            "intent": "gst_hsn",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": None,
        }

    # 4. Owners / Address / Hours / Contact
    if any(kw in text for kw in ("owner", "partner", "who", "address", "location", "hour", "time", "contact", "phone", "whatsapp", "માલિક", "ભાગીદાર", "સરનામું", "સમય")):
        owner_names = ", ".join(o.get("full_name", "") for o in owners if o.get("full_name"))
        addr = business.get("address_gu" if lang == "gu" else "address_en", "To be updated")
        hours = business.get("business_hours_gu" if lang == "gu" else "business_hours_en", "To be updated")
        if lang == "gu":
            reply = f"RETINA RICE ના ભાગીદારો: {owner_names}.\nસરનામું: {addr}\nસમય: {hours}"
        else:
            reply = f"RETINA RICE Partners: {owner_names}.\nAddress: {addr}\nBusiness Hours: {hours}"
        return {
            "reply": reply,
            "intent": "business_info",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": None,
        }

    # 5. Specific product match
    matched_product = _match_specific_product(text, products)
    if matched_product:
        p_name = matched_product.get("name_gu" if lang == "gu" else "name_en", matched_product.get("variety"))
        p_grade = matched_product.get("grade", "")
        p_sizes = ", ".join(f"{s} kg" for s in matched_product.get("bag_sizes_kg", [25, 26, 30, 50]))
        p_desc = matched_product.get("description_gu" if lang == "gu" else "description_en", "")
        reply = (
            f"{p_name}\nગ્રેડ: {p_grade}\nઉપલબ્ધ બેગ સાઇઝ: {p_sizes}\n{p_desc}"
            if lang == "gu"
            else f"{p_name}\nGrade: {p_grade}\nAvailable bag sizes: {p_sizes}\n{p_desc}"
        )
        return {
            "reply": reply,
            "intent": "product_detail",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": {
                "type": "prefill_enquiry",
                "prefill": {
                    "productId": matched_product.get("id"),
                    "commodityLabel": matched_product.get("name_en"),
                    "gradeRequested": p_grade,
                },
            },
        }

    # 6. Category catalog listing (rice, wheat, pulses, flour)
    for cat, keywords in [
        ("rice", ("rice", "basmati", "kolam", "sona", "parmal", "jeera", "ચોખા", "બાસમતી")),
        ("wheat", ("wheat", "sharbati", "lokwan", "ઘઉં")),
        ("pulses", ("pulse", "dal", "toor", "moong", "chana", "કઠોળ", "દાળ")),
        ("flour", ("flour", "atta", "besan", "લોટ", "બેસન")),
    ]:
        if any(kw in text for kw in keywords):
            summary = _format_products_summary(products, lang, category=cat)
            header = (
                f"RETINA RICE ({cat}) જથ્થાબંધ ઉત્પાદનો:\n"
                if lang == "gu"
                else f"RETINA RICE {cat.title()} Wholesale Range:\n"
            )
            return {
                "reply": header + summary,
                "intent": f"catalog_{cat}",
                "language": lang,
                "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
                "action": None,
            }

    # 7. Bag sizes question
    if any(kw in text for kw in ("bag size", "packing", "pack", "25", "26", "30", "50", "બેગ", "પેકિંગ")):
        reply = (
            "અમારા જથ્થાબંધ ઉત્પાદનો સામાન્ય રીતે 25 કિલો, 26 કિલો, 30 કિલો અને 50 કિલોની બેગમાં ઉપલબ્ધ છે (દરેક જાત મુજબ)."
            if lang == "gu"
            else "RETINA RICE supplies wholesale bags in standard 25 kg, 26 kg, 30 kg, and 50 kg packs depending on the variety. You can also enquire in kg, quintals, or tons."
        )
        return {
            "reply": reply,
            "intent": "bag_sizes",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": None,
        }

    # 8. Bulk enquiry trigger
    if any(kw in text for kw in ("enquiry", "inquiry", "order", "buy", "bulk", "પૂછપરછ", "ઓર્ડર")):
        reply = (
            "તમે નીચે આપેલ 'Send Bulk Enquiry' બટન દબાવીને જથ્થાબંધ પૂછપરછ મોકલી શકો છો—તમારી વિગતો તરત જ અમારા ડેટાબેઝમાં નોંધાઈ જશે."
            if lang == "gu"
            else "I have opened the Bulk Enquiry shortcut for you below. Enter your variety, bag size, and quantity in bags, kg, quintals, or tons to submit directly."
        )
        return {
            "reply": reply,
            "intent": "bulk_enquiry",
            "language": lang,
            "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
            "action": {"type": "open_enquiry", "prefill": {}},
        }

    # 9. Default helpful overview
    catalog_preview = _format_products_summary(products, lang) if products else ""
    if lang == "gu":
        reply = (
            "નમસ્તે! હું RETINA RICE સહાયક છું. હું તમને જથ્થાબંધ ચોખા, ઘઉં, કઠોળ, લોટ, બેગ સાઇઝ (25/26/30/50 કિલો) અને વજન ગણતરીમાં મદદ કરી શકું છું."
            + (f"\n\nમુખ્ય ઉત્પાદનો:\n{catalog_preview}" if catalog_preview else "")
        )
    else:
        reply = (
            "Namaste! I am the RETINA RICE wholesale assistant. Ask me about our rice varieties, wheat, pulses, flour, 25/26/30/50 kg bag sizes, bag-to-ton conversions, or how to submit a bulk enquiry."
            + (f"\n\nAvailable wholesale range:\n{catalog_preview}" if catalog_preview else "")
        )

    return {
        "reply": reply,
        "intent": "general_help",
        "language": lang,
        "suggestions": SUGGESTIONS_GU if lang == "gu" else SUGGESTIONS_EN,
        "action": None,
    }


async def generate_chat_reply(
    message: str,
    requested_language: str = "en",
    context: dict[str, Any] | None = None,
    config: AIConfig | None = None,
) -> dict[str, Any]:
    """Use rule-based grounded engine by default, with optional OpenAI-compatible LLM enhancement."""
    cfg = config or AIConfig()
    baseline = generate_rule_based_reply(message, requested_language, context)

    # Always return deterministic math/policy/enquiry responses directly for accuracy
    if baseline["intent"] in ("unit_conversion", "pricing_enquiry", "policy_accuracy", "gst_hsn") or not cfg.llm_api_key:
        return baseline

    system_prompt = (
        "You are the official wholesale assistant for RETINA RICE (wholesale rice, wheat, pulses, and flour). "
        "Owners: Patel Alpeshkumar Prahaladbhai, Patel Manishkumar Prahaladbhai, Patel Mukeshkumar Revabhai. "
        "STRICT RULES: Never invent prices, certificates, years in business, or customer reviews. "
        "If asked for GST rate or HSN code, say they depend on packing and are pending CA confirmation. "
        f"Respond concisely in {'Gujarati' if baseline['language'] == 'gu' else 'English'} using only the provided context: {context}"
    )

    try:
        async with httpx.AsyncClient(timeout=cfg.llm_timeout_seconds) as client:
            res = await client.post(
                cfg.llm_api_url,
                headers={"Authorization": f"Bearer {cfg.llm_api_key}"},
                json={
                    "model": cfg.llm_model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": message},
                    ],
                    "temperature": 0.2,
                    "max_tokens": 280,
                },
            )
            res.raise_for_status()
            data = res.json()
            content = data["choices"][0]["message"]["content"].strip()
            if content:
                baseline["reply"] = content
                baseline["source"] = "llm"
                return baseline
    except Exception:
        # Graceful fallback to deterministic grounded engine
        pass

    baseline["source"] = "grounded_engine"
    return baseline

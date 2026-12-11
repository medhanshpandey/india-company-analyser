"""Industry taxonomy used across the site.

Sector -> industries. Each industry also maps to the RBI grouping used for the
official sector benchmarks ("manufacturing", "it", "services") or "financial"
(banks/NBFCs/insurers, where working-capital analysis does not apply).
"""

TAXONOMY = {
    "Information Technology": {
        "IT Services": "it",
    },
    "Financials": {
        "Banks": "financial",
        "NBFC & Housing Finance": "financial",
        "Insurance": "financial",
        "Capital Markets": "financial",
    },
    "Consumer Staples": {
        "FMCG - Personal & Household": "manufacturing",
        "Food & Beverages": "manufacturing",
        "Tobacco": "manufacturing",
    },
    "Consumer Discretionary": {
        "Automobiles": "manufacturing",
        "Auto Components": "manufacturing",
        "Consumer Durables": "manufacturing",
        "Jewellery & Watches": "manufacturing",
        "Textiles & Apparel": "manufacturing",
        "Retail & E-commerce": "services",
        "Restaurants": "services",
        "Hotels & Travel": "services",
        "Media & Entertainment": "services",
    },
    "Materials": {
        "Paints": "manufacturing",
        "Chemicals": "manufacturing",
        "Agrochemicals & Fertilisers": "manufacturing",
        "Cement": "manufacturing",
        "Metals & Mining": "manufacturing",
        "Paper & Packaging": "manufacturing",
    },
    "Healthcare": {
        "Pharmaceuticals": "manufacturing",
        "Hospitals & Diagnostics": "services",
    },
    "Industrials": {
        "Capital Goods & Engineering": "manufacturing",
        "Defence & Aerospace": "manufacturing",
        "Electrical Equipment & Cables": "manufacturing",
        "Construction & Infrastructure": "services",
        "Logistics & Ports": "services",
        "Airlines": "services",
    },
    "Energy & Utilities": {
        "Oil & Gas": "manufacturing",
        "Power": "services",
    },
    "Telecom": {
        "Telecom Services": "services",
    },
    "Real Estate": {
        "Real Estate": "services",
    },
    "Diversified": {
        "Conglomerates": "manufacturing",
    },
}

INDUSTRY_TO_SECTOR = {ind: sec for sec, inds in TAXONOMY.items() for ind in inds}
INDUSTRY_TO_GROUP = {ind: g for inds in TAXONOMY.values() for ind, g in inds.items()}

# Keyword rules for mapping free-text industry labels (e.g. from Wikidata) onto
# the taxonomy. Checked in order; first match wins.
KEYWORD_RULES = [
    (("bank",), "Banks"),
    (("insurance", "reinsurance"), "Insurance"),
    (("asset management", "stock exchange", "brokerage", "investment banking", "depositor"), "Capital Markets"),
    (("financial services", "finance", "lending", "mortgage", "credit", "microfinance", "nbfc"), "NBFC & Housing Finance"),
    (("information technology", "software", "it service", "consulting", "outsourcing", "computer"), "IT Services"),
    (("pharma", "drug", "medic", "biotech", "vaccine"), "Pharmaceuticals"),
    (("hospital", "health care", "healthcare", "diagnostic", "pathology"), "Hospitals & Diagnostics"),
    (("tobacco", "cigarette"), "Tobacco"),
    (("food", "beverage", "dairy", "brew", "spirit", "distill", "tea", "coffee", "sugar", "confection", "snack"), "Food & Beverages"),
    (("fast-moving", "consumer goods", "personal care", "cosmetic", "household"), "FMCG - Personal & Household"),
    (("tyre", "tire", "auto part", "automotive part", "auto component", "battery", "forging", "bearing"), "Auto Components"),
    (("automotive", "automobile", "motor vehicle", "motorcycle", "tractor", "truck", "car "), "Automobiles"),
    (("jewel", "watch", "gold"), "Jewellery & Watches"),
    (("textile", "apparel", "clothing", "garment", "fashion", "footwear", "yarn", "cotton"), "Textiles & Apparel"),
    (("retail", "e-commerce", "supermarket", "online shop", "marketplace", "food delivery"), "Retail & E-commerce"),
    (("restaurant", "fast food", "quick service"), "Restaurants"),
    (("hotel", "hospitality", "travel", "tourism", "railway catering"), "Hotels & Travel"),
    (("media", "entertainment", "television", "broadcast", "film", "cinema", "music", "gaming", "publishing", "newspaper"), "Media & Entertainment"),
    (("paint", "coating"), "Paints"),
    (("fertili", "agrochemical", "pesticide", "crop protection"), "Agrochemicals & Fertilisers"),
    (("chemical", "specialty", "adhesive", "fluor"), "Chemicals"),
    (("cement",), "Cement"),
    (("steel", "metal", "mining", "aluminium", "aluminum", "zinc", "copper", "iron ore", "coal"), "Metals & Mining"),
    (("paper", "packaging"), "Paper & Packaging"),
    (("defence", "defense", "aerospace", "shipbuilding", "military"), "Defence & Aerospace"),
    (("cable", "wire", "electrical equipment", "transformer", "switchgear", "solar module", "wind turbine"), "Electrical Equipment & Cables"),
    (("appliance", "consumer electronics", "air condition", "durable", "electronics manufacturing", "ceramic", "tile"), "Consumer Durables"),
    (("engineering", "machinery", "industrial", "capital goods", "heavy"), "Capital Goods & Engineering"),
    (("construction", "infrastructure", "road", "engineering procurement", "epc", "airport operator"), "Construction & Infrastructure"),
    (("logistics", "port", "shipping", "courier", "freight", "container", "railway"), "Logistics & Ports"),
    (("airline", "aviation"), "Airlines"),
    (("petroleum", "oil", "natural gas", "gas distribution", "refin", "lubricant"), "Oil & Gas"),
    (("electric power", "electricity", "power generation", "renewable", "utility", "utilities", "hydro"), "Power"),
    (("telecom", "telecommunication", "mobile network", "broadband", "tower"), "Telecom Services"),
    (("real estate", "property", "realty", "housing development"), "Real Estate"),
    (("conglomerate",), "Conglomerates"),
]


def classify(labels):
    """Map an iterable of free-text industry labels to a taxonomy industry."""
    text = " | ".join(l.lower() for l in labels if l)
    if not text:
        return None
    for keys, industry in KEYWORD_RULES:
        if any(k in text for k in keys):
            return industry
    return None


def taxonomy_json():
    return {
        "sectors": [
            {"sector": sec, "industries": [{"industry": ind, "group": g} for ind, g in inds.items()]}
            for sec, inds in TAXONOMY.items()
        ]
    }

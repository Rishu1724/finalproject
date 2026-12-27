from __future__ import annotations

import re

MONTH_NAME_PATTERN = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DATE_PATTERN = re.compile(
    rf"(?<!\d)(?:\d{{1,2}}[./-]\d{{1,2}}[./-]\d{{2,4}}|\d{{4}}[./-]\d{{1,2}}[./-]\d{{1,2}}|\d{{1,2}}[\s./-]+{MONTH_NAME_PATTERN}[\s./-]+\d{{2,4}}|{MONTH_NAME_PATTERN}[\s./-]+\d{{2,4}}|\d{{1,2}}[./-]\d{{4}})(?!\d)",
    re.IGNORECASE,
)
FSSAI_LIC_PATTERN = re.compile(r"(?<!\d)\d{14}(?!\d)")
FIELD_LABEL_PATTERN = re.compile(
    r"\b(?:"
    r"product\s*name|brand|net[\W_]*(?:weight|quantity|contents?)|"
    r"mrp|m\.?r\.?p\.?|pkd|packed(?:\s*(?:on|date))?|"
    r"mfg|mfd|manufactured(?:\s*(?:on|date|by))?|"
    r"date\s*of\s*(?:packing|manufacture)|use\s*by|best\s*before|"
    r"best\s*by|expiry|expiration|exp\.?|lot(?:\s*(?:no|number))?|"
    r"batch(?:\s*(?:no|number))?|machine\s*code|ingredients?|"
    r"marketed\s*by|fssai|lic(?:\s*no\.?)?"
    r")\b",
    re.IGNORECASE,
)
EXPIRY_FIELD_LABEL_PATTERN = re.compile(
    r"\b(?:use\s*by|best\s*before|best\s*by|expiry|expiration|exp\.?)\b",
    re.IGNORECASE,
)
PRICE_PATTERN = re.compile(
    r"(?<!\d)(?:(?:₹|rs\.?|inr)\s*)?(?:\d{2,6}(?:[.,]\d{1,2})?|\d{1,6}[.,]\d{1,2})(?!\d)",
    re.IGNORECASE,
)
UNIT_PRICE_PATTERN = re.compile(
    r"(?<!\w)(?:₹\s*)?\d{1,6}(?:[.,]\d{1,2})?\s*/\s*(?:kg|g|l|ml)\b",
    re.IGNORECASE,
)
CODE_PATTERN = re.compile(r"\b[A-Z0-9][A-Z0-9/-]{2,}\b", re.IGNORECASE)


def _values_near_label(
    lines: list[str],
    label_pattern: re.Pattern[str],
    include_preceding: bool = False,
) -> list[str]:
    for index, line in enumerate(lines):
        match = label_pattern.search(line)
        if not match:
            continue

        values: list[str] = []
        inline_value = line[match.end() :].strip(" \t:;,.—-")
        next_label = FIELD_LABEL_PATTERN.search(inline_value)
        if next_label:
            inline_value = inline_value[: next_label.start()].strip(" \t:;,.—-")
        if inline_value:
            values.append(inline_value)
        if include_preceding:
            for candidate in reversed(lines[max(0, index - 2) : index]):
                candidate = candidate.strip()
                if candidate and not FIELD_LABEL_PATTERN.search(candidate):
                    values.append(candidate)
        for candidate in lines[index + 1 : index + 4]:
            candidate = candidate.strip()
            if not candidate:
                continue
            if FIELD_LABEL_PATTERN.search(candidate):
                break
            values.append(candidate)
        return values
    return []


def _span_distance(first: tuple[int, int], second: tuple[int, int]) -> int:
    return max(0, first[0] - second[1], second[0] - first[1])


def _expiry_date_near_label(lines: list[str]) -> str | None:
    candidates: list[str] = []
    for index, line in enumerate(lines):
        label = EXPIRY_FIELD_LABEL_PATTERN.search(line)
        if not label:
            continue

        dates = list(DATE_PATTERN.finditer(line))
        if dates:
            nearest = min(
                dates,
                key=lambda match: _span_distance(label.span(), match.span()),
            )
            if _span_distance(label.span(), nearest.span()) <= 80:
                candidates.append(nearest.group(0))
                continue

        adjacent_dates: list[re.Match[str]] = []
        for neighbor_index in (index - 1, index + 1):
            if not 0 <= neighbor_index < len(lines):
                continue
            neighbor = lines[neighbor_index]
            if FIELD_LABEL_PATTERN.search(neighbor):
                continue
            matches = list(DATE_PATTERN.finditer(neighbor))
            if matches:
                adjacent_dates.append(
                    matches[-1] if neighbor_index < index else matches[0]
                )
        if len(adjacent_dates) == 1:
            candidates.append(adjacent_dates[0].group(0))

    unique_candidates = list(dict.fromkeys(candidates))
    return unique_candidates[0] if len(unique_candidates) == 1 else None


def _first_matching_value(
    values: list[str],
    pattern: re.Pattern[str],
    full_match: bool = False,
) -> str | None:
    for value in values:
        match = pattern.fullmatch(value) if full_match else pattern.search(value)
        if match:
            return match.group(0).strip()
    return None


def extract_label_fields(
    ocr_text: str,
    expiry_date: str | None = None,
) -> list[dict[str, str]]:
    lines = [line.strip() for line in ocr_text.splitlines() if line.strip()]
    fields: list[dict[str, str]] = []

    def add(name: str, value: str | None) -> None:
        if value:
            fields.append(
                {
                    "name": name,
                    "value": value,
                    "status": "candidate",
                    "rule_id": "ocr-extraction",
                }
            )

    product_name = _first_matching_value(
        _values_near_label(lines, re.compile(r"\b(?:product\s*name|brand)\b", re.I)),
        re.compile(r".+"),
        full_match=True,
    )
    add("Product name / brand", product_name)

    net_quantity = _values_near_label(
        lines,
        re.compile(r"\bnet[\W_]*(?:weight|quantity|contents?)\b", re.I),
    )
    add("Net weight / quantity (OCR)", net_quantity[0] if net_quantity else None)

    mrp_values = _values_near_label(lines, re.compile(r"\bmrp\b|\bm\.?r\.?p\.?\b", re.I))
    add("MRP (OCR)", _first_matching_value(mrp_values, PRICE_PATTERN))

    unit_price = _first_matching_value(lines, UNIT_PRICE_PATTERN)
    add("Unit price (OCR)", unit_price)

    packed_date_values = _values_near_label(
        lines,
        re.compile(r"\b(?:pkd|packed(?:\s*(?:on|date))?|date\s*of\s*packing)\b", re.I),
    )
    add("Packed date (OCR)", _first_matching_value(packed_date_values, DATE_PATTERN))

    manufacturing_date_values = _values_near_label(
        lines,
        re.compile(
            r"\b(?:mfg|mfd|manufactured(?:\s*(?:on|date))?|date\s*of\s*manufacture)\b",
            re.I,
        ),
    )
    add(
        "Manufacturing date (OCR)",
        _first_matching_value(manufacturing_date_values, DATE_PATTERN),
    )

    if expiry_date:
        add("Use-by / expiry date (OCR)", expiry_date)
    else:
        add("Use-by / expiry date (OCR)", _expiry_date_near_label(lines))

    lot_values = _values_near_label(
        lines,
        re.compile(r"\b(?:lot|batch)(?:\s*(?:no|number))?\b", re.I),
        include_preceding=True,
    )
    lot_value = next(
        (
            match.group(0)
            for value in lot_values
            if not DATE_PATTERN.fullmatch(value)
            for match in [CODE_PATTERN.search(value)]
            if match
        ),
        None,
    )
    add("Lot / batch number (OCR)", lot_value)

    machine_code_values = _values_near_label(
        lines,
        re.compile(r"\bmachine\s*code\b", re.I),
    )
    add("Machine code (OCR)", machine_code_values[0] if machine_code_values else None)

    for label, name in (
        (re.compile(r"\b(?:manufactured|marketed)\s*by\b", re.I), "Manufacturer / marketer (OCR)"),
    ):
        company_values = _values_near_label(lines, label)
        add(name, company_values[0] if company_values else None)

    ingredients_values = _values_near_label(lines, re.compile(r"\bingredients?\b", re.I))
    add("Ingredients (OCR)", ingredients_values[0] if ingredients_values else None)

    fssai_values = _values_near_label(lines, re.compile(r"\bfssai\b|\blic(?:\s*no\.?)?\b", re.I))
    fssai_number = _first_matching_value(fssai_values, FSSAI_LIC_PATTERN)
    if not fssai_number and re.search(r"\bfssai\b|\blic\b", ocr_text, re.I):
        fssai_number = _first_matching_value(lines, FSSAI_LIC_PATTERN)
    add("FSSAI license no. (OCR)", fssai_number)
    return fields

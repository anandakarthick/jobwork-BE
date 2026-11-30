"""
Structured price rows from a price-list PDF — local, free, any brand.

Nothing here knows a product or a brand. A row is found by the page's own layout:
  * a CODE is a token shaped like a catalogue number (letters + digits, long enough);
  * a PRICE is a number standing under a price column heading of the same page
    (MRP / L.P. / Price / Rs / currency sign), on the code's row, right of the code
    and before the next code of that row.
A code with no such number is not guessed: it is only counted as "unpriced".
The rows are checked against the PDF a second time, with another PDF reader, by
the app (modules/price-list/price-data.service.ts).

Usage:  py -3 price_rows.py <input.pdf> <output.json>
Output: {"pages": N, "codes": N, "unpriced": N, "rows": [
          {"page","code","price","others":[...],"description"} ]}
        and the same summary without rows on stdout.
"""
import json
import re
import sys

import fitz  # PyMuPDF

CODE = re.compile(r"^(?=(?:.*\d){2})[A-Z0-9][A-Z0-9\-./+]{4,29}$")
NUMBER = re.compile(r"^(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?(?:/-)?$")
PRICE_HEAD = re.compile(
    r"^\(?(?:m\.?r\.?p\.?|l\.?p\.?|price|prices|list\s*price|rs\.?|inr|₹|`)\)?"
    r"(?:[\s/(]*(?:₹|`|rs\.?|inr|per|unit)?\)?)*$",
    re.I,
)
# Words that only qualify a price heading ("per unit", "each").
NEUTRAL = re.compile(r"^[(\[]*(?:per|unit|each|list|price|pc|piece|set)[.)\]/]*$", re.I)
HEAD_REACH = 34.0   # how far (pt) a price may stand from its heading's centre
ROW_SLACK = 4.5     # rows of one table line may be printed a few points apart
CODE_SLACK = 7.5   # ... and a neighbouring code of the same line a little more


def mid(w):
    return (w[0] + w[2]) / 2


def mid_y(w):
    return (w[1] + w[3]) / 2


def is_code(t):
    if not CODE.match(t) or NUMBER.match(t):
        return False
    letters = sum(c.isalpha() for c in t)
    digits = sum(c.isdigit() for c in t)
    # Ranges ("100-250"), dates and ratios are not codes; a code carries a letter,
    # or is one long solid digit block.
    if letters == 0:
        return t.isdigit() and len(t) >= 8
    return digits >= 2 and len(t) >= 5


def number(t):
    return float(t.replace(",", "").replace("/-", ""))


def page_title(page):
    """The page's largest text (its section heading), for the description."""
    best, size = "", 0.0
    for b in page.get_text("dict")["blocks"]:
        for line in b.get("lines", []):
            text = " ".join(s["text"].strip() for s in line["spans"]).strip()
            top = max((s["size"] for s in line["spans"]), default=0)
            if len(text) > 3 and re.search(r"[A-Za-z]{3}", text) and top > size:
                best, size = text, top
    return best[:120]


def rows_of_page(page):
    words = [w for w in page.get_text("words") if w[4].strip()]
    codes = [w for w in words if is_code(w[4])]
    if not codes:
        return [], 0
    heads = [w for w in words if PRICE_HEAD.match(w[4])]
    numbers = [w for w in words if NUMBER.match(w[4])]
    title = page_title(page)
    out, unpriced = [], 0
    for c in codes:
        cy = mid_y(c)
        same_row = [w for w in words if abs(mid_y(w) - cy) <= ROW_SLACK]
        # A code further right ends this code's reach, even printed a little lower or higher.
        next_code = min((w[0] for w in codes if w[0] > c[2] and abs(mid_y(w) - cy) <= CODE_SLACK), default=1e9)
        found = []
        for n in numbers:
            if n[0] < c[2] - 1 or n[0] >= next_code or abs(mid_y(n) - cy) > ROW_SLACK:
                continue
            above = [h for h in heads if mid_y(h) < cy and abs(mid(h) - mid(n)) <= HEAD_REACH]
            if not above:
                continue
            # The heading that governs the number is the closest one above it, and the
            # number must belong to it: a neighbouring column's heading standing nearer
            # (e.g. the packing quantity) means the number is not a price.
            head = max(above, key=mid_y)
            reach = abs(mid(head) - mid(n))
            band = [w for w in words if abs(mid_y(w) - mid_y(head)) <= 13 and w is not head
                    and not PRICE_HEAD.match(w[4]) and not NEUTRAL.match(w[4])
                    and re.search(r"[A-Za-z]{2}", w[4]) and not is_code(w[4])]
            if any(abs(mid(w) - mid(n)) < reach - 3 for w in band):
                continue
            found.append((abs(mid_y(n) - cy), abs(mid(head) - mid(n)), n))
        # One number per table column: of two lines inside the slack keep the closer.
        cols = []
        for f in sorted(found, key=lambda f: (f[0], f[1])):
            if all(abs(mid(f[2]) - mid(k[2])) > 12 for k in cols):
                cols.append(f)
        prices = [number(f[2][4]) for f in sorted(cols, key=lambda f: f[1])]
        prices = [p for p in prices if p > 0]
        if not prices:
            unpriced += 1
            continue
        prev_code = max((w[2] for w in codes if w[2] < c[0] and abs(mid_y(w) - cy) <= ROW_SLACK), default=-1)
        left = [w for w in sorted(same_row, key=lambda w: w[0]) if prev_code < w[0] < c[0]]
        text = " ".join(w[4] for w in left)
        out.append({
            "code": c[4].strip(".,"),
            "price": prices[0],
            "others": prices[1:],
            "description": f"{title} | {text}".strip(" |")[:400],
        })
    return out, unpriced


def main():
    src, dst = sys.argv[1], sys.argv[2]
    doc = fitz.open(src)
    rows, unpriced = [], 0
    for i, page in enumerate(doc):
        found, missed = rows_of_page(page)
        for r in found:
            r["page"] = i + 1
        rows += found
        unpriced += missed
    result = {"pages": doc.page_count, "codes": len(rows) + unpriced, "unpriced": unpriced, "rows": rows}
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False)
    print(json.dumps({k: v for k, v in result.items() if k != "rows"} | {"rows": len(rows)}))


if __name__ == "__main__":
    main()

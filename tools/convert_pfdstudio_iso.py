#!/usr/bin/env python3
"""Convert PFD Studio's CC BY-SA ISO 10628-2 symbol data to PID_SYMBOLS.

Only the upstream symbol data is used (not the GPL-licensed PFD Studio app).
The output remains a separately licensed CC BY-SA symbol collection.
"""
from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "pfd-studio" / "iso-symbols.js"
COMMIT_FILE = ROOT / "assets" / "pfd-studio" / "source-commit.txt"
OUTPUT = ROOT / "js" / "iso10628-symbols.js"
REPOSITORY = "https://github.com/VThielens/pfd-studio"
SVG_NS = "http://www.w3.org/2000/svg"
ALLOWED_TAGS = {"svg", "g", "path", "circle", "use", "text", "tspan", "rect", "ellipse", "marker", "pattern", "defs"}
ALLOWED_ATTRS = {
    "id", "transform", "style", "d", "cx", "cy", "r", "x", "y", "width", "height", "rx", "ry",
    "href", "space", "patternTransform", "patternUnits", "markerWidth", "markerHeight", "refX", "refY", "orient",
}
DIRECTION = {"u": "N", "r": "E", "d": "S", "l": "W"}


def check_fragment(markup: str, label: str) -> None:
    root = ET.fromstring(f'<svg xmlns="{SVG_NS}">{markup}</svg>')
    for node in root.iter():
        tag = node.tag.rsplit("}", 1)[-1]
        if tag not in ALLOWED_TAGS:
            raise ValueError(f"{label}: unsupported SVG element <{tag}>")
        for raw_name, value in node.attrib.items():
            attr = raw_name.rsplit("}", 1)[-1]
            if attr not in ALLOWED_ATTRS or attr.lower().startswith("on"):
                raise ValueError(f"{label}: unsupported SVG attribute {attr!r}")
            low = value.lower()
            if "javascript:" in low or "http://" in low or "https://" in low or "expression(" in low:
                raise ValueError(f"{label}: unsafe external/script value in {attr!r}")
            if attr == "href" and not value.startswith("#"):
                raise ValueError(f"{label}: only local SVG href references are allowed")
            if attr == "style":
                for target in re.findall(r"url\(([^)]+)\)", value):
                    target = target.strip().strip("\"'")
                    if not target.startswith("#"):
                        raise ValueError(f"{label}: only local SVG style references are allowed")


def category_for(group_num: int) -> str:
    if group_num <= 20:
        return "ISO Equipment"
    if group_num <= 23:
        return "ISO Valves"
    if group_num <= 25:
        return "ISO Piping & Fittings"
    return "ISO Internals & Components"


def convert(data: dict, commit: str) -> tuple[list[dict], str, list[dict]]:
    group_by_num = {int(group["num"]): group for group in data["groups"]}
    symbols: list[dict] = []
    seen_ids: set[str] = set()
    for record in data["symbols"]:
        symbol_id = str(record["id"])
        reg = str(record["reg"])
        width, height = float(record["w"]), float(record["h"])
        group_num = int(record["group"])
        group = group_by_num.get(group_num)
        if group is None:
            raise ValueError(f"{symbol_id}: unknown ISO group {group_num}")
        svg = str(record["svg"])
        check_fragment(svg, symbol_id)
        ports = []
        for index, item in enumerate(record.get("ports", [])):
            if len(item) < 2:
                raise ValueError(f"{symbol_id}: malformed port {item!r}")
            x, y = float(item[0]), float(item[1])
            direction_code = item[2] if len(item) > 2 else None
            direction = DIRECTION.get(direction_code)
            if direction is None:
                # The source occasionally omits a direction; choose nearest edge.
                distances = [(x, "W"), (width - x, "E"), (y, "N"), (height - y, "S")]
                direction = min(distances, key=lambda p: p[0])[1]
            if not (0 <= x <= width and 0 <= y <= height):
                raise ValueError(f"{symbol_id}: port is outside symbol bounds")
            ports.append({"id": f"port-{index + 1}", "x": round(x, 4), "y": round(y, 4), "dir": direction})
        app_id = "iso10628-" + re.sub(r"[^a-z0-9]+", "-", symbol_id.lower()).strip("-")
        if app_id in seen_ids:
            raise ValueError(f"Duplicate converted symbol id {app_id}")
        seen_ids.add(app_id)
        english_name = record.get("names", {}).get("en") or reg
        symbols.append({
            "id": app_id,
            "name": english_name,
            "category": category_for(group_num),
            "tagPrefix": record.get("prefix", ""),
            "w": width,
            "h": height,
            "standard": "ISO 10628-2:2012 (CC BY-SA 4.0 symbol data)",
            "desc": f"ISO registration {reg}; group {group_num}: {group['names']['en']}. Verify against the standard before contractual use.",
            "ports": ports,
            "svg": svg,
            "reg": reg,
            "isoGroup": group_num,
            "sourceRepository": REPOSITORY,
            "sourceCommit": commit,
        })

    defs = str(data.get("defs", ""))
    check_fragment(defs, "shared ISO SVG definitions")
    return symbols, defs, data["groups"]


def main() -> None:
    source_text = SOURCE.read_text(encoding="utf-8")
    marker = "window.PFD_ISO = "
    if marker not in source_text:
        raise ValueError("Pinned source does not contain the expected PFD_ISO data assignment")
    payload = source_text.split(marker, 1)[1].strip()
    if payload.endswith(";"):
        payload = payload[:-1]
    data = json.loads(payload)
    commit = COMMIT_FILE.read_text(encoding="utf-8").strip()
    symbols, defs, groups = convert(data, commit)
    payload_js = json.dumps(symbols, ensure_ascii=False, separators=(",", ":"))
    defs_js = json.dumps(defs, ensure_ascii=False, separators=(",", ":"))
    groups_js = json.dumps(groups, ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_text(
        "/* Generated by tools/convert_pfdstudio_iso.py. Symbols are CC BY-SA 4.0; see assets/pfd-studio/ATTRIBUTION.md. */\n"
        "(function (global) {\n  'use strict';\n"
        "  var imported = " + payload_js + ";\n"
        "  global.PID_ISO_DEFS = " + defs_js + ";\n"
        "  global.PID_ISO_GROUPS = " + groups_js + ";\n"
        "  if (global.PID_SYMBOLS) global.PID_SYMBOLS.SYMBOLS.push.apply(global.PID_SYMBOLS.SYMBOLS, imported);\n"
        "  if (typeof module !== 'undefined' && module.exports) module.exports = imported;\n"
        "})(typeof window !== 'undefined' ? window : globalThis);\n",
        encoding="utf-8",
    )
    print(f"Converted {len(symbols)} ISO 10628-2 symbols from {len(groups)} groups -> {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Conversion failed: {exc}", file=sys.stderr)
        raise

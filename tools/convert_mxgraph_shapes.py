#!/usr/bin/env python3
"""Convert draw.io/mxGraph custom shape libraries to PID_SYMBOLS records.

Input is the mxGraph stencil XML form: <shapes><shape>... Draw.io's shape
instructions are translated to inline SVG, while each <constraint> becomes an
editor port. No external packages are needed.
"""
from __future__ import annotations

import html
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "assets" / "drawio-shapes"
OUTPUT = ROOT / "js" / "legacy-symbols.js"

FILES = {
    "vessels.xml": ("Imported Vessels", "T"),
    "valves.xml": ("Imported Valves", "XV"),
    "pumps.xml": ("Imported Pumps", "P"),
    "heat_exchangers.xml": ("Imported Heat Exchangers", "E"),
    "compressors.xml": ("Imported Compressors", "K"),
    "instruments.xml": ("Imported Instruments", "I"),
}


def number(value: str | None, default: str = "0") -> str:
    """Keep finite XML number syntax readable and safe inside SVG attributes."""
    if value is None:
        return default
    try:
        n = float(value)
    except (ValueError, TypeError):
        return default
    if n.is_integer():
        return str(int(n))
    return format(n, ".8g")


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-") or "shape"


def draw_geometry(container: ET.Element) -> str:
    fragments: list[str] = []
    style = {"stroke": "#111", "stroke-width": "2", "stroke-linejoin": "round", "stroke-miterlimit": "4"}
    style_stack: list[dict[str, str]] = []
    pending: tuple[str, dict[str, str]] | None = None

    def flush(mode: str) -> None:
        nonlocal pending
        if pending is None:
            return
        kind, attrs = pending
        attrs.update(style)
        if mode == "fillstroke":
            attrs["fill"] = "#fff"
        else:
            attrs["fill"] = "none"
        attr_text = " ".join(f'{key}="{html.escape(str(value), quote=True)}"' for key, value in attrs.items())
        fragments.append(f"<{kind} {attr_text}/>")
        pending = None

    for node in container:
        tag = node.tag
        a = node.attrib
        if tag == "path":
            commands: list[str] = []
            for cmd in node:
                if cmd.tag == "move":
                    commands.append(f'M{number(cmd.get("x"))} {number(cmd.get("y"))}')
                elif cmd.tag == "line":
                    commands.append(f'L{number(cmd.get("x"))} {number(cmd.get("y"))}')
                elif cmd.tag == "arc":
                    commands.append(
                        "A{} {} {} {} {} {} {}".format(
                            number(cmd.get("rx")), number(cmd.get("ry")),
                            number(cmd.get("x-axis-rotation")), number(cmd.get("large-arc-flag")),
                            number(cmd.get("sweep-flag")), number(cmd.get("x")), number(cmd.get("y")),
                        )
                    )
                elif cmd.tag == "close":
                    commands.append("Z")
                else:
                    raise ValueError(f"Unsupported path command <{cmd.tag}>")
            pending = ("path", {"d": " ".join(commands)})
        elif tag in ("ellipse", "rect"):
            if tag == "ellipse":
                x, y = float(number(a.get("x"))), float(number(a.get("y")))
                w, h = float(number(a.get("w"))), float(number(a.get("h")))
                # mxGraph uses top-left and full size; SVG ellipses use centers/radii.
                attrs = {"cx": number(str(x + w / 2)), "cy": number(str(y + h / 2)),
                         "rx": number(str(w / 2)), "ry": number(str(h / 2))}
            else:
                attrs = {k: number(a.get(k)) for k in ("x", "y", "w", "h")}
                attrs["width"] = attrs.pop("w"); attrs["height"] = attrs.pop("h")
            pending = (tag, attrs)
        elif tag == "fillstroke":
            flush("fillstroke")
        elif tag == "stroke":
            flush("stroke")
        elif tag == "text":
            text = html.escape(a.get("str", ""), quote=True)
            anchor = {"left": "start", "center": "middle", "right": "end"}.get(a.get("align", "left"), "start")
            valign = a.get("valign", "middle")
            baseline = {"top": "hanging", "middle": "central", "bottom": "auto"}.get(valign, "central")
            attrs = (
                f'x="{number(a.get("x"))}" y="{number(a.get("y"))}" '
                f'text-anchor="{anchor}" dominant-baseline="{baseline}" '
                f'font-family="Arial, sans-serif" font-size="{style.get("font-size", "12")}" '
                f'fill="{style.get("fontcolor", "#111")}"'
            )
            fragments.append(f"<text {attrs}>{text}</text>")
        elif tag == "fontcolor":
            style["fontcolor"] = a.get("color", "#111")
        elif tag == "fontsize":
            style["font-size"] = number(a.get("size"), "12")
        elif tag == "strokewidth":
            style["stroke-width"] = number(a.get("width"), "2")
        elif tag == "linejoin":
            style["stroke-linejoin"] = a.get("join", "round")
        elif tag == "miterlimit":
            style["stroke-miterlimit"] = number(a.get("limit"), "4")
        elif tag == "save":
            style_stack.append(style.copy())
        elif tag == "restore":
            if style_stack:
                style = style_stack.pop()
        else:
            raise ValueError(f"Unsupported shape instruction <{tag}>")
    # Some libraries omit a final explicit stroke/fillstroke after a primitive.
    if pending is not None:
        flush("stroke")
    return "".join(fragments)


def port_direction(name: str, x: float, y: float) -> str:
    name = name.upper()
    if name in {"N", "E", "S", "W"}:
        return name
    # Treat named corner constraints as the nearest outer edge. For non-edge
    # named points (for example 'center'), route away from the shape center.
    distances = [(abs(y), "N"), (abs(1 - x), "E"), (abs(1 - y), "S"), (abs(x), "W")]
    edge_dist, edge_dir = min(distances)
    if edge_dist < 0.08:
        return edge_dir
    dx, dy = x - 0.5, y - 0.5
    if abs(dx) > abs(dy):
        return "E" if dx >= 0 else "W"
    if abs(dy) > 0.001:
        return "S" if dy >= 0 else "N"
    return "E"


def extract_ports(shape: ET.Element, width: float, height: float) -> list[dict[str, object]]:
    ports: list[dict[str, object]] = []
    constraints = shape.find("connections")
    if constraints is not None:
        for index, item in enumerate(constraints.findall("constraint")):
            nx, ny = float(item.get("x", "0.5")), float(item.get("y", "0.5"))
            name = item.get("name") or f"port-{index + 1}"
            ports.append({"id": slug(name), "x": round(nx * width, 3), "y": round(ny * height, 3),
                          "dir": port_direction(name, nx, ny)})
    if not ports:
        # Hairpin/reboiler stencils in the source omitted constraints. Give them
        # conventional inlet/outlet points so they are connectable immediately.
        ports = [
            {"id": "in", "x": 0, "y": round(height / 2, 3), "dir": "W"},
            {"id": "out", "x": width, "y": round(height / 2, 3), "dir": "E"},
        ]
    return ports


def convert_shape(shape: ET.Element, filename: str, category: str, prefix: str) -> dict[str, object]:
    name = shape.get("name", "Imported shape")
    width, height = float(shape.get("w", "80")), float(shape.get("h", "80"))
    parts = []
    for layer in ("background", "foreground"):
        section = shape.find(layer)
        if section is not None:
            parts.append(draw_geometry(section))
    return {
        "id": f"legacy-{Path(filename).stem}-{slug(name)}",
        "name": name,
        "category": category,
        "tagPrefix": prefix,
        "w": width,
        "h": height,
        "standard": "Imported mxGraph stencil (standard not specified)",
        "desc": f"Imported from {filename}; connector positions follow the source stencil constraints.",
        "ports": extract_ports(shape, width, height),
        "svg": "".join(parts),
    }


def main() -> None:
    symbols: list[dict[str, object]] = []
    for filename, (category, prefix) in FILES.items():
        source = SOURCE_DIR / filename
        if not source.exists():
            raise FileNotFoundError(source)
        root = ET.parse(source).getroot()
        if root.tag != "shapes":
            raise ValueError(f"{filename}: expected <shapes> root, found <{root.tag}>")
        for shape in root.findall("shape"):
            symbols.append(convert_shape(shape, filename, category, prefix))
    ids = [symbol["id"] for symbol in symbols]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate imported symbol ids")
    payload = json.dumps(symbols, ensure_ascii=False, separators=(",", ":"))
    OUTPUT.write_text(
        "/* Generated by tools/convert_mxgraph_shapes.py from assets/drawio-shapes/*.xml. Do not edit by hand. */\n"
        "(function (global) {\n  'use strict';\n"
        "  var imported = " + payload + ";\n"
        "  if (global.PID_SYMBOLS) global.PID_SYMBOLS.SYMBOLS.push.apply(global.PID_SYMBOLS.SYMBOLS, imported);\n"
        "  if (typeof module !== 'undefined' && module.exports) module.exports = imported;\n"
        "})(typeof window !== 'undefined' ? window : globalThis);\n",
        encoding="utf-8",
    )
    print(f"Converted {len(symbols)} shapes from {len(FILES)} libraries -> {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Conversion failed: {exc}", file=sys.stderr)
        raise

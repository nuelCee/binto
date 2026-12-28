"""Generate the printable calibration sheet used for photo tracing.

Four ArUco markers (DICT_4X4_50, ids 0-3) sit in the page corners at known
positions. The tracer finds them in a photo, maps the photo back onto the flat
page, and so knows the scale in mm. A 100 mm ruler lets you check the print.

Usage (needs opencv-contrib-python-headless and reportlab):
    python scripts/calibration_sheet.py
Writes static/calibration/binto-calibration-{a4,letter}.pdf (served by the site) and
calibration/sheet-spec.json (read by the tracer).
"""

import json
from pathlib import Path

import cv2
from reportlab.lib.colors import Color, black, white
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

VERSION = 1
MARKER_MM = 25.0  # black square edge, including the marker's own border
EDGE_MM = 12.0  # page edge to marker; most printers can print to ~5 mm
CELLS = 6  # 4x4 data bits + 1 border cell each side
DICTIONARY = "DICT_4X4_50"
# Clockwise from top-left, so the tracer can tell which way up the page is.
MARKER_IDS = {"top_left": 0, "top_right": 1, "bottom_right": 2, "bottom_left": 3}

PAGES = {"a4": (210.0, 297.0, "A4"), "letter": (215.9, 279.4, "US Letter")}

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "calibration"
SITE = ROOT / "static" / "calibration"
GREY = Color(0.55, 0.55, 0.55)
LIGHT = Color(0.75, 0.75, 0.75)

aruco_dict = cv2.aruco.getPredefinedDictionary(getattr(cv2.aruco, DICTIONARY))


def marker_cells(marker_id: int):
    """6x6 grid of booleans, True = black, row 0 at the top."""
    img = cv2.aruco.generateImageMarker(aruco_dict, marker_id, CELLS)
    return [[img[r, c] < 128 for c in range(CELLS)] for r in range(CELLS)]


def marker_origins(w: float, h: float):
    """Top-left corner of each marker, in mm from the page's top-left corner."""
    far_x = w - EDGE_MM - MARKER_MM
    far_y = h - EDGE_MM - MARKER_MM
    return {
        "top_left": (EDGE_MM, EDGE_MM),
        "top_right": (far_x, EDGE_MM),
        "bottom_right": (far_x, far_y),
        "bottom_left": (EDGE_MM, far_y),
    }


def build(key: str):
    w, h, label = PAGES[key]
    path = SITE / f"binto-calibration-{key}.pdf"
    c = canvas.Canvas(str(path), pagesize=(w * mm, h * mm))
    c.setTitle(f"Binto calibration sheet ({label})")
    c.setAuthor("Binto")

    # reportlab's origin is bottom-left; these helpers take top-left mm coordinates.
    def rect(x, y, rw, rh, fill=black):
        c.setFillColor(fill)
        c.rect(x * mm, (h - y - rh) * mm, rw * mm, rh * mm, stroke=0, fill=1)

    def line(x1, y1, x2, y2, width=0.25, color=black):
        c.setStrokeColor(color)
        c.setLineWidth(width * mm)
        c.line(x1 * mm, (h - y1) * mm, x2 * mm, (h - y2) * mm)

    def text(x, y, s, size=8, font="Helvetica", color=black, anchor="start"):
        c.setFillColor(color)
        c.setFont(font, size)
        draw = {"start": c.drawString, "middle": c.drawCentredString, "end": c.drawRightString}[anchor]
        draw(x * mm, (h - y) * mm, s)

    # Markers
    cell = MARKER_MM / CELLS
    spec_markers = {}
    for corner, (ox, oy) in marker_origins(w, h).items():
        mid = MARKER_IDS[corner]
        # One solid square with white cells on top, so no seams appear between black cells.
        rect(ox, oy, MARKER_MM, MARKER_MM)
        for r, row in enumerate(marker_cells(mid)):
            for col, is_black in enumerate(row):
                if not is_black:
                    rect(ox + col * cell, oy + r * cell, cell, cell, white)
        spec_markers[str(mid)] = {
            "corner": corner,
            # Marker corners in OpenCV's order: TL, TR, BR, BL (mm, page top-left origin)
            "corners_mm": [[ox, oy], [ox + MARKER_MM, oy], [ox + MARKER_MM, oy + MARKER_MM], [ox, oy + MARKER_MM]],
        }

    # Tool area: between the marker rows, full width. Corner ticks only, so no
    # printed lines run under the tool and confuse the tracing.
    ax0, ax1 = EDGE_MM, w - EDGE_MM
    ay0, ay1 = EDGE_MM + MARKER_MM + 8, h - EDGE_MM - MARKER_MM - 8
    tick = 6
    for x, y, dx, dy in [(ax0, ay0, 1, 1), (ax1, ay0, -1, 1), (ax1, ay1, -1, -1), (ax0, ay1, 1, -1)]:
        line(x, y, x + dx * tick, y, 0.35, LIGHT)
        line(x, y, x, y + dy * tick, 0.35, LIGHT)
    text(w / 2, ay0 + 5, "Place the tool inside the corner marks", 7, color=LIGHT, anchor="middle")

    # Header, between the top markers
    hx = w / 2
    text(hx, EDGE_MM + 7, "Binto calibration sheet", 13, "Helvetica-Bold", anchor="middle")
    text(hx, EDGE_MM + 13, f"{label} · print at 100% / Actual size (not Fit to page)", 8, anchor="middle")
    text(hx, EDGE_MM + 18, "Keep all four corner squares visible in the photo.", 8, color=GREY, anchor="middle")
    text(hx, EDGE_MM + 22.5, "Shoot from straight above, in even light.", 8, color=GREY, anchor="middle")

    # Footer, between the bottom markers: 100 mm ruler to check the print
    rx0 = w / 2 - 50
    ry = h - EDGE_MM - MARKER_MM + 9
    line(rx0, ry, rx0 + 100, ry, 0.3)
    for i in range(101):
        length = 4 if i % 10 == 0 else 2.5 if i % 5 == 0 else 1.5
        line(rx0 + i, ry, rx0 + i, ry + length, 0.15 if length < 4 else 0.25)
        if i % 10 == 0:
            text(rx0 + i, ry + 7, str(i), 6, anchor="middle")
    text(w / 2, ry - 2.5, "Check with a ruler: this bar is 100 mm, and each corner square is 25 mm.", 7, anchor="middle")
    text(
        w / 2,
        h - EDGE_MM - 1.5,
        f"{DICTIONARY} markers, ids 0-3 clockwise from top-left, {MARKER_MM:g} mm · sheet v{VERSION}",
        5.5,
        color=GREY,
        anchor="middle",
    )

    c.showPage()
    c.save()
    return path, {
        "page_mm": [w, h],
        "markers": spec_markers,
        "tool_area_mm": [[ax0, ay0], [ax1, ay1]],
        # Printed inside the tool area; the tracer ignores edges in this box.
        "hint_text_mm": [[w / 2 - 26, ay0 + 2], [w / 2 + 26, ay0 + 6.5]],
        "ruler_mm": {"start": [rx0, ry], "length": 100},
    }


def main():
    OUT.mkdir(exist_ok=True)
    spec = {
        "version": VERSION,
        "dictionary": DICTIONARY,
        "marker_mm": MARKER_MM,
        "sheets": {},
    }
    for key in PAGES:
        path, sheet = build(key)
        spec["sheets"][key] = sheet
        print("wrote", path.relative_to(OUT.parent))
    (OUT / "sheet-spec.json").write_text(json.dumps(spec, indent=2) + "\n")
    print("wrote calibration/sheet-spec.json")


if __name__ == "__main__":
    main()

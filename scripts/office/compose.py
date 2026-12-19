#!/usr/bin/env python3
"""Controlled LibreOffice UNO document composer for Lume.

Usage: compose.py <spec.json> <output-file>

Only the documented declarative schema is interpreted; no user supplied
Python, Basic or shell code is executed. The script runs inside the Office
plugin's Ubuntu/PRoot environment and talks to a private, headless
LibreOffice instance through a loopback UNO socket.
"""

import base64
import json
import os
import re
import signal
import subprocess
import sys
import time
import traceback

import uno

SOFFICE = "/usr/lib/libreoffice/program/soffice"
PARAGRAPH_BREAK = 0
LINE_BREAK = 1


def P(name, value):
    p = uno.createUnoStruct("com.sun.star.beans.PropertyValue")
    p.Name = name
    p.Value = value
    return p


def E(type_name, value):
    return uno.Enum(type_name, value)


def color(value):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value & 0xFFFFFF
    s = str(value).strip()
    named = {
        "black": "000000",
        "white": "FFFFFF",
        "red": "FF0000",
        "green": "008000",
        "blue": "0000FF",
        "yellow": "FFFF00",
        "orange": "FFA500",
        "purple": "800080",
        "gray": "808080",
        "grey": "808080",
    }
    if s.lower() in named:
        s = named[s.lower()]
    if s.startswith("#"):
        s = s[1:]
    elif s.lower().startswith("0x"):
        s = s[2:]
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6 or not re.fullmatch(r"[0-9a-fA-F]{6}", s):
        return None
    return int(s, 16)


def cm_to_mm100(value, default=0.0):
    try:
        return int(round(float(value) * 1000))
    except (TypeError, ValueError):
        return int(round(float(default) * 1000))


def as_runs(value, fallback=None):
    if isinstance(value, list):
        return value
    if value is None:
        value = fallback
    if value is None:
        return []
    if isinstance(value, str):
        return [{"text": value}]
    if isinstance(value, dict):
        if isinstance(value.get("runs"), list):
            return value["runs"]
        return [value]
    return [{"text": str(value)}]


def norm_align(value, default="left"):
    s = str(value or default).strip().lower()
    if s in ("center", "centre"):
        return "CENTER"
    if s == "right":
        return "RIGHT"
    if s in ("justify", "both", "block"):
        return "BLOCK"
    return "LEFT"


# ---------------------------------------------------------------------------
# LaTeX -> LibreOffice Math (StarMath) conversion for common formulas.

SYMBOLS = {
    "alpha": "%alpha", "beta": "%beta", "gamma": "%gamma", "delta": "%delta",
    "epsilon": "%epsilon", "varepsilon": "%varepsilon", "zeta": "%zeta",
    "eta": "%eta", "theta": "%theta", "vartheta": "%vartheta", "iota": "%iota",
    "kappa": "%kappa", "lambda": "%lambda", "mu": "%mu", "nu": "%nu",
    "xi": "%xi", "omicron": "%omicron", "pi": "%pi", "varpi": "%varpi",
    "rho": "%rho", "sigma": "%sigma", "tau": "%tau", "upsilon": "%upsilon",
    "phi": "%phi", "varphi": "%varphi", "chi": "%chi", "psi": "%psi",
    "omega": "%omega", "Gamma": "%GAMMA", "Delta": "%DELTA", "Theta": "%THETA",
    "Lambda": "%LAMBDA", "Xi": "%XI", "Pi": "%PI", "Sigma": "%SIGMA",
    "Upsilon": "%UPSILON", "Phi": "%PHI", "Psi": "%PSI", "Omega": "%OMEGA",
    "cdot": "cdot", "times": "times", "div": "div", "pm": "+-", "mp": "-+",
    "le": "<=", "leq": "<=", "ge": ">=", "geq": ">=", "ne": "<>", "neq": "<>",
    "approx": "approx", "equiv": "equiv", "sim": "sim", "propto": "prop",
    "infty": "infinity", "partial": "partial", "nabla": "nabla",
    "sum": "sum", "prod": "prod", "int": "int", "oint": "oint", "lim": "lim",
    "to": "toward", "rightarrow": "rightarrow", "leftarrow": "leftarrow",
    "leftrightarrow": "leftrightarrow", "Rightarrow": "drarrow",
    "Leftarrow": "dlarrow", "Leftrightarrow": "dlrarrow",
    "cdots": "cdots", "ldots": "dots", "dots": "dots", "vdots": "vdots",
    "in": "in", "notin": "notin", "subset": "subset", "supset": "supset",
    "subseteq": "subseteq", "supseteq": "supseteq", "cup": "cup", "cap": "cap",
    "forall": "forall", "exists": "exists", "neg": "neg", "emptyset": "emptyset",
    "sin": "sin", "cos": "cos", "tan": "tan", "cot": "cot", "sec": "sec",
    "csc": "csc", "arcsin": "arcsin", "arccos": "arccos", "arctan": "arctan",
    "sinh": "sinh", "cosh": "cosh", "tanh": "tanh", "ln": "ln", "log": "log",
    "exp": "exp", "det": "det", "dim": "dim", "mod": "mod", "gcd": "gcd",
    "lcm": "lcm", "max": "max", "min": "min", "sup": "sup", "inf": "inf",
    "deg": "deg", "prime": "'", "angle": "angle", "triangle": "triangle",
    "perp": "ortho", "parallel": "parallel", "because": "because", "therefore": "therefore",
    "langle": "langle", "rangle": "rangle", "lceil": "left lceil", "rceil": "right rceil",
    "lfloor": "left lfloor", "rfloor": "right rfloor",
    "lbrace": "lbrace", "rbrace": "rbrace",
}

SPACING = {
    "quad": "~~~", "qquad": "~~~~~~", ",": "~", ";": "~~", ":": "~~",
    "!": "", " ": "~",
}


def _read_group(s, i):
    """Read a {...} group at s[i] == '{'; returns (inner, next_index)."""
    if i >= len(s) or s[i] != "{":
        return "", i
    depth = 1
    j = i + 1
    start = j
    while j < len(s) and depth > 0:
        if s[j] == "\\":
            j += 2
            continue
        if s[j] == "{":
            depth += 1
        elif s[j] == "}":
            depth -= 1
            if depth == 0:
                return s[start:j], j + 1
        j += 1
    return s[start:], len(s)


def _skip_spaces(s, i):
    while i < len(s) and s[i].isspace():
        i += 1
    return i


def latex_to_starmath(src):
    s = (src or "").strip()
    out = []
    i = 0
    while i < len(s):
        c = s[i]
        if c == "\\":
            if i + 1 >= len(s):
                break
            nxt = s[i + 1]
            if not nxt.isalpha():
                if nxt == "\\":
                    out.append(" newline ")
                    i += 2
                    continue
                if nxt in "{}":
                    out.append("lbrace " if nxt == "{" else " rbrace ")
                    i += 2
                    continue
                if nxt in "%_&#$":
                    out.append(nxt)
                    i += 2
                    continue
                if nxt in SPACING:
                    out.append(SPACING[nxt])
                    i += 2
                    continue
                out.append(nxt)
                i += 2
                continue
            j = i + 1
            while j < len(s) and s[j].isalpha():
                j += 1
            cmd = s[i + 1:j]
            i = j
            if cmd in ("frac", "dfrac", "tfrac", "cfrac"):
                i = _skip_spaces(s, i)
                a, i = _read_group(s, i)
                i = _skip_spaces(s, i)
                b, i = _read_group(s, i)
                out.append("{ %s } over { %s }" % (latex_to_starmath(a), latex_to_starmath(b)))
            elif cmd == "sqrt":
                i = _skip_spaces(s, i)
                n = None
                if i < len(s) and s[i] == "[":
                    k = s.find("]", i)
                    if k != -1:
                        n = s[i + 1:k]
                        i = _skip_spaces(s, k + 1)
                a, i = _read_group(s, i)
                if n is not None:
                    out.append("nroot { %s } { %s }" % (latex_to_starmath(n), latex_to_starmath(a)))
                else:
                    out.append("sqrt { %s }" % latex_to_starmath(a))
            elif cmd in ("text", "textrm", "textit", "textbf", "mbox", "operatorname"):
                i = _skip_spaces(s, i)
                a, i = _read_group(s, i)
                out.append('"%s"' % a.replace('"', "'"))
            elif cmd in ("mathrm", "mathbf", "mathit", "mathcal", "mathbb", "mathsf", "mathtt"):
                i = _skip_spaces(s, i)
                a, i = _read_group(s, i)
                inner = latex_to_starmath(a)
                if cmd == "mathbf":
                    out.append("bold { %s }" % inner)
                elif cmd == "mathit":
                    out.append("ital { %s }" % inner)
                elif cmd == "mathrm":
                    out.append("nitalic { %s }" % inner)
                else:
                    out.append("{ %s }" % inner)
            elif cmd in ("left", "right"):
                i = _skip_spaces(s, i)
                if i < len(s):
                    if s[i] == "\\" and i + 1 < len(s):
                        out.append(s[i + 1])
                        i += 2
                    elif s[i] == ".":
                        i += 1
                    else:
                        out.append(s[i])
                        i += 1
            elif cmd in ("big", "Big", "bigg", "Bigg", "displaystyle", "textstyle",
                         "limits", "nolimits", "mathstrut", "phantom"):
                i = _skip_spaces(s, i)
                if cmd in ("phantom",) and i < len(s) and s[i] == "{":
                    _, i = _read_group(s, i)
            elif cmd in SPACING:
                out.append(SPACING[cmd])
            elif cmd in SYMBOLS:
                out.append(" " + SYMBOLS[cmd] + " ")
            elif cmd in ("begin", "end"):
                i = _skip_spaces(s, i)
                if i < len(s) and s[i] == "{":
                    _, i = _read_group(s, i)
            else:
                out.append(" " + cmd + " ")
            continue
        if c == "{":
            inner, j = _read_group(s, i)
            out.append("{ %s }" % latex_to_starmath(inner))
            i = j
            continue
        if c == "&":
            out.append(" ")
            i += 1
            continue
        if c == "~":
            out.append(" ")
            i += 1
            continue
        if c == "`":
            i += 1
            continue
        out.append(c)
        i += 1
    return re.sub(r"[ \t]+", " ", "".join(out)).strip()


def formula_for(block):
    raw = block.get("formula") or block.get("starmath") or block.get("math")
    if raw:
        return str(raw)
    latex = block.get("latex")
    if latex:
        return latex_to_starmath(str(latex))
    return None


# ---------------------------------------------------------------------------
# Writer composer


class WriterBuilder:
    def __init__(self, doc, ctx, smgr, spec):
        self.doc = doc
        self.ctx = ctx
        self.smgr = smgr
        self.spec = spec
        self.text = doc.getText()
        self.cursor = self.text.createTextCursor()
        self.style = spec.get("style") if isinstance(spec.get("style"), dict) else {}
        self.defaults = {
            "font_family": self.style.get("font_family") or self.style.get("font"),
            "font_size_pt": self.style.get("font_size_pt") or self.style.get("font_size") or 12,
            "title_font_size_pt": self.style.get("title_font_size_pt") or 18,
            "color": self.style.get("color"),
            "bold": self.style.get("bold", False),
        }
        self.image_counter = 0
        self.pending_break = False

    def _reset_end_cursor(self):
        self.cursor = self.text.createTextCursor()
        self.cursor.gotoEnd(False)

    def apply_paragraph(self, cursor, block, defaults, break_before=False):
        cursor.ParaStyleName = block.get("para_style", "Standard")
        align = block.get("align") or defaults.get("align") or self.style.get("body_align") or "left"
        cursor.ParaAdjust = E("com.sun.star.style.ParagraphAdjust", norm_align(align))
        cursor.BreakType = E("com.sun.star.style.BreakType", "PAGE_BEFORE" if (break_before or block.get("page_break_before")) else "NONE")
        cursor.ParaTopMargin = cm_to_mm100(block.get("space_before", block.get("margin_top", 0)))
        cursor.ParaBottomMargin = cm_to_mm100(block.get("space_after", block.get("margin_bottom", 0)))
        cursor.ParaLeftMargin = cm_to_mm100(block.get("left_indent", block.get("indent_left", 0)))
        cursor.ParaRightMargin = cm_to_mm100(block.get("right_indent", block.get("indent_right", 0)))
        cursor.ParaFirstLineIndent = cm_to_mm100(block.get("first_line_indent", 0))
        spacing = block.get("line_spacing", self.style.get("line_spacing"))
        if spacing is not None:
            try:
                ls = uno.createUnoStruct("com.sun.star.style.LineSpacing")
                ls.Mode = 0
                ls.Height = int(round(float(spacing) * 100))
                cursor.ParaLineSpacing = ls
            except Exception:
                pass
        bg = color(block.get("background") or block.get("shading"))
        if bg is not None:
            cursor.ParaBackColor = bg
            cursor.ParaBackTransparent = False
        else:
            cursor.ParaBackTransparent = True

    def apply_run(self, cursor, run, defaults):
        font = run.get("font") or run.get("font_family") or defaults.get("font_family")
        size = run.get("size", run.get("font_size", run.get("font_size_pt", defaults.get("font_size_pt"))))
        bold = bool(run.get("bold", defaults.get("bold", False)))
        italic = bool(run.get("italic", run.get("italics", defaults.get("italic", False))))
        underline = run.get("underline", defaults.get("underline", False))
        strike = run.get("strike", run.get("strikethrough", defaults.get("strike", False)))
        cursor.CharWeight = 150.0 if bold else 100.0
        cursor.CharWeightAsian = 150.0 if bold else 100.0
        cursor.CharPosture = E("com.sun.star.awt.FontSlant", "ITALIC" if italic else "NONE")
        try:
            cursor.CharPostureAsian = E("com.sun.star.awt.FontSlant", "ITALIC" if italic else "NONE")
        except Exception:
            pass
        try:
            cursor.CharUnderline = 1 if underline else 0
        except Exception as underline_error:
            print("WARN CharUnderline: %s" % underline_error)
        try:
            cursor.CharStrikeout = 1 if strike else 0
        except Exception as strike_error:
            print("WARN CharStrikeout: %s" % strike_error)
        if font:
            try:
                cursor.CharFontName = str(font)
                cursor.CharFontNameAsian = str(font)
            except Exception:
                pass
        if size is not None:
            try:
                cursor.CharHeight = float(size)
                cursor.CharHeightAsian = float(size)
            except Exception:
                pass
        fg = color(run.get("color") or run.get("text_color") or defaults.get("color"))
        try:
            cursor.CharColor = fg if fg is not None else -1
        except Exception:
            pass
        bg = color(run.get("background") or run.get("highlight") or run.get("bg_color"))
        if bg is not None:
            cursor.CharBackColor = bg
            cursor.CharBackTransparent = False
        else:
            cursor.CharBackTransparent = True
        if run.get("superscript"):
            cursor.CharEscapement = 58
            cursor.CharEscapementHeight = 58
        elif run.get("subscript"):
            cursor.CharEscapement = -58
            cursor.CharEscapementHeight = 58
        else:
            cursor.CharEscapement = 0
            cursor.CharEscapementHeight = 100
        link = run.get("link") or run.get("url")
        if link:
            try:
                cursor.HyperLinkURL = str(link)
            except Exception:
                pass
        else:
            try:
                cursor.setPropertyToDefault("HyperLinkURL")
            except Exception:
                pass

    def insert_runs(self, cursor, runs, defaults, prefix="", allow_fields=False):
        text_obj = cursor.getText()
        if prefix:
            self.apply_run(cursor, {}, defaults)
            text_obj.insertString(cursor, prefix, False)
        for item in as_runs(runs):
            if isinstance(item, str):
                item = {"text": item}
            if not isinstance(item, dict):
                continue
            text = item.get("text")
            if text is None:
                text = str(item.get("value", ""))
            if allow_fields and (item.get("pageNumber") or item.get("page_number")):
                self.apply_run(cursor, item, defaults)
                field = self.doc.createInstance("com.sun.star.text.TextField.PageNumber")
                try:
                    field.setPropertyValue("NumberingType", 4)
                except Exception:
                    pass
                text_obj.insertTextContent(cursor, field, False)
                continue
            if allow_fields and (item.get("pageCount") or item.get("page_count")):
                self.apply_run(cursor, item, defaults)
                field = self.doc.createInstance("com.sun.star.text.TextField.PageCount")
                try:
                    field.setPropertyValue("NumberingType", 4)
                except Exception:
                    pass
                text_obj.insertTextContent(cursor, field, False)
                continue
            if not text:
                continue
            parts = str(text).split("\n")
            for k, part in enumerate(parts):
                if k > 0:
                    text_obj.insertControlCharacter(cursor, LINE_BREAK, False)
                if part:
                    # Format the inserted range after insertion. Setting character
                    # properties on a collapsed cursor at the start of an empty
                    # paragraph is not reliably persisted by Writer.
                    run_cursor = text_obj.createTextCursorByRange(cursor)
                    text_obj.insertString(run_cursor, part, True)
                    self.apply_run(run_cursor, item, defaults)
                    cursor.gotoRange(run_cursor.getEnd(), False)

    def add_paragraph(self, block):
        uses_break = self.pending_break
        self.pending_break = False
        self.apply_paragraph(self.cursor, block, self.defaults, uses_break)
        self.insert_runs(self.cursor, block.get("runs") if isinstance(block.get("runs"), list) else None,
                         self.defaults, prefix=block.get("prefix", ""))
        if not isinstance(block.get("runs"), list):
            text = block.get("text", "")
            if text:
                self.insert_runs(self.cursor, [{"text": text}], self.defaults)
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    def add_heading(self, block):
        uses_break = self.pending_break
        self.pending_break = False
        level = max(1, min(10, int(block.get("level", 1) or 1)))
        defaults = dict(self.defaults)
        if level == 1:
            defaults["font_size_pt"] = self.defaults.get("title_font_size_pt") or 18
        else:
            defaults["font_size_pt"] = {2: 15, 3: 13, 4: 12}.get(level, 11)
        defaults["bold"] = True
        self.apply_paragraph(self.cursor, dict(block, para_style="Heading %d" % level), defaults, uses_break)
        runs = block.get("runs") if isinstance(block.get("runs"), list) else [{"text": block.get("text", "")}]
        self.insert_runs(self.cursor, runs, defaults)
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    def add_list(self, block):
        uses_break = self.pending_break
        self.pending_break = False
        items = block.get("items") or []
        ordered = bool(block.get("ordered"))
        start = int(block.get("start", 1) or 1)
        base_indent = float(block.get("indent", 0.8) or 0.8)
        for n, item in enumerate(items):
            if isinstance(item, dict):
                level = max(0, int(item.get("level", 0) or 0))
                runs = item.get("runs") if isinstance(item.get("runs"), list) else [{"text": item.get("text", "")}]
            else:
                level = 0
                runs = [{"text": str(item)}]
            item_block = dict(block)
            item_block["left_indent"] = base_indent + 0.6 * level
            item_block["first_line_indent"] = -0.45
            item_block["space_after"] = block.get("space_after", 0.08)
            item_block["align"] = "left"
            self.apply_paragraph(self.cursor, item_block, self.defaults, uses_break if n == 0 else False)
            prefix = ("%d. " % (start + n)) if ordered else "• "
            self.insert_runs(self.cursor, runs, self.defaults, prefix=prefix)
            self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    def ensure_break(self):
        self.cursor.BreakType = E("com.sun.star.style.BreakType", "PAGE_BEFORE")
        self.cursor.ParaStyleName = "Standard"
        self.cursor.ParaAdjust = E("com.sun.star.style.ParagraphAdjust", "LEFT")
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)
        self._reset_end_cursor()

    def add_formula(self, block):
        uses_break = self.pending_break
        self.pending_break = False
        formula = formula_for(block)
        if not formula:
            raise ValueError("formula block 需要 formula(latex 或 LibreOffice Math 语法)")
        formula_block = {k: v for k, v in block.items() if k not in ("runs",)}
        formula_block["align"] = block.get("align", "center")
        self.apply_paragraph(self.cursor, formula_block, self.defaults, uses_break)
        obj = self.doc.createInstance("com.sun.star.text.TextEmbeddedObject")
        obj.setPropertyValue("CLSID", "078B7ABA-54FC-457F-8551-6147E776A997")
        obj.setPropertyValue("AnchorType", E("com.sun.star.text.TextContentAnchorType", "AS_CHARACTER"))
        self.text.insertTextContent(self.cursor, obj, False)
        model = None
        try:
            model = obj.getPropertyValue("Model")
        except Exception:
            try:
                model = obj.getEmbeddedObject()
            except Exception as embedded_error:
                print("WARN formula model: %s" % embedded_error)
        if model is None:
            raise RuntimeError("无法访问 LibreOffice 公式对象模型")
        model.setPropertyValue("Formula", formula)
        try:
            size = float(block.get("size", self.defaults.get("font_size_pt") or 12))
            model.setPropertyValue("BaseFontHeight", int(round(size)))
        except Exception:
            pass
        self._reset_end_cursor()
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    def add_table(self, block):
        uses_break = self.pending_break
        self.pending_break = False
        headers = block.get("headers") or block.get("header")
        rows = block.get("rows") or []
        if headers:
            all_rows = [headers] + list(rows)
        else:
            all_rows = list(rows)
        if not all_rows:
            raise ValueError("table block 缺少 rows")
        cols = max(len(r) if isinstance(r, list) else 1 for r in all_rows)
        if cols <= 0:
            cols = 1
        if cols > 20 or len(all_rows) > 200:
            raise ValueError("表格过大（最多 20 列、200 行）")
        if uses_break:
            self.ensure_break()
        table = self.doc.createInstance("com.sun.star.text.TextTable")
        table.initialize(len(all_rows), cols)
        self.text.insertTextContent(self.cursor, table, False)
        # Apply simple visible borders.
        try:
            border = uno.createUnoStruct("com.sun.star.table.TableBorder")
            line = uno.createUnoStruct("com.sun.star.table.BorderLine")
            line.Color = 0xB0B0B0
            line.OuterLineWidth = 18
            line.InnerLineWidth = 12
            line.LineDistance = 0
            for name in ("TopLine", "BottomLine", "LeftLine", "RightLine", "HorizontalLine", "VerticalLine"):
                setattr(border, name, line)
            for name in ("TopLineIsOn", "BottomLineIsOn", "LeftLineIsOn", "RightLineIsOn",
                         "HorizontalLineIsOn", "VerticalLineIsOn"):
                setattr(border, name, True)
            table.setPropertyValue("TableBorder", border)
        except Exception:
            pass
        header_bg = color(block.get("header_background", "#F2F2F2"))
        body_bg = color(block.get("background"))
        cell_align = block.get("cell_align") or block.get("align") or "left"
        for r, row in enumerate(all_rows):
            cells = row if isinstance(row, list) else [row]
            for c in range(cols):
                val = cells[c] if c < len(cells) else ""
                name = self._cell_name(r, c)
                cell = table.getCellByName(name)
                is_header = bool(headers) and r == 0
                bg = header_bg if is_header else body_bg
                try:
                    cell.BackColor = bg if bg is not None else 0xFFFFFF
                    cell.BackTransparent = bg is None
                except Exception:
                    pass
                try:
                    cell.VertOrient = E("com.sun.star.table.CellVertJustify", "CENTER")
                except Exception:
                    pass
                cc = cell.createTextCursor()
                try:
                    cc.ParaAdjust = E("com.sun.star.style.ParagraphAdjust", norm_align(cell_align))
                    cc.ParaTopMargin = 100
                    cc.ParaBottomMargin = 100
                except Exception:
                    pass
                defaults = dict(self.defaults)
                defaults["bold"] = bool(block.get("header_bold", True)) if is_header else bool(block.get("bold", False))
                if isinstance(val, dict):
                    runs = val.get("runs") if isinstance(val.get("runs"), list) else [{"text": val.get("text", "")}]
                elif isinstance(val, list):
                    runs = val
                else:
                    runs = [{"text": str(val)}]
                self.insert_runs(cc, runs, defaults)
        self._reset_end_cursor()
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    @staticmethod
    def _cell_name(row, col):
        letters = ""
        c = col
        while True:
            letters = chr(ord("A") + (c % 26)) + letters
            c = c // 26 - 1
            if c < 0:
                break
        return f"{letters}{row + 1}"

    def add_image(self, block):
        uses_break = self.pending_break
        self.pending_break = False
        data = block.get("data")
        if not data:
            raise ValueError("image block 缺少 data（base64 或 data URL）")
        if isinstance(data, str) and data.startswith("data:"):
            mime = data[5:].split(";")[0] or "image/png"
            b64 = data.split(",", 1)[1]
        else:
            mime = block.get("mime") or "image/png"
            b64 = data
        try:
            raw = base64.b64decode(b64, validate=True)
        except Exception:
            raise ValueError("图片数据无法解码")
        if len(raw) > 20 * 1024 * 1024:
            raise ValueError("图片过大（最大 20MB）")
        ext = {
            "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg",
            "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp",
        }.get(mime.lower(), "png")
        path = "/tmp/lume-img-%d.%s" % (self.image_counter, ext)
        self.image_counter += 1
        with open(path, "wb") as f:
            f.write(raw)
        self.apply_paragraph(self.cursor, dict(block, align=block.get("align", "center")), self.defaults, uses_break)
        provider = self.smgr.createInstanceWithContext("com.sun.star.graphic.GraphicProvider", self.ctx)
        graphic = provider.queryGraphic((P("URL", uno.systemPathToFileUrl(path)),))
        obj = self.doc.createInstance("com.sun.star.text.TextGraphicObject")
        obj.setPropertyValue("AnchorType", E("com.sun.star.text.TextContentAnchorType", "AS_CHARACTER"))
        obj.setPropertyValue("Graphic", graphic)
        width = block.get("width", block.get("width_cm"))
        height = block.get("height", block.get("height_cm"))
        if width is not None:
            obj.setPropertyValue("Width", cm_to_mm100(width))
        if height is not None:
            obj.setPropertyValue("Height", cm_to_mm100(height))
        if block.get("alt"):
            try:
                obj.setPropertyValue("Title", str(block["alt"]))
            except Exception:
                pass
        self.text.insertTextContent(self.cursor, obj, False)
        self._reset_end_cursor()
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    def add_toc(self, block):
        self.pending_break = False
        toc = self.doc.createInstance("com.sun.star.text.ContentIndex")
        toc.setPropertyValue("Title", str(block.get("title", "目录")))
        toc.setPropertyValue("CreateFromOutline", True)
        try:
            toc.setPropertyValue("CreateFromMarks", False)
        except Exception:
            pass
        try:
            toc.setPropertyValue("Level", int(block.get("levels", 3) or 3))
        except Exception:
            pass
        self.text.insertTextContent(self.cursor, toc, False)
        self._reset_end_cursor()
        self.text.insertControlCharacter(self.cursor, PARAGRAPH_BREAK, False)

    def add_block(self, block):
        if not isinstance(block, dict):
            raise ValueError("blocks 的每一项必须是对象")
        btype = str(block.get("type", "paragraph")).lower()
        if btype in ("paragraph", "p", "text"):
            self.add_paragraph(block)
        elif btype in ("heading", "h", "title"):
            self.add_heading(block)
        elif btype in ("list", "bullets", "numbered_list", "bullet_list"):
            self.add_list(block)
        elif btype in ("formula", "math", "equation"):
            self.add_formula(block)
        elif btype == "table":
            self.add_table(block)
        elif btype in ("image", "picture"):
            self.add_image(block)
        elif btype in ("toc", "table_of_contents"):
            self.add_toc(block)
        elif btype in ("page_break", "pagebreak"):
            self.pending_break = True
        elif btype in ("spacer", "separator"):
            self.add_paragraph({"type": "paragraph", "text": block.get("text", ""), "align": block.get("align", "center")})
        else:
            raise ValueError("不支持的 block 类型: %s" % btype)

    def setup_page(self):
        page = self.spec.get("page")
        if not isinstance(page, dict):
            page = {}
        families = self.doc.getStyleFamilies()
        styles = families.getByName("PageStyles")
        names = list(styles.getElementNames())
        if not names:
            return
        size_name = str(page.get("size", page.get("paper", "A4"))).upper()
        sizes = {
            "A4": (21.0, 29.7), "A3": (29.7, 42.0), "A5": (14.8, 21.0),
            "LETTER": (21.59, 27.94), "LEGAL": (21.59, 35.56),
        }
        w, h = sizes.get(size_name, sizes["A4"])
        if page.get("width") is not None:
            w = float(page.get("width"))
        if page.get("height") is not None:
            h = float(page.get("height"))
        landscape = str(page.get("orientation", "portrait")).lower() == "landscape"
        if landscape and w < h:
            w, h = h, w
        margins = page.get("margin") or page.get("margins") or {}
        if not isinstance(margins, dict):
            margins = {}
        left = margins.get("left", page.get("left_margin", 2.0))
        right = margins.get("right", page.get("right_margin", 2.0))
        top = margins.get("top", page.get("top_margin", 2.0))
        bottom = margins.get("bottom", page.get("bottom_margin", 2.0))
        header = page.get("header")
        footer = page.get("footer")
        for name in names:
            style = styles.getByName(name)
            for prop, val in (
                ("IsLandscape", landscape),
                ("Width", cm_to_mm100(w)),
                ("Height", cm_to_mm100(h)),
                ("LeftMargin", cm_to_mm100(left)),
                ("RightMargin", cm_to_mm100(right)),
                ("TopMargin", cm_to_mm100(top)),
                ("BottomMargin", cm_to_mm100(bottom)),
            ):
                try:
                    style.setPropertyValue(prop, val)
                except Exception:
                    pass
            bg = color(page.get("background"))
            if bg is not None:
                try:
                    style.setPropertyValue("BackColor", bg)
                    style.setPropertyValue("BackTransparent", False)
                except Exception:
                    pass
            for key, on_prop, text_prop in (
                ("header", "HeaderIsOn", "HeaderText"),
                ("footer", "FooterIsOn", "FooterText"),
            ):
                val = page.get(key)
                if val is None:
                    continue
                try:
                    style.setPropertyValue(on_prop, True)
                    try:
                        style.setPropertyValue(key.capitalize() + "IsDynamicHeight", True)
                    except Exception:
                        pass
                    text_obj = style.getPropertyValue(text_prop)
                    tc = text_obj.createTextCursor()
                    spec = val if isinstance(val, dict) else {"runs": as_runs(val)}
                    tc.ParaAdjust = E("com.sun.star.style.ParagraphAdjust", norm_align(spec.get("align", "left")))
                    runs = spec.get("runs") if isinstance(spec.get("runs"), list) else [{"text": spec.get("text", "")}]
                    self.insert_runs(tc, runs, self.defaults, allow_fields=True)
                    if spec.get("pageNumber") or spec.get("page_number"):
                        if runs:
                            text_obj.insertString(tc, "  ", False)
                        fn = self.doc.createInstance("com.sun.star.text.TextField.PageNumber")
                        try:
                            fn.setPropertyValue("NumberingType", 4)
                        except Exception:
                            pass
                        text_obj.insertTextContent(tc, fn, False)
                        if spec.get("pageCount") or spec.get("page_count"):
                            text_obj.insertString(tc, " / ", False)
                            fc = self.doc.createInstance("com.sun.star.text.TextField.PageCount")
                            try:
                                fc.setPropertyValue("NumberingType", 4)
                            except Exception:
                                pass
                            text_obj.insertTextContent(tc, fc, False)
                except Exception as e:  # keep the document usable on partial support
                    print("WARN page %s: %s" % (key, e))

    def set_properties(self):
        props = self.spec.get("properties") if isinstance(self.spec.get("properties"), dict) else {}
        for name, key in (("Title", "title"), ("Author", "author"), ("Subject", "subject"), ("Description", "description")):
            value = props.get(key)
            if value is None:
                value = self.spec.get(key) if key in ("title", "author", "subject", "description") else None
            if value is not None:
                try:
                    self.doc.getDocumentProperties().setPropertyValue(name, str(value))
                except Exception:
                    pass

    def build(self):
        self.set_properties()
        self.setup_page()
        blocks = self.spec.get("blocks") or []
        if not isinstance(blocks, list):
            raise ValueError("document.blocks 必须是数组")
        if len(blocks) > 600:
            raise ValueError("文档块数量过多（最多 600）")
        if not blocks and self.spec.get("content"):
            blocks = [{"type": "paragraph", "text": str(self.spec["content"])}]
        for block in blocks:
            self.add_block(block)
        # Update table of contents after all headings have been inserted.
        try:
            indexes = self.doc.getDocumentIndexes()
            for i in range(indexes.getCount()):
                indexes.getByIndex(i).update()
        except Exception as e:
            print("WARN toc update: %s" % e)
        # Tidy: remove a trailing empty paragraph if we created one.
        try:
            cur = self.text.createTextCursor()
            cur.gotoEnd(False)
            if cur.getText().getString() == "" and cur.getText().getLength() == 0:
                pass
        except Exception:
            pass


def start_office(port, profile_url):
    args = [
        SOFFICE, "--headless", "--norestore", "--nolockcheck", "--nodefault",
        "--nofirststartwizard",
        "-env:UserInstallation=" + profile_url,
        "--accept=socket,host=127.0.0.1,port=%d;urp;StarOffice.ComponentContext" % port,
    ]
    env = dict(os.environ)
    env.setdefault("HOME", "/tmp")
    env["SAL_USE_VCLPLUGIN"] = "svp"
    env.setdefault("LANG", "C.UTF-8")
    proc = subprocess.Popen(
        args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env,
        start_new_session=True,
    )
    local = uno.getComponentContext()
    resolver = local.ServiceManager.createInstanceWithContext(
        "com.sun.star.bridge.UnoUrlResolver", local
    )
    last = None
    deadline = time.time() + 100
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError("LibreOffice 启动失败（exit %s）" % proc.returncode)
        try:
            ctx = resolver.resolve(
                "uno:socket,host=127.0.0.1,port=%d;urp;StarOffice.ComponentContext" % port
            )
            smgr = ctx.ServiceManager
            desktop = smgr.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
            return proc, ctx, smgr, desktop
        except Exception as e:
            last = e
            time.sleep(0.5)
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        pass
    raise RuntimeError("等待 LibreOffice 就绪超时: %s" % last)


FILTERS = {
    "writer": {
        "docx": "Office Open XML Text", "pdf": "writer_pdf_Export",
        "odt": "writer8", "rtf": "Rich Text Format",
        "html": "HTML (StarWriter)", "txt": "Text (encoded):UTF8,LF",
    },
    "calc": {
        "xlsx": "Calc MS Excel 2007 XML", "pdf": "calc_pdf_Export",
        "ods": "calc8", "csv": "Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,true,false,false,-1",
    },
    "impress": {
        "pptx": "Impress MS PowerPoint 2007 XML", "pdf": "impress_pdf_Export",
        "odp": "impress8", "html": "impress_html_Export",
    },
}


def compose_calc(doc, spec):
    """Small rich-sheet composer: values, formulas, colours and basic fonts."""
    sheets = spec.get("sheets") or []
    if not isinstance(sheets, list) or not sheets:
        raise ValueError("calc 文档需要 sheets")
    sheets_obj = doc.getSheets()
    for idx, sheet_spec in enumerate(sheets):
        if not isinstance(sheet_spec, dict):
            continue
        name = str(sheet_spec.get("name", "Sheet%d" % (idx + 1)))
        if idx == 0:
            sheet = sheets_obj.getByIndex(0)
            try:
                sheet.setName(name[:31])
            except Exception:
                pass
        else:
            try:
                sheets_obj.insertNewByName(name[:31], idx)
                sheet = sheets_obj.getByName(name[:31])
            except Exception:
                sheet = sheets_obj.getByIndex(min(idx, sheets_obj.getCount() - 1))
        widths = sheet_spec.get("col_widths") or sheet_spec.get("colWidths")
        if isinstance(widths, list):
            for c, w in enumerate(widths[:100]):
                try:
                    sheet.getColumns().getByIndex(c).Width = cm_to_mm100(w, 2.5)
                except Exception:
                    pass
        rows = sheet_spec.get("rows") or []
        for r, row in enumerate(rows[:2000]):
            if not isinstance(row, list):
                row = [row]
            for c, val in enumerate(row[:100]):
                try:
                    cell = sheet.getCellByPosition(c, r)
                except Exception:
                    continue
                style = val if isinstance(val, dict) and ("value" in val or "formula" in val or "text" in val) else {}
                if style:
                    content = val
                    raw = val.get("value", val.get("text"))
                else:
                    content = {}
                    raw = val
                if isinstance(raw, bool):
                    cell.setValue(1.0 if raw else 0.0)
                elif isinstance(raw, (int, float)):
                    cell.setValue(float(raw))
                elif content.get("formula"):
                    cell.setFormula(str(content["formula"]))
                elif raw is not None:
                    text = str(raw)
                    if text.startswith("="):
                        cell.setFormula(text)
                    else:
                        cell.setString(text)
                fmt = content.get("format")
                if fmt:
                    try:
                        cell.NumberFormat = doc.getNumberFormats().queryKey(fmt, "en-US", True)
                    except Exception:
                        pass
                for prop, key in (("CharWeight", "bold"), ("CharPosture", "italic")):
                    try:
                        if key == "bold" and content.get("bold"):
                            cell.CharWeight = 150.0
                            try:
                                cell.CharWeightAsian = 150.0
                            except Exception:
                                pass
                        elif key == "italic" and content.get("italic"):
                            cell.CharPosture = E("com.sun.star.awt.FontSlant", "ITALIC")
                            try:
                                cell.CharPostureAsian = E("com.sun.star.awt.FontSlant", "ITALIC")
                            except Exception:
                                pass
                    except Exception:
                        pass
                if content.get("color"):
                    try:
                        cell.CharColor = color(content.get("color"))
                    except Exception:
                        pass
                if content.get("background"):
                    try:
                        cell.CellBackColor = color(content.get("background"))
                    except Exception:
                        pass
                if content.get("size"):
                    try:
                        cell.CharHeight = float(content.get("size"))
                    except Exception:
                        pass
                if content.get("align"):
                    try:
                        cell.HoriJustify = E("com.sun.star.table.CellHoriJustify", norm_align(content.get("align")))
                    except Exception:
                        pass


def main():
    if len(sys.argv) < 3:
        print("usage: compose.py <spec.json> <output>", file=sys.stderr)
        sys.exit(2)
    spec_path, out_path = sys.argv[1], sys.argv[2]
    with open(spec_path, "r", encoding="utf-8") as f:
        spec = json.load(f)
    if not isinstance(spec, dict):
        raise ValueError("spec must be an object")
    target = os.path.splitext(out_path)[1].lstrip(".").lower()
    if not target:
        raise ValueError("无法识别输出格式")
    kind = str(spec.get("kind", "writer")).lower()
    if target in ("xlsx", "xls", "ods", "csv") and kind == "writer":
        kind = "calc"
    if target in ("pptx", "ppt", "odp") and kind == "writer":
        kind = "impress"
    if kind not in FILTERS:
        raise ValueError("不支持的文档类型: %s" % kind)
    if target not in FILTERS[kind]:
        raise ValueError("不支持的输出格式: %s (%s)" % (target, kind))

    port = 2083 + (os.getpid() % 3000)
    profile_url = "file:///tmp/lo-compose-profile"
    proc = None
    doc = None
    try:
        proc, ctx, smgr, desktop = start_office(port, profile_url)
        factory = {
            "writer": "private:factory/swriter",
            "calc": "private:factory/scalc",
            "impress": "private:factory/simpress",
        }[kind]
        doc = desktop.loadComponentFromURL(factory, "_blank", 0, (P("Hidden", True),))
        if doc is None:
            raise RuntimeError("无法创建 LibreOffice 文档")
        if kind == "writer":
            WriterBuilder(doc, ctx, smgr, spec).build()
        elif kind == "calc":
            compose_calc(doc, spec)
        else:
            raise ValueError("Impress 暂不支持结构化文档合成")
        out_url = uno.systemPathToFileUrl(os.path.abspath(out_path))
        doc.storeToURL(out_url, (P("FilterName", FILTERS[kind][target]), P("Overwrite", True)))
        if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
            raise RuntimeError("LibreOffice 未产生输出文件")
        print("composed %s %s (%d bytes)" % (kind, target, os.path.getsize(out_path)))
    finally:
        try:
            if doc is not None:
                doc.close(True)
        except Exception:
            pass
        try:
            if proc is not None and proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
                try:
                    proc.wait(timeout=5)
                except Exception:
                    os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            pass


if __name__ == "__main__":
    try:
        main()
    except Exception:
        traceback.print_exc()
        sys.exit(1)

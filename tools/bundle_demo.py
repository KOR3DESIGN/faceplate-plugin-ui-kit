#!/usr/bin/env python3
"""Build dist/demo.html: the demo page with the library inlined into one file.

ES module imports do not work from file://, so this single file is the version
you can double-click, email, or paste somewhere that only accepts one HTML file.
Usage: python3 tools/bundle_demo.py
"""
import os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
read = lambda p: open(os.path.join(ROOT, p), encoding="utf-8").read()


def wrap(source, names):
    """Turn an ES module into an expression that returns its exports."""
    source = re.sub(r"^export default .*$", "", source, flags=re.M)
    source = re.sub(r"^export \{.*\};?$", "", source, flags=re.M)
    source = re.sub(r"^export (function|const|let|class) ", r"\1 ", source, flags=re.M)
    return "(()=>{\n" + source + "\nreturn {" + ",".join(names) + "};\n})()"


page = read("index.html")
kit = "const { init } = " + wrap(read("src/kit.js"), ["init"]) + ";"
mock = "const { mock } = " + wrap(read("src/adapters/mock.js"), ["mock"]) + ";"
for line, code in (("import { init } from './src/kit.js';", kit), ("import { mock } from './src/adapters/mock.js';", mock)):
    assert page.count(line) == 1, line
    page = page.replace(line, code)
os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
with open(os.path.join(ROOT, "dist", "demo.html"), "w", encoding="utf-8") as fh:
    fh.write(page)
print("wrote dist/demo.html", len(page) // 1024, "KB")

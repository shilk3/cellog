"""Builds edu-new.js: 🆕 New Features questions (Excel features in preview).

Facts from Microsoft's own pages (Dec 2026):
  - Microsoft 365 Insider blog, "Put multiple values in one cell with lists and arrays in Excel" (Sep 24, 2026)
  - Excel blog, "Excel now supports multiple values in a single cell" (Sep 24, 2026)
  - Insider blog, "Bring data into Excel with the new Import Functions" (Jan 15, 2026)
  - support.microsoft.com: IMPORTTEXT function, IMPORTCSV function
A feature's status: "beta" (asked in the pro study), "ga" (in everyone's Excel: joins the
general questions), "removed" (gone from Excel: its questions, mastery and favourites go).
Row: [id, skill, Titan skill, tier, topic, question, answer, wrong1, wrong2, wrong3]
"""
import hashlib
import json
import sys

FEATURES = [
    ("lists", "Lists and arrays in cells", "beta", "data", "single", 2, [
        ("Which shortcut starts a list in a cell?", "Ctrl+J", "Ctrl+L", "Ctrl+Shift+L", "Alt+L"),
        ("As you type a list's items, what separates them?", "Commas", "Spaces", "Line breaks", "Pipes (|)"),
        ("How do you see a list's individual values?", "Select the icon in the cell", "Hover over the column header", "Press Ctrl+Shift+V", "Open the Name Manager"),
        ("How do you add, remove or edit a list's items?", "Double-click the cell or press F2", "Right-click › Edit Links", "Data › Edit List", "Press Ctrl+E"),
        ("What can you filter a column of lists by?", "One or more individual items in the lists", "The whole text of each cell only", "The first item of each list only", "Nothing — lists can't be filtered"),
        ("A list is in B2. What does =B2 do?", "Spills its values into separate cells", "Returns #VALUE!", "Returns only the first item", "Joins the items with commas"),
        ("Which formula keeps an array of 1, 2 and 3 in a single cell?", "={{1;2;3}}", "={1;2;3}", "=LIST(1,2,3)", "=[1;2;3]"),
        ("What can't lists and arrays in cells be used as yet?", "Data validation dropdown items", "Values you filter by", "Values a formula references", "Values you edit with F2"),
        ("Which of these doesn't read array values in cells as source data yet?", "PivotTables", "Formulas", "Filters", "FLATTEN"),
        ("What can't Find & Replace do with lists and arrays yet?", "Replace their items", "Find the cells that hold them", "Search the rest of the sheet", "Open at all"),
        ("Most calculations with nested arrays need which setting?", "Compatibility Version 3", "Manual calculation", "Iterative calculation", "The Excel 97–2003 file format"),
        ("Where do you set a workbook's Compatibility Version?", "Formulas › Calculation Options", "File › Options › Save", "Review › Protect Workbook", "Data › Queries & Connections"),
        ("What can switching a workbook to Compatibility Version 3 do?", "Change some existing formulas' results", "Delete its lists", "Turn off dynamic arrays", "Convert it to .xls"),
            ]),
    ("arrayfns", "FLATTEN, HAS, HASANY and HASALL", "beta", "math", "single", 1, [
        ("What does FLATTEN do?", "Removes one or more levels of nesting from nested arrays", "Turns a range into one column", "Removes blank cells from a range", "Converts text to numbers"),
        ("FLATTEN's arguments, in order?", "array, [pad_value], [levels]", "array, [levels], [pad_value]", "levels, array", "array, [delimiter]"),
        ("What's FLATTEN's pad_value for?", "Filling in where rows have fewer items (e.g. \"\" for blanks)", "The text between joined items", "How many levels to remove", "The value to return on an error"),
        ("What does HAS(array, value) return?", "TRUE if value appears anywhere in array, else FALSE", "How many times value appears", "The position of value", "The value itself, or #N/A"),
        ("Which function is TRUE if any of several values appear in an array?", "HASANY", "HASALL", "HAS", "XMATCH"),
        ("Which function is TRUE only if every one of several values appears in an array?", "HASALL", "HASANY", "HAS", "AND"),
    ]),
    ("import", "IMPORTTEXT and IMPORTCSV", "beta", "data", "speed", 2, [
        ("Which function imports a .txt, .csv or .tsv file into a dynamic array?", "IMPORTTEXT", "TEXTSPLIT", "WEBSERVICE", "FILTERXML"),
        ("What does IMPORTCSV expect?", "Comma delimiters and UTF-8 encoding", "Tabs and UTF-16 encoding", "Semicolons and ANSI encoding", "Whatever delimiter you give it"),
        ("You leave out IMPORTTEXT's delimiter. What does it split the columns on?", "Tab", "Comma", "Semicolon", "Space"),
        ("Which of IMPORTTEXT's arguments is required?", "path", "delimiter", "encoding", "locale"),
        ("What does a negative take_rows do in IMPORTTEXT?", "Counts rows from the end", "Skips every row", "Returns an error", "Takes every row"),
        ("Do the import functions refresh on their own?", "No — use Data › Refresh All", "Yes, every minute", "Yes, whenever the file changes", "Only when the workbook opens"),
        ("What does =IMPORTTEXT(\"C:\\Data\\example.txt\",,1) do?", "Imports the file, skipping its first row", "Imports only the first row", "Uses a comma delimiter", "Imports only the first column"),
        ("How do you import a fixed-width file with IMPORTTEXT?", "Give the column start positions in place of the delimiter, e.g. {1,3}", "Use IMPORTCSV", "Set the delimiter to \" \"", "You can't"),
    ]),
    ("entities", "Data types in cells", "beta", "data", "single", 2, [
        ("What does FORMATNUMBER do?", "Shows the value in that format, even in a General cell", "Changes the cell's number format", "Converts text to a number", "Rounds to the format's decimals"),
        ("Which reference treats each row of a table as one data type value?", "Table[#Entities]", "Table[#All]", "Table[#Data]", "ENTITY(Table)"),
        ("Which dot function adds or changes fields on a data type value?", ".SetFields", ".GetFields", ".HasField", ".SetEntityText"),
        ("Which dot function checks whether a data type value has a field?", ".HasField", ".GetFieldNames", ".GetFields", ".RemoveFields"),
        ("Which data types could Excel show in a cell before these new functions?", "Stocks and Geography", "Dates and Times", "Tables", "PivotTables"),
    ]),
    ("errcards", "Error cards", "beta", "data", "single", 2, [
        ("What does hovering over a formula error's indicator now show?", "What it means, likely causes and Show Calculation Steps", "Only the error's name", "A link to the Help page", "Nothing new"),
    ]),
    ("pqweb", "Power Query in Excel for the web", "ga", "data", "speed", 2, [
        ("How do you open the Power Query Editor in Excel for the web?", "Data › Get Data › Launch Power Query Editor", "Insert › Power Query", "Formulas › Queries", "View › Editor"),
    ]),
    ("lambrary", "Lambrary updates", "beta", "math", "lambda", 2, [
        ("You've imported LAMBDAs with VBA. Which macro refreshes Lambrary's tooltips?", "RefreshLambraryIntelliSense", "UpdateLambrary", "Application.Calculate", "RefreshAll"),
        ("Where can Lambrary import LAMBDAs from?", "Another open workbook or add-in, a JSON library, or any public HTTPS link", "Only the Name Manager", "Only GitHub Gists", "Only OneDrive"),
    ]),
]

# Reworded questions keep the id (and so the mastery) of their old wording.
OLD_WORDING = {
    "What can you filter a column of lists by?": "Filtering a column of lists lets you filter by…",
    "What can't lists and arrays in cells be used as yet?": "Lists and arrays in cells can't be used yet as…",
    "What can switching a workbook to Compatibility Version 3 do?": "Switching a workbook to Compatibility Version 3 can…",
    "You leave out IMPORTTEXT's delimiter. What does it split the columns on?": "IMPORTTEXT's delimiter, if you leave it out?",
    "What does a negative take_rows do in IMPORTTEXT?": "In IMPORTTEXT, a negative take_rows…",
}

# Questions taken out (not useful): their mastery and favourites go on load.
DROPPED = [
    "e60bdcb7",  # which Insider channel lists are in preview for
    "8a7be48c",  # the ribbon button for a list in a cell
    # Dec 2026 review: general and invitational-set questions that didn't teach much
    "0698122d", "0963f452", "12edf3be", "1918e9f3", "1bffeecc", "1e4bb76b", "3026aa1a", "31d0ea43",
    "54d94bbc", "57f15089", "5db81aa1", "6e6374e1", "82a90c55", "88bbe687", "8ad1adcb", "9a1382a9",
    "9fd34e54", "b056a33d", "cfd0a8b2", "d8f272cb", "dc611173", "ea5bf3a4", "fcdfed09", "ffef25bc",
    "006687e7", "06a43b0c", "07341928", "095083ca", "0d803c85", "1087d8d8", "10edd21a", "138fbed0",
    "1f55a2b9", "21ea9cf5", "2337d16e", "263fe813", "278f0e11", "2fce0f85", "355395f9", "3e1aaa75",
    "42de24d4", "44efc0a9", "46296774", "46a8eb1e", "5a5e7489", "5ab3eaa2", "622c67f0", "6408fea0",
    "68686042", "6af7add7", "6e353a91", "8019e097", "849a5c3c", "8682d337", "88f968e4", "899704f4",
    "8e96dfd1", "9208cab9", "9caf8261", "9d2ec510", "a198a5f8", "a25309a6", "a6de7015", "b6e4e86a",
    "ba8ff893", "bd135574", "c140b585", "c5b4e4d7", "c771f57f", "ca062552", "ca9bef32", "cdadae94",
    "d8498e9f", "d9c2e8c0", "ddc54480", "e07b380b", "e1d59eab", "e511feed", "e59bfe5b", "ecfb90eb",
    "f2b31edf", "fa56c6df", "fd2f3572", "fe77c294", "ff43a4f9",
]

# CompBot Insider's own commands (tools/robot/insider.json, from tools/robot/
# insider.py): for Excel features still in the Insider Beta channel, so they're
# New Features too. Once one is in the standard CompBot it leaves here and is
# asked with the other OA Robot commands — answered both ways round here, it
# starts out mastered there (promoted).
import os, re
INSIDER = json.load(open("tools/robot/insider.json"))["cmds"] if os.path.exists("tools/robot/insider.json") else []
STD_CMDS = {c["name"]: c for c in json.load(open("tools/robot/robot_clean.json"))["cmds"]}
SEEN_PATH = "tools/robot/insider_seen.json"
SEEN = json.load(open(SEEN_PATH)) if os.path.exists(SEEN_PATH) else {}
INSIDER_Q = {  # descriptions that would give the answer away
    "Nest and Pack": "Which CompBot Insider command turns the whole solve behind the active answer cell into one row?",
    "Unpack and Unnest": "Which CompBot Insider command lays out one packed row with every spill visible?",
}
def insider_feature():
    names = [c["name"] for c in INSIDER]
    pad = [n for n in sorted(STD_CMDS) if STD_CMDS[n]["code"]]
    def near(name, pool):
        w = set(name.lower().split())
        return sorted((n for n in pool if n != name), key=lambda n: (-len(w & set(n.lower().split())), n))
    qs = []
    for c in INSIDER:
        d = c["desc"].rstrip(".")
        first = d.split(" ")[0]
        text = INSIDER_Q.get(c["name"]) or (f"Which CompBot Insider command {first.lower()}{d[len(first):]}?" if re.fullmatch(r"[A-Z][a-z]+s", first) and first not in ("This", "Its") else f"Which CompBot Insider command? {d}.")
        wrong = (near(c["name"], names) + near(c["name"], pad))[:3]
        qs.append((text, c["name"], *wrong))
        if c["code"]:
            mine = {x.strip() for x in c["code"].split(",")}
            codes = [x["code"] for x in INSIDER if x is not c and x["code"]] + [STD_CMDS[n]["code"] for n in pad]
            codes = [k for k in dict.fromkeys(codes) if not mine & {x.strip() for x in k.split(",")}]
            qs.append((f"What's the launch code for the CompBot Insider command {c['name']}?", c["code"], *codes[:3]))
    return ("insider", "CompBot Insider commands", "beta", "games", "speed", 2, qs)
if INSIDER:
    FEATURES.append(insider_feature())

out = []
# A feature for an invitational's area: asked only once it's been met.
FEATURE_EV = {"pqweb": "pq", "lambrary": "lam", "insider": "robot"}

for fid, name, status, skill, titan, tier, qs in FEATURES:
    rows = []
    for q in qs:
        text, a, *wrong = q
        assert len(wrong) == 3 and a not in wrong and len(set(wrong)) == 3, q
        qid = hashlib.sha1(f"new:{fid}:{OLD_WORDING.get(text, text)}".encode()).hexdigest()[:8]
        rows.append([qid, skill, titan, tier, name, text, a, *wrong])
    out.append({"id": fid, "name": name, "status": status, "qs": rows})
# Which question ids belong to which Insider command (kept, for when it's promoted).
for f in out:
    if f["id"] == "insider":
        for r in f["qs"]:
            name = r[6] if r[5].startswith("Which CompBot") else r[5].rsplit("command ", 1)[1].rstrip("?")
            SEEN.setdefault(name, [])
            if r[0] not in SEEN[name]: SEEN[name].append(r[0])
json.dump(SEEN, open(SEEN_PATH, "w"), indent=1, ensure_ascii=False)
PROMOTED = [[qids, f"robot:{name}"] for name, qids in sorted(SEEN.items()) if name in STD_CMDS and name not in {c["name"] for c in INSIDER}]
ids = [r[0] for f in out for r in f["qs"]]
assert len(ids) == len(set(ids)) and not set(ids) & set(DROPPED)

js = """// 🆕 New Features for 📘 Knowledge mode: Excel features still in preview
// (Microsoft 365 Insiders), asked three at a time in a pro's weekly study —
// built by tools/edu/build_new.py from Microsoft's own pages. A feature's
// status: "beta" (asked in the study), "ga" (in everyone's Excel now: it
// joins the general questions, mastery kept), "removed" (gone from Excel:
// its questions, mastery and favourites go when the game loads). dropped:
// questions taken out (from any bank) — their mastery and favourites go too.
// promoted: [question ids, OA Robot key] for CompBot Insider commands now in
// the standard CompBot — right both ways round here, mastered there.
// Row: [id, skill, Titan skill, tier, topic, question, answer, wrong1–3].
const EDU_NEW = {
  asOf: "December 2026",
  dropped: """ + json.dumps(DROPPED) + """,
  promoted: """ + json.dumps(PROMOTED) + """,
  features: [
""" + "".join(
    "    {\n"
    f"      id: {json.dumps(f['id'])}, name: {json.dumps(f['name'], ensure_ascii=False)}, status: {json.dumps(f['status'])}," + (f" ev: {json.dumps(FEATURE_EV[f['id']])}," if f['id'] in FEATURE_EV else "") + "\n"
    "      qs: [\n" + "".join("        " + json.dumps(r, ensure_ascii=False) + ",\n" for r in f["qs"]) + "      ],\n    },\n"
    for f in out
) + "  ],\n};\n"
open(sys.argv[1], "w").write(js)
print(len(ids), "questions in", len(out), "features")

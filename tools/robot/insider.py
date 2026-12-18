# CompBot Insider = CompBot + commands that need Excel features still in the
# Microsoft 365 Insider Beta channel. Its commands not (yet) in the standard
# CompBot become a 🆕 New Features entry (tools/edu/build_new.py).
# Usage (from the repo root): run extract.py + build_robot.py on a folder
# whose compbot.xlsm is "CompBot Insider.xlsm", then
#   python3 tools/robot/insider.py <that robot_clean.json>
# Writes tools/robot/insider.json.
import json, sys
ins = json.load(open(sys.argv[1]))["cmds"]
std = {c["name"].lower() for c in json.load(open("tools/robot/robot_clean.json"))["cmds"]}
only = [c for c in ins if c["name"].lower() not in std and c["desc"] and c["src"].startswith("CompBot")]
json.dump({"cmds": only}, open("tools/robot/insider.json", "w"), indent=1, ensure_ascii=False)
print(len(only), "Insider-only commands:", [c["name"] for c in only])

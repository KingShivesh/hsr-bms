"""Read-only API receipt on the fixed local QA server; never accepts a host."""
import argparse
import json
from pathlib import Path
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("output")
args = parser.parse_args()
origin = "http://127.0.0.1:8107"
request = urllib.request.Request(origin+"/auth/login", method="POST",
    data=json.dumps({"username":"admin","password":"admin123"}).encode(),
    headers={"Content-Type":"application/json"})
with urllib.request.urlopen(request, timeout=20) as response:
    token = json.load(response)["token"]
paths = ["/reports/summary","/reports/history","/reports/table-utilization",
    "/reports/advanced-analytics","/food/stats","/food/orders"]
paths += [f"/reports/dashboard?period={period}" for period in ("today","week","all")]
paths += [f"/reports/top-customers?period={period}" for period in ("month","week","all")]
result = {}
for path in paths:
    request = urllib.request.Request(origin+path, headers={"Authorization":f"Bearer {token}"})
    with urllib.request.urlopen(request, timeout=20) as response:
        data = json.load(response)
    if path.startswith("/reports/dashboard"):
        data = {key:data[key] for key in ("metrics","yesterday","trends","period","period_label")}
    result[path] = data
output = Path(args.output)
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(result, indent=2)+"\n")
print(json.dumps({"responses":len(result), "scope":origin, "output":str(output)}))

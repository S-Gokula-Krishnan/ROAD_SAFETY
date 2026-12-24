r"""Run from the project folder:  python scripts\install_cc.py   (backs up app.py, adds 2 lines)"""
import shutil, sys, time
from pathlib import Path
p = Path("app.py"); s = p.read_text(encoding="utf-8")
if "init_command_center" in s: print("Already installed."); sys.exit(0)
shutil.copy(p, f"app.py.bak_cc_{int(time.time())}")
m = 'if __name__ == "__main__":'
if m not in s: print("Add before your app.run block:\nimport command_center\ncommand_center.init_command_center(app)"); sys.exit(1)
p.write_text(s.replace(m, "import command_center\ncommand_center.init_command_center(app)\n\n\n" + m, 1), encoding="utf-8")
print("Installed. Restart app.py and open http://127.0.0.1:5000/cc")

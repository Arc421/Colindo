"""Large output bench: real commands, through the real hook. Usage: python3 outputs.py <colindo folder>"""
import json,subprocess,sys,os,tempfile
D=sys.argv[1]; T=tempfile.mkdtemp()
C={"pip install -v requests flask":"cd $(mktemp -d) && python3 -m venv v && v/bin/pip install -v requests flask 2>&1",
"npm install express (verbose)":"cd $(mktemp -d) && npm init -y >/dev/null && npm install express --loglevel verbose 2>&1",
"npm install express eslint (verbose)":"cd $(mktemp -d) && npm init -y >/dev/null && npm install express eslint --loglevel verbose 2>&1",
"ls -lR /etc":"ls -lR /etc 2>/dev/null",
"python3 -v, json":"python3 -v -c 'import json' 2>&1",
"python3 -v, json and http.server":"python3 -v -c 'import json,http.server' 2>&1",
"apt list --installed":"apt list --installed 2>/dev/null | head -400",
"dpkg -l":"dpkg -l 2>&1"}
r=[]
for n,c in C.items():
    o=subprocess.run(["bash","-c",c],capture_output=True,text=True,errors="replace",timeout=240).stdout
    e=dict(hook_event_name="PostToolUse",tool_name="Bash",session_id="b",tool_use_id=str(len(r)),tool_response=dict(stdout=o,stderr="",interrupted=False,isImage=False))
    p=subprocess.run(["node",D+"/hooks/outputs.js"],input=json.dumps(e),capture_output=True,text=True,env={**os.environ,"CLAUDE_PLUGIN_DATA":T,"CLAUDE_CONFIG_DIR":T}).stdout
    a=len(json.loads(p)["hookSpecificOutput"]["updatedToolOutput"]["stdout"]) if p else len(o)
    r.append((n,len(o),a)); print(f"{n:32} {len(o):>9} {a:>7} {100*(1-a/max(1,len(o))):5.1f}%",flush=True)

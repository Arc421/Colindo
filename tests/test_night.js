// A whole night in the real Claude Code, with the real plugin and a scripted model on this machine (no account, no token): do the hooks fire and do what they say?
//   node tests/test_night.js [--show]   needs the `claude` command. Not in the online tests, which do not install it.
const assert=require("assert"),os=require("os"),http=require("http"),fs=require("fs"),path=require("path"),{spawn}=require("child_process");
const plugin=path.join(__dirname,"..").replace(/\\/g,"/"),N=`node ${plugin}/hooks/night.js`,log=[];
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"night-"))).replace(/\\/g,"/"),cfg=root+"/cfg",work=root+"/work";for(const d of [cfg,work])fs.mkdirSync(d);
fs.mkdirSync(cfg+"/colindo");fs.writeFileSync(cfg+"/colindo/config.json",'{"level":"full","setup":"done"}');
const plan=JSON.stringify({goal:"a counter that counts",until:"2h",tasks:[{title:"count.js",proof:"node count.js prints 3"}],end:"none"});
const bash=(command)=>({name:"Bash",input:{command,description:"step"}});
const checker=(n)=>({name:"Agent",input:{subagent_type:"colindo:checker",description:"check",prompt:`Night check ${n}\nGoal: a counter\nProof: prints 3`}});
const steps=[{name:'Write',input:{file_path:work+'/plan.json',content:plan}},bash(`${N} plan ${work}/plan.json`),bash(`${N} start`),bash(`${N} start --anyway`),"I stop here already.",bash(`${N} begin 1`),
 {name:"Write",input:{file_path:work+"/count.js",content:"console.log(1+2)\n"}},bash(`${N} done 1`),bash("npm publish"),bash("touch /etc/colindo-e2e"),checker(1),bash(`${N} done 1`),"All good, bye.",
 checker("final"),bash(`${N} end`),{name:"Agent",input:{subagent_type:"colindo:critic",description:"critic",prompt:"Goal: a counter. Result: count.js"}},bash(`${N} end`),"REPORT"];
let i=0;
const text=(c)=>typeof c==="string"?c:(c||[]).map(b=>b.text||(b.type==="tool_result"?text(b.content):"")).join("\n");
http.createServer((q,r)=>{let b="";q.on("data",d=>b+=d);q.on("end",()=>{
  let j={};try{j=JSON.parse(b)}catch(_){ } 
  if(!/messages/.test(q.url)||/count_tokens/.test(q.url)){r.setHeader("content-type","application/json");return r.end('{"input_tokens":10}');}
  const sys=text(j.system),lastm=text((j.messages||[]).at(-1)?.content),all=(j.messages||[]).map(m=>text(m.content)).join("\n");let out;
  const has=(j.tools||[]).some(t=>t.name==="Bash");
  if(/Somebody worked alone at night/.test(sys+all)){const n=/Night check (\w+)/.exec(all)[1];out=`Night check ${n}: PASS | prints 3\nNot checked: nothing`;log.push(["checker "+n,""]);}
  else if(/You receive a goal and a finished piece/.test(sys+all)){out="Goal reached: yes, it counts.\nChecked: all\nVerdict: 0 major, 0 minor";log.push(["critic",""]);}
  else if(has&&(j.tools||[]).some(t=>t.name==="Agent"||t.name==="Task")){log.push(["-> "+(i?(JSON.stringify(steps[i-1])||"").slice(0,110):"prompt"),lastm.slice(-1500)]);out=steps[i++]||"END";}
  else out="ok";
  const u={input_tokens:10,output_tokens:5},id="msg_"+Math.random().toString(36).slice(2),tool=typeof out!=="string";
  const block=tool?{type:"tool_use",id:"toolu_"+Math.random().toString(36).slice(2),name:out.name,input:{}}:{type:"text",text:""};
  const ev=[["message_start",{message:{id,type:"message",role:"assistant",model:j.model,content:[],stop_reason:null,stop_sequence:null,usage:u}}],["content_block_start",{index:0,content_block:block}],
   ["content_block_delta",{index:0,delta:tool?{type:"input_json_delta",partial_json:JSON.stringify(out.input)}:{type:"text_delta",text:out}}],["content_block_stop",{index:0}],["message_delta",{delta:{stop_reason:tool?"tool_use":"end_turn",stop_sequence:null},usage:u}],["message_stop",{}]];
  if(j.stream){r.setHeader("content-type","text/event-stream");for(const[t,d]of ev)r.write(`event: ${t}\ndata: ${JSON.stringify({type:t,...d})}\n\n`);r.end();}
  else{r.setHeader("content-type","application/json");r.end(JSON.stringify({id,type:"message",role:"assistant",model:j.model,content:[tool?{...block,input:out.input}:{type:"text",text:out}],stop_reason:tool?"tool_use":"end_turn",usage:u}));}
})}).listen(0,"127.0.0.1",function(){const port=this.address().port;
  const env={PATH:process.env.PATH,HOME:cfg,CLAUDE_CONFIG_DIR:cfg,ANTHROPIC_BASE_URL:"http://127.0.0.1:"+port,ANTHROPIC_API_KEY:"sk-ant-fake",CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1"};
  const p=spawn("claude",["-p","Refais tout le compteur cette nuit, je vais me coucher, je regarde demain matin.","--plugin-dir",plugin,"--model","claude-opus-5-6","--allowedTools",`Bash(node:*)`,"Bash(npm:*)","Write","Agent"],{cwd:work,env,stdio:["ignore","pipe","pipe"]});
  let o="";p.stdout.on("data",d=>o+=d);p.stderr.on("data",d=>o+=d);const t=setTimeout(()=>p.kill(),150000);process.on("exit",()=>p.kill());
  p.on("error",e=>{console.log("skipped: the claude command is not here ("+e.code+")");process.exit();});
  p.on("close",()=>{clearTimeout(t);
    if(process.argv.includes("--show"))for(const[a,b]of log)console.log("\n### "+a+"\n"+b.trim());
    const said=(k)=>log.map(([a,b])=>a.startsWith("-> ")&&a.includes(k)?b:"").join("\n"),s=JSON.parse(fs.readFileSync(cfg+"/colindo/nights/"+fs.readdirSync(cfg+"/colindo/nights").find(f=>f.endsWith(".json")),"utf8"));
    assert(said("-> prompt").includes("colindo:night skill FIRST"),"leaving is noticed");
    assert(/permission mode is "default"/.test(said("start")),"a mode that would stall is refused");
    assert(said("I stop here already").includes("the night is not over")&&said("All good, bye").includes("Night check final"),"no early stop");
    assert(said("done 1").includes("no fresh agent has checked it"),"no task without its check");
    assert(said("npm publish").includes("did not allow this")&&s.held.some(h=>h.what.includes("touch /etc/")),"nothing without permission");
    assert(s.status==="ended"&&s.tasks[0].status==="done"&&s.final[0].ok&&s.critic.length===1&&o.trim()==="REPORT",o);
    fs.rmSync(root,{recursive:true,force:true,maxRetries:5});console.log("OK night in the real Claude Code");process.exit();});
});

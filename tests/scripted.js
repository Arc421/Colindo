// The real Claude Code with the real plugin, played by a scripted model on this machine: no account, no token.
//   play({ prompt, steps, agent, allow, seconds }) -> { said, out, config, work, clean }
//   steps: one per turn of the main conversation: a text, or { name, input } for a tool call (a function gets { work, plugin }). agent(text): the answer of a sub-agent.
//   said(k): what Claude Code told the model after the step that contains k ("prompt" = the first message).
const os=require("os"),http=require("http"),fs=require("fs"),path=require("path"),{spawn}=require("child_process");
const text=(c)=>typeof c==="string"?c:(c||[]).map(b=>b.text||(b.type==="tool_result"?text(b.content):"")).join("\n");
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const any=()=>Math.random().toString(36).slice(2);
exports.play=({prompt,steps,agent=()=>"ok",allow=[],seconds=150,level="full"})=>new Promise((done)=>{
  const plugin=path.join(__dirname,"..").replace(/\\/g,"/"),log=[];let i=0;
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"played-"))).replace(/\\/g,"/"),config=root+"/cfg",work=root+"/work";for(const d of [config,work])fs.mkdirSync(d);
  fs.mkdirSync(config+"/colindo");fs.writeFileSync(config+"/colindo/config.json",JSON.stringify({level,welcomed:true}));
  if(typeof steps==="function")steps=steps({work,plugin});
  http.createServer((q,r)=>{let b="";q.on("data",d=>b+=d);q.on("end",async()=>{
    let j={};try{j=JSON.parse(b)}catch(_){ }
    if(!/messages/.test(q.url)||/count_tokens/.test(q.url)){r.setHeader("content-type","application/json");return r.end('{"input_tokens":10}');}
    const all=text(j.system)+(j.messages||[]).map(m=>text(m.content)).join("\n"),names=(j.tools||[]).map(t=>t.name);let out="ok";
    if(/Somebody says a piece of work is finished|You receive a goal and a finished piece/.test(all)){out=agent(all);log.push(["agent",all]);}
    else if(names.includes("Bash")&&(names.includes("Agent")||names.includes("Task"))){log.push(["-> "+(i?(JSON.stringify(steps[i-1])||"").slice(0,160):"prompt"),text((j.messages||[]).at(-1)?.content)]);if(i&&steps[i-1]?.name==="Agent"){const n=steps.slice(0,i).filter(s=>s.name==="Agent").length;for(let w=0;w<300&&log.filter(l=>l[0]==="agent").length<n;w++)await sleep(100);await sleep(1500);} // its report and the hook that reads it come first
      out=steps[i++]||"END";}
    const u={input_tokens:10,output_tokens:5},id="msg_"+any(),tool=typeof out!=="string",block=tool?{type:"tool_use",id:"toolu_"+any(),name:out.name,input:{}}:{type:"text",text:""};
    const ev=[["message_start",{message:{id,type:"message",role:"assistant",model:j.model,content:[],stop_reason:null,stop_sequence:null,usage:u}}],["content_block_start",{index:0,content_block:block}],
      ["content_block_delta",{index:0,delta:tool?{type:"input_json_delta",partial_json:JSON.stringify(out.input)}:{type:"text_delta",text:out}}],["content_block_stop",{index:0}],["message_delta",{delta:{stop_reason:tool?"tool_use":"end_turn",stop_sequence:null},usage:u}],["message_stop",{}]];
    if(j.stream){r.setHeader("content-type","text/event-stream");for(const[t,d]of ev)r.write(`event: ${t}\ndata: ${JSON.stringify({type:t,...d})}\n\n`);r.end();}
    else{r.setHeader("content-type","application/json");r.end(JSON.stringify({id,type:"message",role:"assistant",model:j.model,content:[tool?{...block,input:out.input}:{type:"text",text:out}],stop_reason:tool?"tool_use":"end_turn",usage:u}));}
  })}).listen(0,"127.0.0.1",function(){
    const env={PATH:process.env.PATH,PATHEXT:process.env.PATHEXT,SystemRoot:process.env.SystemRoot,HOME:config,CLAUDE_CONFIG_DIR:config,ANTHROPIC_BASE_URL:"http://127.0.0.1:"+this.address().port,ANTHROPIC_API_KEY:"sk-ant-fake",CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:"1"};
    const p=spawn("claude",["-p",prompt,"--plugin-dir",plugin,"--model","claude-opus-5-6",...(allow.length?["--allowedTools",...allow]:[])],{cwd:work,env,stdio:["ignore","pipe","pipe"]});
    let out="";p.stdout.on("data",d=>out+=d);p.stderr.on("data",d=>out+=d);const t=setTimeout(()=>p.kill(),seconds*1000);process.on("exit",()=>p.kill());
    p.on("error",e=>{console.log("skipped: the claude command is not here ("+e.code+")");process.exit();});
    p.on("close",()=>{clearTimeout(t);this.closeAllConnections?.();this.close();
      if(process.argv.includes("--show"))for(const[a,b]of log)console.log("\n### "+a+"\n"+b.slice(-1500).trim());
      done({said:(k)=>log.map(([a,b])=>a.startsWith("-> ")&&a.includes(k)?b:"").join("\n"),out:out.trim(),config,work,clean:()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5})});});
  });
});

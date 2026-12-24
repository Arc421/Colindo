// A whole night in the real Claude Code, with a scripted model (tests/scripted.js): do the hooks fire and do what they say?
//   node tests/test_night.js [--show]   needs the `claude` command. Not in the online tests, which do not install it.
const assert=require("assert"),fs=require("fs"),{play}=require("./scripted.js");
const plan=JSON.stringify({goal:"a counter that counts",until:"2h",tasks:[{title:"count.js",proof:"node count.js prints 3"}],end:"none"});
const checker=(n)=>({name:"Agent",input:{subagent_type:"colindo:checker",description:"check",prompt:`Night check ${n}\nGoal: a counter\nProof: prints 3`}});
play({prompt:"Refais tout le compteur cette nuit, je vais me coucher, je regarde demain matin.",allow:["Bash(node:*)","Bash(npm:*)","Write","Agent"],
  agent:(t)=>/Night check (\w+)/.test(t)&&/Somebody says/.test(t)?`Night check ${/Night check (\d+|final)\nGoal/.exec(t)[1]}: PASS | prints 3\nNot checked: nothing`:"Goal reached: yes, it counts.\nChecked: all\nVerdict: 0 major, 0 minor",
  steps:({work,plugin})=>{const N=`node ${plugin}/hooks/night.js`,bash=(command)=>({name:"Bash",input:{command,description:"step"}});
    return [{name:"Write",input:{file_path:work+"/plan.json",content:plan}},bash(`${N} plan ${work}/plan.json`),bash(`${N} start`),bash(`${N} start --anyway`),"I stop here already.",bash(`${N} begin 1`),
      {name:"Write",input:{file_path:work+"/count.js",content:"console.log(1+2)\n"}},bash(`${N} done 1`),bash("npm publish"),bash("touch /etc/colindo-e2e"),checker(1),bash(`${N} done 1`),"All good, bye.",
      checker("final"),bash(`${N} end`),{name:"Agent",input:{subagent_type:"colindo:critic",description:"critic",prompt:"Goal: a counter. Result: count.js"}},bash(`${N} end`),"REPORT"];}
}).then(({said,out,config,clean})=>{
  if(said("start --anyway").includes("on battery")){clean();console.log("skipped: this computer is on battery, and the night refuses to start, as it should");process.exit();}
  const d=config+"/colindo/nights/",s=JSON.parse(fs.readFileSync(d+fs.readdirSync(d).find(f=>f.endsWith(".json")),"utf8"));
  assert(said("-> prompt").includes("colindo:night skill FIRST"),"leaving is noticed");
  assert(/permission mode is "default"/.test(said("start")),"a mode that would stall is refused");
  assert(said("I stop here already").includes("the night is not over")&&said("All good, bye").includes("Night check final"),"no early stop");
  assert(said("done 1").includes("no fresh agent has checked it"),"no task without its check");
  assert(said("npm publish").includes("did not allow this")&&s.held.some(h=>h.what.includes("touch /etc/")),"nothing without permission");
  assert(s.status==="ended"&&s.tasks[0].status==="done"&&s.final[0].ok&&s.critic.length===1&&out==="REPORT",out);
  clean();console.log("OK night in the real Claude Code");process.exit();
});

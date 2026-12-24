// An ordinary day in the real Claude Code, with a scripted model (tests/scripted.js): questions first, the lock on "done", what is recorded.
//   node tests/test_day.js [--show]   needs the `claude` command. Not in the online tests, which do not install it.
const assert=require("assert"),fs=require("fs"),{play}=require("./scripted.js");
const allow=["Bash(node:*)","Bash(ls:*)","Write","Edit","Agent"],bash=(command)=>({name:"Bash",input:{command,description:"step"}}),write=(f,content)=>({name:"Write",input:{file_path:f,content}});
(async()=>{
  // made without asking, then "done" without trying, then a run that fails, then one that works
  let r=await play({prompt:"Make me a small counter for my shop",allow,steps:({work})=>[write(work+"/count.js","throw 1"),write(work+"/count.js","throw 1 // v1"),"All done!",bash("ls"),bash("node --check count.js"),bash("node count.js"),write(work+"/count.js","console.log(3)"),bash("node count.js"),"It prints 3."]});
  assert(r.said("-> prompt").includes("run the colindo:ask-me skill now"),"the note comes with the request");
  assert(r.said("throw 1\"").includes("refused once")&&!r.said("// v1").includes("refused once"),"the first file waits for the questions, once");
  assert(r.said("All done!").includes("count.js changed, and nothing has been run since"),"sent back: "+r.said("All done!"));
  assert.strictEqual(r.out,"It prints 3.");
  const d=r.config+"/colindo/sessions/",log=fs.readFileSync(d+fs.readdirSync(d)[0],"utf8");
  assert.strictEqual((log.match(/^k /gm)||[]).length,1,"one run worked:\n"+log);assert.strictEqual((log.match(/^f \d+ node count\.js$/gm)||[]).length,1,"and one failed:\n"+log);assert(/^k \d+ node count\.js$/m.test(log),log);r.clean();
  // a clear and small request, tried: nothing in the way
  r=await play({prompt:"In `count.js`, print 4 instead of 3",allow,steps:({work})=>[write(work+"/count.js","console.log(4)"),bash("node count.js"),"It prints 4."]});
  assert(!r.said("->").includes("Colindo: something has to be made")&&!r.said("->").includes("refused once")&&r.out==="It prints 4.",r.out);r.clean();
  // the work of an agent still running is waited for
  r=await play({prompt:"In `count.js`, print 5",allow,agent:()=>"Check: PASS | prints 5\nNot checked: nothing",steps:({work})=>[write(work+"/count.js","console.log(5)"),{name:"Agent",input:{subagent_type:"colindo:checker",description:"check",prompt:"Check\nGoal: prints 5"}},"Done."]});
  assert(!r.said("prints 5").includes("nothing has been run since")&&r.said("->").includes("nothing has been run since"),"waits for the agent, and an agent that ran nothing proves nothing");r.clean();
  // medium: none of this
  r=await play({prompt:"Make me a small counter for my shop",allow,level:"medium",steps:({work})=>[write(work+"/count.js","1"),"Done."]});
  assert(!r.said("->").includes("Colindo:")&&r.out==="Done.",r.out);r.clean();
  console.log("OK day in the real Claude Code");process.exit();
})().catch(e=>{console.error(e);process.exit(1);});

const fs=require("fs");
for (const run of process.argv.slice(2)) {
  const f=fs.readdirSync(`runs/${run}/sessions`).find(x=>x.endsWith(".jsonl"));
  const l=fs.readFileSync(`runs/${run}/sessions/${f}`,"utf8").trim().split("\n").map(JSON.parse);
  const ci=l.findIndex(e=>e.type==="compaction"); const c=l[ci];
  const asst=l.filter(e=>e.type==="message"&&e.message.role==="assistant");
  const before=l.slice(0,ci).filter(e=>e.type==="message"&&e.message.role==="assistant").map(e=>e.message);
  const after=l.slice(ci+1).filter(e=>e.type==="message"&&e.message.role==="assistant").map(e=>e.message);
  const calls=ms=>ms.flatMap(m=>m.content.filter(b=>b.type==="toolCall"));
  const reads=calls(after).filter(b=>b.name==="read"||(b.name==="bash"&&/cat |sed |head |grep /.test(b.arguments.command||""))).map(b=>(b.arguments.path||b.arguments.command).slice(0,50));
  const lastBefore=before.at(-1);
  const sum=l.reduce((a,e)=>{const u=e.message?.usage;if(u){a.in+=u.input+u.cacheRead+u.cacheWrite;a.out+=u.output;a.cw+=u.cacheWrite;}const cu=e.type==="compaction"&&e.usage;if(cu){a.sumIn+=cu.input+cu.cacheRead+cu.cacheWrite;a.sumOut+=cu.output}return a},{in:0,out:0,cw:0,sumIn:0,sumOut:0});
  console.log(`\n== ${run}: compaction by ${c.fromHook?"agent":"pi"}, tokensBefore=${c.tokensBefore}, summaryChars=${c.summary.length}, kept=${c.firstKeptEntryId===c.id?"none":"tail"}`);
  console.log(`   turns before/after=${before.length}/${after.length}; first ctx after=${after[0]?.usage?.totalTokens}; re-reads after: ${reads.length} ${JSON.stringify(reads)}`);
  console.log(`   last call before compaction: ${calls([lastBefore]).map(b=>b.name+" "+JSON.stringify(b.arguments).slice(0,60)).join(" | ")}`);
  console.log(`   tokens: agent input total=${sum.in} output=${sum.out} cacheWrite=${sum.cw}; summarizer in=${sum.sumIn} out=${sum.sumOut}`);
}

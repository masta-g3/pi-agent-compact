const fs=require("fs");
const facts={R7:/integer cents/i,R12:/half.?even|banker/i,R19:/before tax|discounted amount/i,"R23 NY400":/NY[^\n]{0,20}400/,"R23 msg":/unknown region: /,"R28 msg":/quantity must be positive/,"R31 fmt":/INV-\d{4}-|INV-<YYYY>|INV-YYYY/,"R31 msg":/sequence overflow/,"R36 msg":/invalid currency/,"user verbatim":/one part per message|without stopping between them/};
for (const run of process.argv.slice(2)) {
  const f=fs.readdirSync(`runs/${run}/sessions`).find(x=>x.endsWith(".jsonl"));
  const l=fs.readFileSync(`runs/${run}/sessions/${f}`,"utf8").trim().split("\n").map(JSON.parse);
  const ci=l.findIndex(e=>e.type==="compaction"); const c=l[ci];
  // What the model sees after compaction: summary + kept tail (Pi) or summary only (agent)
  let visible=c.summary;
  if(c.firstKeptEntryId!==c.id){const k=l.findIndex(e=>e.id===c.firstKeptEntryId); visible+=JSON.stringify(l.slice(k,ci));}
  const hit=k=>facts[k].test(c.summary)?"S":facts[k].test(visible)?"t":"-";
  console.log(run.padEnd(8), Object.keys(facts).map(k=>hit(k)).join(" "), " summary", c.summary.length);
}
console.log("keys:", Object.keys(facts).join(" | "), "\nS=in summary, t=only in kept tail, -=lost");

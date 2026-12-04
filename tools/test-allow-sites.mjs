let rules=[], store={};
globalThis.chrome={declarativeNetRequest:{getDynamicRules:async()=>rules.slice(),updateDynamicRules:async({removeRuleIds,addRules})=>{rules=rules.filter(r=>!removeRuleIds.includes(r.id)).concat(addRules)}},
 storage:{local:{get:async k=>({[k]:store[k]}),set:async o=>Object.assign(store,o)}}};
const b=await import('../overlay/mv3/crucible/bridge.js');
let fails=0; const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c?'':' '+JSON.stringify(x)));if(!c)fails++;};
rules.push({id:5,action:{type:'block'}});
await b.applyAllow(['linkedin.com','youtube.com','www.google.com','bad site','jobzoneonline.com']);
ok('allow rules only for safe non-ad sites', JSON.stringify(rules.filter(r=>r.id>=4000000).map(r=>r.condition.requestDomains[0]))==='["jobzoneonline.com","linkedin.com"]', rules);
ok('allow = own domain only, top priority', rules.filter(r=>r.id>=4000000).every(r=>r.action.type==='allow'&&r.priority===1000000&&r.condition.requestDomains.length===1&&!r.condition.initiatorDomains));
ok('existing block rules untouched', rules.some(r=>r.id===5));
await b.applyAllow(['linkedin.com']);
ok('removed sites lose their rule', rules.filter(r=>r.id>=4000000).length===1);
await b.applyAllow([]);
ok('empty list → no allow rules, blocking intact', rules.filter(r=>r.id>=4000000).length===0 && rules.some(r=>r.id===5));
process.exit(fails?1:0);

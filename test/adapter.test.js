'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const {createRequire}=require('node:module');
const localRequire=createRequire(require.resolve('../main'));const {wrap}=require('../lib/ics-blocks');
async function harness(config,initial,objects=new Map(),options={}){
 let clock=initial,tick;const states=options.states||new Map(),logs=[];const instance={_id:'system.adapter.wastemanager.0',native:structuredClone(config)};let writes=0;
 class FakeDate extends Date {constructor(...args){super(...(args.length?args:[clock]));}}
 class Adapter{constructor(options){assert.equal(options.name,'wastemanager');this.namespace=options.name+'.0';this.config=structuredClone(config);this.log={warn:m=>logs.push(m),error:m=>logs.push(m),info:()=>{}};}on(event,handler){if(event==='unload')this.unload=handler;}setInterval(fn,delay){assert.equal(delay,60000);tick=fn;return 1;}clearInterval(handle){assert.equal(handle,1);assert.ok(tick);tick=undefined;}async getForeignObjectAsync(){return structuredClone(instance);}async setForeignObjectAsync(id,value){instance.native=structuredClone(value.native);writes++;}async getObjectAsync(id){return objects.get(id);}async extendObjectAsync(id,patch){const old=objects.get(id);objects.set(id,{...patch,common:{...old?.common,...patch.common}});}async subscribeStatesAsync(){}async getStateAsync(id){return states.get(id);}async setStateAsync(id,value){states.set(id,value);}}
 const subscription=localRequire('./lib/subscription');
 const context={require:name=>name==='@iobroker/adapter-core'?{Adapter}:name==='./lib/subscription'&&options.download?{...subscription,Subscription:class extends subscription.Subscription{constructor(a){super(a,options.download);}}}:localRequire(name),module:{exports:{}},Date:FakeDate};
 vm.runInNewContext(fs.readFileSync(require.resolve('../main'),'utf8'),context);const adapter=new context.module.exports();await adapter.onReady();return {adapter,states,logs,instance,writes:()=>writes,setTime:v=>clock=v,tick:()=>tick()};
}
test('Täglicher Timer bereinigt genau nach Kalenderwechsel und erhält Einstellungen',async()=>{
 const config=structuredClone(require('../io-package.json').native);config.icsText=wrap(['BEGIN:VEVENT\nDTSTART;VALUE=DATE:20270104\nSUMMARY:Restabfall Grevesmühlen\nEND:VEVENT']);config.customSetting='unverändert';config.manualEntries=[{date:'2027-01-04',type:'rest',title:'Manuell'}];
 const h=await harness(config,new Date(2027,0,4,23,58).getTime());assert.equal(h.writes(),0);h.setTime(new Date(2027,0,4,23,59).getTime());await h.tick();assert.equal(h.writes(),0);h.setTime(new Date(2027,0,5,0,0).getTime());await h.tick();assert.equal(h.writes(),1);
 assert.equal(h.instance.native.manualEntries.length,0);assert.equal(h.instance.native.customSetting,'unverändert');assert.equal(JSON.parse(h.states.get('schedule.json').val).length,0);assert.deepEqual(h.logs,[]);await h.tick();assert.equal(h.writes(),1);
 let callbacks=0;h.adapter.unload(()=>callbacks++);assert.equal(h.adapter.timer,undefined);h.adapter.unload(()=>callbacks++);assert.equal(callbacks,2);
});
test('Deaktivierte Bereinigung lässt gespeicherte Alttermine unverändert',async()=>{
 const cfg=structuredClone(require('../io-package.json').native);cfg.autoCleanup=false;cfg.manualEntries=JSON.stringify([{date:'2020-01-01',type:'rest',title:'Alt'}]);const h=await harness(cfg,new Date(2027,0,4).getTime());assert.equal(h.writes(),0);assert.equal(typeof h.instance.native.manualEntries,'string');assert.deepEqual(h.logs,[]);
});

test('Kopierte Alt-Konfiguration erhält ICS-Typzuweisung, manuelle Korrekturen und Einstellungen',async()=>{
 const config=structuredClone(require('../io-package.json').native);
 config.autoCleanup=false;
 config.bins.forEach((b,i)=>b.id=['rest','gelb','bio','papier'][i]);
 config.icsText='BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//ioBroker//Abfallmanager//DE\nBEGIN:VEVENT\nUID:legacy-explicit-type\nDTSTART;VALUE=DATE:20270104\nSUMMARY:Sonderabholung\nX-ABFALLMANAGER-TYPE:papier\nEND:VEVENT\nEND:VCALENDAR';
 config.manualEntries=JSON.stringify([{date:'2027-01-06',originalDate:'2027-01-05',action:'move',type:'rest',title:'Verschoben'},{date:'2020-01-01',type:'bio',title:'Archiv'}]);
 config.importedEntries=[{date:'2027-01-04',type:'papier',title:'Sonderabholung'}];
 config.daysBefore=7;config.hideHour=20;config.retentionDays=30;
 config.bins.forEach(bin=>bin.enabled=true);config.customSetting='keep';
 const original=structuredClone(config);
 const h=await harness(config,new Date(2027,0,3,12).getTime());
 assert.equal(h.writes(),0);assert.deepEqual(h.instance.native,original);assert.deepEqual(config,original);
 assert.equal(require('../lib/schedule').parseIcs(h.instance.native.icsText).entries[0].uid,'legacy-explicit-type');
 const schedule=JSON.parse(h.states.get('schedule.json').val);
 assert.ok(schedule.some(e=>e.date==='2027-01-04'&&e.type==='papier'));
 assert.ok(schedule.some(e=>e.date==='2027-01-06'&&e.type==='rest'));
 assert.ok(schedule.some(e=>e.date==='2020-01-01'&&e.type==='bio'));
 assert.equal(h.states.get('status.imported').val,1);assert.equal(h.states.get('status.manual').val,2);
 assert.equal(h.states.get('bins.papier.image').val,'/adapter/wastemanager/papier.png');
 assert.ok(JSON.parse(h.states.get('display.json').val).every(e=>e.image.startsWith('/adapter/wastemanager/')));
 assert.deepEqual(h.logs,[]);
});

test('Repair existing metadata, retain history settings and warn on invalid IDs', async () => {
 const config=structuredClone(require('../io-package.json').native);
 config.bins.push({id:'invalid.id',enabled:true});
 const objects=new Map([['cleanup.trigger',{type:'state',common:{read:true,custom:{history:true}}}]]);
 const {logs,states}=await harness(config,Date.now(),objects);
 const trigger=objects.get('cleanup.trigger').common;
 assert.equal(trigger.read,false);
 assert.equal(trigger.write,true);
 assert.equal(trigger.role,'button');
 assert.equal(trigger.custom.history,true);
 assert.equal(objects.get('bins').type,'folder');
 assert.equal(objects.get('bins.yellow').type,'channel');
 assert.equal(objects.get('display.visible').common.role,'indicator');
 assert.ok(!states.has('bins.invalid.id.visible'));
 assert.match(logs.join(' '),/Skipping invalid bin ID/);
});

test('Legacy paths remain live across starts without overwriting separate bins',async()=>{
 const config=structuredClone(require('../io-package.json').native);
 config.autoCleanup=false;
 config.bins.forEach((b,i)=>b.id=['rest','gelb','bio','papier'][i]);
 config.manualEntries=[{date:'2027-01-02',type:'gelb',title:'New'}];
 const now=new Date(2027,0,1).getTime();
 for(let i=0;i<2;i++){
  const h=await harness(config,now);
  assert.equal(h.writes(),0);
  for(const [a,b] of Object.entries({rest:'residual',gelb:'yellow',bio:'organic',papier:'paper'})){
   for(const prop of ['visible','date'])assert.equal(h.states.get(`bins.${a}.${prop}`).val,h.states.get(`bins.${b}.${prop}`).val);
   assert.deepEqual(fs.readFileSync(require.resolve('../www/'+a+'.png')),fs.readFileSync(require.resolve('../www/'+b+'.png')));
  }
 }
 config.bins.push({id:'yellow',enabled:true,name:'Other'});
 const h=await harness(config,now);
 assert.equal(h.states.get('bins.yellow.visible').val,false);
 assert.equal(h.states.get('bins.gelb.visible').val,true);
});

test('Issues #21/#22: separate next dates at 7 and 30 days, color and unchanged global next states', async () => {
 const cfg=structuredClone(require('../io-package.json').native); cfg.bins.forEach(b=>b.enabled=true);cfg.bins[2].color='#12ab34';cfg.daysBefore=30;cfg.autoCleanup=false;
 cfg.manualEntries=[{date:'2027-01-02',type:'residual'},{date:'2027-01-06',type:'yellow'},{date:'2027-01-14',type:'organic'},{date:'2027-01-31',type:'paper'},{date:'2027-01-04',type:'residual'}];
 const now=new Date(2027,0,1,12).getTime();
 const h=await harness(cfg,now); const displayed=JSON.parse(h.states.get('display.json').val);
 assert.deepEqual(displayed.map(e=>[e.type,e.date]),[['residual','2027-01-02'],['yellow','2027-01-06'],['organic','2027-01-14'],['paper','2027-01-31']]);
 assert.equal(displayed[2].color,'#12ab34');assert.equal(h.states.get('bins.organic.color').val,'#12ab34');
 assert.equal(h.states.get('next.date').val,'2027-01-02');assert.deepEqual(JSON.parse(h.states.get('next.types').val),['residual']);
 const short=await harness({...cfg,daysBefore:7},now);assert.equal(short.states.get('display.count').val,2);
 const cutoff=await harness(cfg,new Date(2027,0,2,18).getTime());assert.equal(cutoff.states.get('bins.residual.date').val,'2027-01-04');
 const disabled=structuredClone(cfg);disabled.bins[2].enabled=false;const d=await harness(disabled,now);assert.equal(d.states.get('display.count').val,3);assert.equal(d.states.get('bins.organic.visible').val,false);
});


test('URL mode publishes subscribed dates in adapter states, refreshes them, and keeps the file and manual corrections',async()=>{
 const cfg=structuredClone(require('../io-package.json').native);cfg.icsSource='url';cfg.icsUrl='https://example.test/ics';cfg.daysBefore=30;cfg.icsRefreshMinutes=15;cfg.bins.forEach(b=>b.enabled=true);
 const ev=(date,title)=>`BEGIN:VEVENT\nDTSTART;VALUE=DATE:${date}\nSUMMARY:${title}\nEND:VEVENT`;
 cfg.icsText=wrap([ev('20261231','Restabfall')]);cfg.manualEntries=[{date:'2027-01-08',type:'yellow'},{date:'2027-01-04',type:'residual',action:'cancel'}];
 let feed=wrap([ev('20270104','Restabfall'),ev('20270120','Bioabfall')]);let fail=false;
 const download=async()=>{if(fail)throw Error('offline');return feed;};
 const time=new Date(2027,0,1,12).getTime();const h=await harness(cfg,time,new Map(),{download});
 const entries=()=>JSON.parse(h.states.get('display.json').val).map(e=>[e.type,e.date]);
 assert.deepEqual(entries(),[['yellow','2027-01-08'],['organic','2027-01-20']]);assert.equal(h.writes(),0);assert.equal(h.instance.native.icsText,cfg.icsText);
 feed=wrap([ev('20270104','Restabfall'),ev('20270130','Papier')]);h.adapter.subscription.lastAttempt-=15*60000;await h.tick();assert.deepEqual(entries(),[['yellow','2027-01-08'],['paper','2027-01-30']]);
 fail=true;h.adapter.subscription.lastAttempt-=15*60000;await h.tick();assert.deepEqual(entries(),[['yellow','2027-01-08'],['paper','2027-01-30']]);assert.ok(h.states.get('feed.error').val);
 const restarted=await harness(cfg,time,new Map(),{download,states:h.states});assert.equal(restarted.states.get('display.count').val,2);assert.equal(restarted.writes(),0);assert.deepEqual(restarted.instance.native.manualEntries,cfg.manualEntries);
});

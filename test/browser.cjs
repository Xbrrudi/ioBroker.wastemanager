'use strict';
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {createRequire}=require('node:module');
const {chromium}=require('playwright');
const reportDir=process.env.TEST_OUTPUT_DIR||path.resolve(process.cwd(),'test-results');fs.mkdirSync(reportDir,{recursive:true});
const runtime=process.env.IOBROKER_TEST_ROOT||path.resolve(__dirname,'../../runtime');const req=createRequire(path.join(runtime,'package.json'));const {Client}=req('@iobroker/db-objects-redis');const conf=JSON.parse(fs.readFileSync(path.join(runtime,'iobroker-data/iobroker.json')));
const logger={info:()=>{},debug:()=>{},silly:()=>{},warn:console.log,error:console.error};
(async()=>{
 let db;await new Promise(resolve=>db=new Client({connection:conf.objects,logger,connected:resolve}));
 const read=()=>db.getObjectAsync('system.adapter.wastemanager.0');
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});const page=await b.newPage({locale:'de-DE',viewport:{width:1440,height:1000}});const problems=[];page.on('pageerror',e=>problems.push(e.message));page.on('console',m=>{if(['error','warning'].includes(m.type()))problems.push(m.type()+': '+m.text());});
 const checks=[];const ok=msg=>{checks.push(msg);console.log('OK',msg);};
 try{
 let obj=await read();obj.native={...obj.native,icsText:'',manualEntries:[],autoCleanup:true,retentionDays:7,daysBefore:6,preservedSetting:'update-test'};await db.setObjectAsync(obj._id,obj);
 await page.goto('http://127.0.0.1:18081/#tab-instances/config/system.adapter.wastemanager.0');await page.locator('.abfall-panel').waitFor(); await page.waitForTimeout(1000);
 if(await page.getByRole('button',{name:'Ok',exact:true}).count()){await page.getByLabel('Diese Tipps beim Start nicht mehr anzeigen').check();await page.getByRole('button',{name:'Ok',exact:true}).click();}
 await page.getByRole('heading',{name:'ICS-Datei direkt importieren'}).waitFor();assert.equal(page.frames().length,1);ok('Native GUI API 2 lädt im Admin 8.3.5 ohne iframe');
 const input=page.getByLabel('ICS-Datei',{exact:true});const fixture=path.join(__dirname,'fixtures/grevesmuehlen.ics');const conflict=path.join(__dirname,'fixtures/grevesmuehlen-konflikte.ics');
 const confirm=()=>page.getByRole('button',{name:'Import bestätigen und in Entwurf übernehmen'}).click();
 await input.setInputFiles(fixture);await page.getByText('4 neue Termine · 0 Duplikate · 0 Konflikte').waitFor();assert.equal((await read()).native.icsText,'');await page.screenshot({path:path.join(reportDir,'admin8-import.png'),fullPage:true});
 await page.getByRole('button',{name:'Import verwerfen'}).click();assert.equal((await read()).native.icsText,'');ok('Vorschau und Verwerfen schreiben keine Daten');
 await input.setInputFiles(fixture);await confirm();await page.getByRole('status').waitFor();assert.equal((await read()).native.icsText,'');ok('Bestätigter Import bleibt bis Admin-Speichern im Entwurf');
 await input.setInputFiles(fixture);await page.getByText('0 neue Termine · 4 Duplikate · 0 Konflikte').waitFor();await confirm();ok('Zweiter Dateiimport erkennt vier Duplikate');
 await input.setInputFiles(conflict);await page.getByText('1 neue Termine · 0 Duplikate · 2 Konflikte').waitFor();assert.ok(await page.getByRole('button',{name:'Import bestätigen und in Entwurf übernehmen'}).isDisabled());
 await page.getByLabel('Konflikt 1',{exact:true}).selectOption('skip');await page.getByLabel('Konflikt 2',{exact:true}).selectOption('add');await confirm();ok('Konflikte blockieren Bestätigung; Überspringen und Ergänzen funktionieren');
 const changed=fs.readFileSync(conflict,'utf8').replace('Restabfall Grevesmühlen geändert','Restabfall Grevesmühlen NEU').replace('Wertstoff Sonderabfuhr Grevesmühlen','Wertstoff Grevesmühlen NEU');
 await input.setInputFiles({name:'grevesmuehlen-ersetzen.ics',mimeType:'text/calendar',buffer:Buffer.from(changed)});await page.getByLabel('Nächste Entscheidung auf alle Konflikte anwenden').check();await page.getByLabel('Konflikt 1',{exact:true}).selectOption('replace');assert.equal(await page.getByLabel('Konflikt 2',{exact:true}).inputValue(),'replace');await confirm();ok('Überschreiben und Entscheidung auf alle Konflikte');
 await page.getByRole('tab',{name:'Termine / Korrekturen'}).click();await page.getByRole('heading',{name:'Alle Termine / Korrekturen (5)'}).waitFor();
 const rows=await page.locator('.abfall-panel tbody tr td:first-child').allTextContents();assert.deepEqual(rows,[...rows].sort());ok('Gemeinsame chronologische Terminliste');
 await page.getByRole('button',{name:'Termin hinzufügen',exact:true}).click();await page.getByLabel('Datum',{exact:true}).fill('2027-01-01');await page.getByLabel('Tonne',{exact:true}).selectOption('organic');await page.getByLabel('Beschreibung',{exact:true}).fill('Manuell Grevesmühlen');await page.getByRole('button',{name:'Änderung bestätigen',exact:true}).click();await page.getByRole('heading',{name:'Alle Termine / Korrekturen (6)'}).waitFor();assert.equal((await read()).native.manualEntries.length,0);
 let row=page.locator('.abfall-panel tbody tr').filter({hasText:'Manuell Grevesmühlen'});await row.getByRole('button',{name:'Bearbeiten / Verschieben'}).click();await page.getByLabel('Datum',{exact:true}).fill('2027-02-01');await page.getByLabel('Beschreibung',{exact:true}).fill('Manuell verschoben');await page.getByRole('button',{name:'Änderung bestätigen',exact:true}).click();ok('Manuellen Termin hinzufügen, bearbeiten und verschieben');
 row=page.locator('.abfall-panel tbody tr').filter({hasText:'Restabfall Grevesmühlen NEU'});await row.getByRole('button',{name:'Bearbeiten / Verschieben'}).click();await page.getByLabel('Datum',{exact:true}).fill('2027-02-02');await page.getByLabel('Tonne',{exact:true}).selectOption('paper');await page.getByLabel('Beschreibung',{exact:true}).fill('Papier Sondertermin');await page.getByRole('button',{name:'Änderung bestätigen',exact:true}).click();ok('ICS-Termin verschieben und Tonnenart ändern');
 row=page.locator('.abfall-panel tbody tr').filter({hasText:'Manuell verschoben'});await row.getByRole('button',{name:'Löschen',exact:true}).click();await row.getByRole('button',{name:'Abbrechen',exact:true}).click();assert.equal(await row.count(),1);await row.getByRole('button',{name:'Löschen',exact:true}).click();await row.getByRole('button',{name:'Löschen bestätigen'}).click();await page.getByRole('heading',{name:'Alle Termine / Korrekturen (5)'}).waitFor();ok('Löschen erst nach Bestätigung; Abbrechen erhält den Termin');
 await page.locator('button').filter({hasText:/^Speichern$/}).click();await page.waitForTimeout(1200);obj=await read();assert.match(obj.native.icsText,/Papier Sondertermin/);assert.equal(obj.native.retentionDays,7);assert.equal(obj.native.daysBefore,6);assert.equal(obj.native.preservedSetting,'update-test');ok('Admin-Speichern persistiert Termine und erhält Einstellungen');
 await page.screenshot({path:path.join(reportDir,'admin8-termine.png'),fullPage:true});
 await page.reload();await page.waitForTimeout(1000);if(await page.getByRole('button',{name:'Ok',exact:true}).count())await page.getByRole('button',{name:'Ok',exact:true}).click();await page.getByRole('tab',{name:'Termine / Korrekturen'}).click();await page.getByRole('heading',{name:'Alle Termine / Korrekturen (5)'}).waitFor();assert.ok(await page.locator('.abfall-panel tbody tr').filter({hasText:'Papier Sondertermin'}).count());ok('Gespeicherte Änderungen überstehen Neuladen');
 const saved=await read();const large=structuredClone(saved);large.native.manualEntries=Array.from({length:30},(_,i)=>({date:'2027-03-'+String(i+1).padStart(2,'0'),type:'rest',title:'Seitentest '+i}));await db.setObjectAsync(large._id,large);await page.reload();await page.getByRole('tab',{name:'Termine / Korrekturen'}).click();await page.getByRole('heading',{name:'Alle Termine / Korrekturen (35)'}).waitFor();assert.equal(await page.locator('.abfall-panel tbody tr').count(),25);await page.getByRole('button',{name:'Weiter',exact:true}).click();assert.equal(await page.locator('.abfall-panel tbody tr').count(),10);const scrolls=await page.locator('.abfall-panel, .abfall-panel *').evaluateAll(els=>els.filter(e=>['auto','scroll'].includes(getComputedStyle(e).overflowY)||['auto','scroll'].includes(getComputedStyle(e).overflowX)).length);assert.equal(scrolls,0);await db.setObjectAsync(saved._id,saved);ok('Seitennavigation mit 35 Terminen; kein verschachtelter Scrollbereich');
 for(const width of [360,768,1440]){

  for(const name of ['Allgemein / ICS','Tonnenarten','Termine / Korrekturen','Anzeige in VIS 2']){
   await page.setViewportSize({width:1440,height:900});
   await page.getByRole('tab',{name}).click();
   await page.setViewportSize({width,height:900});
   await page.waitForTimeout(300);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,name+' at '+width);
   for(const panel of await page.locator('.abfall-panel').all()){
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),name+' panel at '+width);
   }
  }
 }
 ok('Alle vier Admin-Tabs bei 360, 768 und 1440 Pixeln');
 assert.deepEqual(problems,[]);ok('Keine Browserfehler oder Konsolenwarnungen');
 fs.writeFileSync(path.join(reportDir,'browser-test.json'),JSON.stringify({date:new Date().toISOString(),checks,problems},null,2));
 }catch(e){console.log('FAIL BODY',await page.locator('body').innerText());throw e;}finally{await b.close();await db.destroy();}
})().catch(e=>{console.error(e);process.exitCode=1;});

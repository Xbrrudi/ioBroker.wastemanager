'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {parseIcs,resolve,parseManual}=require('../lib/schedule');
const bins=require('../lib/default-bins.json');
test('Admin controls, custom panels, news and VIS dictionaries cover all languages',async()=>{
 const locales='en de ru pt nl fr it es pl uk zh-cn'.split(' ');
 const config=require('../admin/jsonConfig.json');
 assert.equal(config.i18n,true);
 const en=require('../admin/i18n/en.json');
 const vis=(await import('../src-widgets-jsvite/src/translations.js')).default;
 const keys=[...JSON.stringify(config).matchAll(/"(?:title|label|text)":"([^"]+)"/g)].map(m=>m[1]);
 const panel=fs.readFileSync(require.resolve('../src-admin/src/Components.jsx'),'utf8');
 for(const [,key] of panel.matchAll(/this\.t\('([^']+)'\)/g))keys.push('wm_'+key);
 for(const key of keys)assert.ok(en[key],key);
 for(const locale of locales){
  const admin=require('../admin/i18n/'+locale+'.json');
  for(const [src,dest] of [[en,admin],[vis.en,vis[locale]]]){
   assert.deepEqual(Object.keys(dest).sort(),Object.keys(src).sort());
   for(const key of Object.keys(src))assert.ok(dest[key].trim(),key);
  }
  assert.ok(require('../io-package.json').common.news[require('../package.json').version][locale]);
 }
});
test('Legacy ICS, cancel and move work with English IDs and retain literal titles',()=>{
 const text='BEGIN:VEVENT\nDTSTART:20270101\nSUMMARY:Delete\nX-ABFALLMANAGER-TYPE:gelb\nEND:VEVENT';
 const imported=parseIcs(text).entries;
 const correction={date:'2027-01-01',type:'yellow',action:'cancel'};
 assert.deepEqual(resolve([...imported,...parseManual([correction])],bins),[]);
 const moved={...correction,type:'gelb',originalDate:correction.date,date:'2027-01-02',action:'move',title:'New'};
 assert.deepEqual(resolve([...imported,...parseManual(JSON.stringify([moved]))],bins),[{date:moved.date,type:'yellow',source:'manual',title:'New'}]);
 assert.equal(resolve([{title:'ReStMu\u0308ll'}],bins)[0].type,'residual');
});

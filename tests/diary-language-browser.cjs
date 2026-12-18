'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const main='http://satellite-diary.test';
const key='asfdiario';
const legacy=[{data:'2026-09-04',praia:'Synthetic point 1 < 2 & > 0',tam:'0,5–1 m (marol)',vento:'Fraco/variável',mare:'Enchendo',prancha:'Longboard (9\'+)',dur:58,ondas:9,nota:8,obs:'Wave 1 < wave 2 & wave 3 > 0;\nwind, calm',unknown:{keep:'yes'}}];
const css=process.env.ASF_DIARY_STYLE_FIXTURE;
const shared=process.env.ASF_DIARY_SCRIPT_FIXTURE;
function expectedCSV(rows){
 return ['data;praia;tamanho;vento;mare;prancha;duracao_min;ondas;nota;obs',...rows.map(r=>[r.data,r.praia,r.tam||'',r.vento||'',r.mare||'',r.prancha||'',r.dur,r.ondas,r.nota||'',(r.obs||'').replace(/[\n,;]/g,' ')].join(';'))].join('\n');
}
async function context(browser,width,seed=JSON.stringify(legacy),mode='ok'){
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',acceptDownloads:true});
 ctx.writes=[];
 await ctx.addInitScript(({key,seed,mode})=>{
  if(location.origin!=='http://satellite-diary.test')return;
  if(seed!==null)localStorage.setItem(key,seed);
  const read=Storage.prototype.getItem,write=Storage.prototype.setItem;
  if(mode==='read-blocked')Storage.prototype.getItem=function(k){if(k===key)throw new DOMException('Synthetic','SecurityError');return read.call(this,k);};
  if(mode==='write-blocked')Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('Synthetic','QuotaExceededError');return write.call(this,k,v);};
 },{key,seed,mode});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(!['GET','HEAD'].includes(r.request().method())){ctx.writes.push(r.request().method());return r.abort();}
  if(u.origin==='https://asf.surf'&&u.pathname==='/asf-standard.css'&&css)return r.fulfill({path:css,contentType:'text/css'});
  if(u.origin==='https://asf.surf'&&u.pathname==='/asf-standard.js'&&shared)return r.fulfill({path:shared,contentType:'application/javascript'});
  if(u.origin!==main)return r.abort();
  if(u.pathname!=='/'&&u.pathname!=='/index.html')return r.fulfill({status:404,body:'Not found'});
  return r.fulfill({path:path.join(root,'index.html'),contentType:'text/html; charset=utf-8'});
 });
 return ctx;
}
async function labels(page,lang){
 const en=lang==='en';
 assert.equal(await page.locator('html').getAttribute('lang'),lang);
 assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),'https://diario.asf.surf/');
 assert.equal(await page.locator('.diario-idioma a[aria-current="page"]').getAttribute('hreflang'),lang);
 assert(await page.getByRole('heading',{name:en?'📝 ASF Surf Journal':'📝 ASF Diário',exact:true}).isVisible());
 assert(await page.getByRole('heading',{name:en?'📖 How to use your surf journal':'📖 Como usar seu diário (passo a passo)',exact:true}).isVisible());
 assert(await page.getByRole('heading',{name:en?'Frequently asked questions':'Perguntas frequentes',exact:true}).isVisible());
 assert(await page.getByLabel(en?'Notes':'Anotações',{exact:true}).isVisible());
 assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth>innerWidth+1,document.body.scrollWidth>innerWidth+1]),[false,false]);
}
async function change(page,lang){
 const link=page.locator('.diario-idioma a[hreflang="'+lang+'"]');
 await link.focus();assert(await link.evaluate(e=>document.activeElement===e));
 await page.keyboard.press('Enter');await page.locator('html[lang="'+lang+'"]').waitFor({state:'attached'});
 await labels(page,lang);
}
async function downloaded(page,name,filename,expected){
 const waiting=page.waitForEvent('download');await page.getByRole('button',{name,exact:true}).press('Enter');const d=await waiting;
 assert.equal(d.suggestedFilename(),filename);assert.equal(fs.readFileSync(await d.path(),'utf8'),expected);
}
async function file(page,payload){
 await page.locator('#impFile').setInputFiles({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(payload)});
}
const onlyText=async page=>{
 assert.match(await page.locator('#lista').innerText(),/Synthetic point 1 < 2 & > 0/);
 assert.match(await page.locator('#lista').innerText(),/Wave 1 < wave 2 & wave 3 > 0/);
 assert.equal(await page.locator('#lista .reg strong').first().textContent(),legacy[0].praia);
};
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,1280]){
   const ctx=await context(browser,width);
   try{
    const p=await ctx.newPage();assert.equal((await p.goto(main+'/?lang=en&probe=1#guide')).status(),200);
    await labels(p,'en');await onlyText(p);
    assert.match(await p.locator('#lista').innerText(),/Rising tide/);
    assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),JSON.stringify(legacy));
    await p.getByLabel('Notes',{exact:true}).fill('Synthetic unsaved 3 < 7 & 8 > 2');
    await p.getByLabel('Tide',{exact:true}).selectOption({label:'Falling tide'});
    await p.getByLabel('Wave height',{exact:true}).selectOption({label:'0.5–1 m (small swell)'});
    await p.getByLabel('Date',{exact:true}).fill('2026-11-05');
    await change(p,'pt-BR');assert.match(p.url(),/\?probe=1#guide$/);
    assert.equal(await p.locator('#mare option:checked').innerText(),'Vazando');
    await change(p,'en');assert.equal(new URL(p.url()).hash,'#guide');
    assert.equal(await p.getByLabel('Notes',{exact:true}).inputValue(),'Synthetic unsaved 3 < 7 & 8 > 2');
    assert.equal(await p.locator('#data').inputValue(),'2026-11-05');
    if(width===390){
     await downloaded(p,'⬇ Export CSV','asf-diario.csv',expectedCSV(legacy));
     await downloaded(p,'⬇ JSON backup','asf-diario-backup.json',JSON.stringify(legacy,null,2));
     await p.getByRole('button',{name:'Save session',exact:true}).press('Enter');
     const all=JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key));
     assert.deepEqual(all,[{data:'2026-11-05',praia:'—',tam:'0,5–1 m (marol)',vento:'',mare:'Vazando',prancha:'',dur:0,ondas:0,nota:null,obs:'Synthetic unsaved 3 < 7 & 8 > 2'},...legacy]);
     await p.locator('#lista .reg').first().getByRole('button',{name:/Delete session:/}).press('Enter');
     assert.deepEqual(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)),legacy);
     await file(p,'[false]');
     await p.getByText('Invalid file.',{exact:true}).waitFor({state:'visible'});
     assert.deepEqual(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)),legacy);
     const other=[{...legacy[0],dur:73,unknown:{keep:'also'}}];
     await file(p,JSON.stringify(other));
     await p.getByText('Backup restored: 1 session.',{exact:true}).waitFor({state:'visible'});
     assert.deepEqual(JSON.parse(await p.evaluate(k=>localStorage.getItem(k),key)),other);
     await downloaded(p,'⬇ JSON backup','asf-diario-backup.json',JSON.stringify(other,null,2));
     await change(p,'pt-BR');
     await downloaded(p,'⬇ Exportar CSV','asf-diario.csv',expectedCSV(other));
    }
    assert.deepEqual(ctx.writes,[]);
    console.log('PASS published UI language and legacy storage semantics at',width,'px.');
   }finally{await ctx.close();}
  }
  for(const [mode,seed] of [['ok','not valid JSON'],['read-blocked',JSON.stringify(legacy)],['write-blocked',JSON.stringify(legacy)]]){
   const ctx=await context(browser,390,seed,mode);
   try{
    const p=await ctx.newPage();await p.goto(main+'/?lang=en'); await labels(p,'en');
    if(mode!=='write-blocked'){
     assert.match(await p.locator('#diario-aviso').innerText(),/Storage is blocked or unreadable/);
     for(const el of await p.locator('button.sec,button.salvar,#impFile').all())assert(await el.isDisabled());
     await change(p,'pt-BR');
     assert.match(await p.locator('#diario-aviso').innerText(),/Armazenamento bloqueado ou ilegível/);
     if(mode==='ok')assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),seed);
    }else{
     await p.getByLabel('Notes',{exact:true}).fill('Synthetic pending text');
     await p.getByRole('button',{name:'Save session',exact:true}).press('Enter');
     assert.match(await p.locator('#diario-aviso').innerText(),/could not save/);
     assert.equal(await p.getByLabel('Notes',{exact:true}).inputValue(),'Synthetic pending text');
     await file(p,JSON.stringify([]));
     await p.getByText(/could not restore/).waitFor({state:'visible'});
     assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),seed);
     assert.equal(await p.locator('#lista .reg').count(),1);
    }
    assert.deepEqual(ctx.writes,[]);
    console.log('PASS storage fallback:',mode,mode==='ok'?'with corrupt seed':'');
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

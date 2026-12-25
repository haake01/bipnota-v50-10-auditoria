'use strict';
/* Fechamento v50.10 (sem V50.11): jornada REAL pela UI (sem semear
   localStorage) + falhas de integridade G/H/I/J. Chromium real. */
const fs=require('fs'),path=require('path'),http=require('http'),os=require('os');
const raiz=path.join(__dirname,'..'),pwa=path.join(raiz,'pwa/app');
let chromium;try{chromium=require(process.env.BIPNOTA_PLAYWRIGHT_PATH||'/tmp/bipnota-v508-tools/node_modules/playwright-core').chromium}catch(e){console.log('BLOCKED_EXTERNAL playwright '+e.message);process.exit(3)}
const tipos={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(new URL(req.url,'http://x').pathname);
 if(p.endsWith('/'))p+='index.html';const f=path.join(pwa,p);
 if(!f.startsWith(pwa)||!fs.existsSync(f)){res.writeHead(404);return res.end('404')}
 res.writeHead(200,{'Content-Type':tipos[path.extname(f)]||'application/octet-stream','Service-Worker-Allowed':'/'});fs.createReadStream(f).pipe(res)});
const R=[];const t=(id,n,ok,ev)=>R.push({id,nome:n,status:ok?'PASS':'FAIL',ev:String(ev||'')});
function chaveUF(cod,seq){let b=cod+'2612'+'12345678000195'+'65'+'001'+String(seq).padStart(9,'0')+'1'+'12345678';let s=0,p=2;for(let i=42;i>=0;i--){s+=+b[i]*p;p=p===9?2:p+1}let dv=11-(s%11);if(dv>=10)dv=0;return b+dv}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
 const proxy=process.env.https_proxy||process.env.HTTPS_PROXY;
 const browser=await chromium.launch({args:['--no-sandbox'],...(proxy?{proxy:{server:proxy,bypass:'127.0.0.1,localhost'}}:{})});
 const ctx=await browser.newContext({acceptDownloads:true});const page=await ctx.newPage();
 /* simula PWA instalada (display-mode standalone), como no celular */
 await page.addInitScript(()=>{const orig=window.matchMedia.bind(window);
   window.matchMedia=q=>/display-mode:\s*standalone/.test(q)?{matches:true,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}:orig(q);});
 const locais={'tesseract.min.js':'/tmp/bipnota-v508-tools/node_modules/tesseract.js/dist/tesseract.min.js','worker.min.js':'/tmp/bipnota-v508-tools/node_modules/tesseract.js/dist/worker.min.js','por.traineddata.gz':'/tmp/tessdata/por.traineddata.gz'};
 await ctx.route('**cdn.jsdelivr.net**',async(route)=>{const nome=route.request().url().split('/').pop().split('?')[0];let arq=locais[nome];
  if(!arq&&nome.startsWith('tesseract-core'))arq='/tmp/bipnota-v508-tools/node_modules/tesseract.js-core/'+nome;
  if(arq&&fs.existsSync(arq))return route.fulfill({path:arq});return route.abort()});
 /* servidor de licencas mockado (rede externa nao e o objeto do teste) */
 await page.route('**licencas.php**',route=>route.fulfill({contentType:'application/json',
   body:JSON.stringify({ok:true,licenca_id:'LIC-TESTE',titular_id:'T1',segredo:'x',tipo:'comum',expira_em:'2027-01-24'})}));
 const erros=[];page.on('console',m=>{if(m.type()==='error')erros.push(m.text().slice(0,140))});
 page.on('dialog',d=>d.accept());
 page.on('pageerror',e=>erros.push('pageerror '+String(e.message).slice(0,140)));
 const estado=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('bipnota-mvp-v1')||'{"compras":[]}'));

 /* ===== UI1: abrir (inicio visivel, sem semear localStorage) ===== */
 await page.goto(base,{waitUntil:'load'});await page.waitForTimeout(1800);
 const ui1txt=await page.evaluate(()=>document.body.innerText);
 let e0=await estado();
 t('UI1','UI abrir inicio v50.10 sem semear localStorage',ui1txt.includes('v50.10-SC')&&ui1txt.includes('TOTAL DO MÊS'),'comprasIniciais='+((e0.compras||[]).length)+' (recuperacao do app)');

 /* ===== UI2: registrar QR colado (SC sintetico) -> pendente ===== */
 await page.click('.abas button[data-view="registrar"]');await page.waitForTimeout(400);
 await page.fill('#inputQrManual',chaveUF('42',123));
 await page.click('#btnQrManual');await page.waitForTimeout(800);
 let e=await estado();const cQr=e.compras.find(c=>c.chaveNfce===chaveUF('42',123));
 t('UI2','UI colar chave SC -> pendente fora do saldo',!!cQr&&cQr.pendente&&cQr.total===0,JSON.stringify(cQr&&{p:cQr.pendente,t:cQr.total,totalCompras:e.compras.length}));

 /* ===== UI3: inicio -> selecionar pendente -> importar PNG -> OCR ===== */
 await page.click('.abas button[data-view="inicio"]');await page.waitForTimeout(500);
 let chooserP=page.waitForEvent('filechooser',{timeout:10000});
 await page.click('[data-print-sefaz]');
 let chooser=await chooserP;
 await chooser.setFiles(path.join(__dirname,'fixture-danfe-sintetico.png'));
 await page.waitForFunction(()=>{const v=JSON.parse(localStorage.getItem('bipnota-mvp-v1'));return v.compras.some(c=>c.total===35&&c.fonteDados==='ocr')},{timeout:120000});
 e=await estado();
 const cPng=e.compras.find(c=>c.chaveNfce===chaveUF('42',123));
 t('UI3','UI pendente->print PNG->OCR total 35 fonte=ocr',cPng.total===35&&cPng.fonteDados==='ocr'&&!cPng.pendente&&(cPng.itens||[]).length>=3,JSON.stringify({t:cPng.total,f:cPng.fonteDados,itens:(cPng.itens||[]).map(i=>i.valor)}));

 /* ===== UI4: segunda nota JPG pela UI ===== */
 await page.click('.abas button[data-view="registrar"]');await page.waitForTimeout(400);
 await page.fill('#inputQrManual',chaveUF('42',124));
 await page.click('#btnQrManual');await page.waitForTimeout(800);
 await page.click('.abas button[data-view="inicio"]');await page.waitForTimeout(500);
 chooserP=page.waitForEvent('filechooser',{timeout:10000});
 await page.click('[data-print-sefaz]');
 chooser=await chooserP;
 await chooser.setFiles(path.join(__dirname,'fixture-danfe-sintetico.jpg'));
 await page.waitForFunction(()=>{const v=JSON.parse(localStorage.getItem('bipnota-mvp-v1'));return v.compras.filter(c=>c.chaveNfce).length===2&&v.compras.filter(c=>c.chaveNfce).every(c=>c.total===35)},{timeout:120000});
 e=await estado();
 t('UI4','UI segunda nota print JPG->OCR 35 fonte=ocr',e.compras.filter(c=>c.chaveNfce).length===2&&e.compras.filter(c=>c.chaveNfce).every(c=>c.total===35&&c.fonteDados==='ocr'),e.compras.map(c=>c.total+'/'+c.fonteDados).join(','));

 /* ===== UI5: historico pela UI + reload ===== */
 await page.click('.abas button[data-view="historico"]');await page.waitForTimeout(600);
 const histTxt=await page.evaluate(()=>document.querySelector('#listaHistorico').innerText);
 await page.reload({waitUntil:'load'});await page.waitForTimeout(1500);
 e=await estado();
 t('UI5','UI historico mostra OCR + reload persiste 2 notas OCR',/OCR/i.test(histTxt)&&e.compras.filter(c=>c.chaveNfce).length===2&&e.compras.filter(c=>c.chaveNfce).every(c=>c.total===35),histTxt.slice(0,120).replace(/\n/g,' | '));

 /* ===== UI6: CSV + backup pelos botoes (download real) ===== */
 await page.click('.abas button[data-view="familia"]');await page.waitForTimeout(600);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bipnota-ui-'));
 let dlP=page.waitForEvent('download',{timeout:15000});
 await page.evaluate(()=>document.querySelector('#btnExportarCsv').scrollIntoView());await page.click('#btnExportarCsv');let dl=await dlP;
 const csvPath=path.join(tmp,'rel.csv');await dl.saveAs(csvPath);
 const csv=fs.readFileSync(csvPath,'utf8');
 dlP=page.waitForEvent('download',{timeout:15000});
 await page.click('#btnExportar');dl=await dlP;
 const bkPath=path.join(tmp,'backup.json');await dl.saveAs(bkPath);
 const bk=JSON.parse(fs.readFileSync(bkPath,'utf8'));
 const bkCompras=bk.compras||(bk.estado&&bk.estado.compras)||[];
 t('UI6','UI CSV download fonte OCR + backup JSON 2 compras 35,00',csv.includes('Extraído por OCR')&&csv.includes('35,00')&&bkCompras.filter(c=>c.chaveNfce).length===2&&bkCompras.filter(c=>c.chaveNfce).every(c=>Math.round(c.total*100)===3500),'csvOCR='+csv.includes('Extraído por OCR')+' backupCompras='+bkCompras.length);
 fs.rmSync(tmp,{recursive:true,force:true});

 /* ===== J: autodiagnostico nao altera compras reais ===== */
 const antes=JSON.stringify((await estado()).compras);
 await page.click('.abas button[data-view="inicio"]');await page.waitForTimeout(500);
 await page.click('#btnAutodiagnosticoBeta');await page.waitForTimeout(2000);
 const depois=JSON.stringify((await estado()).compras);
 const diag=await page.evaluate(async()=>{const r=window.__bipnotaUltimoAutodiagnostico;
   const cache=await caches.open('bipnota-share-fallback');const keys=await cache.keys();
   return {resumo:r&&r.resumo,notas:r&&r.notas.length,sint:keys.filter(k=>k.url.includes('autodiag')).length}});
 t('J','Autodiagnostico Beta: sintetico limpo, compras reais intactas',antes===depois&&diag.sint===0&&diag.notas===2,JSON.stringify(diag)+' intactas='+(antes===depois));

 /* ===== Falhas de integridade (fixtures de documento, nao UI) ===== */
 const TXT='MERCADO TESTE\nARROZ (Codigo: 1) Total Vl. 24,90\nFEIJAO (Codigo: 2) Total Vl. 8,49\nCAFE (Codigo: 3) Total Vl. 5,49\nDESCONTO 3,88\nVALOR TOTAL 35,00';
 async function semearDoc(idCompra,idDoc){
   await page.evaluate(async([idCompra,idDoc,txt,chave])=>{
     const v=JSON.parse(localStorage.getItem('bipnota-mvp-v1'));
     v.compras=[{id:idCompra,usuario:'Titular',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',origem:'qr',chaveNfce:chave,pagamento:'Outro'}];
     localStorage.setItem('bipnota-mvp-v1',JSON.stringify(v));
     await caches.delete('bipnota-share-fallback');
     const cache=await caches.open('bipnota-share-fallback');
     const meta={id:idDoc,url:'https://sat.sef.sc.gov.br/nfce/consulta?p=G',title:'DANFE',text:txt,nome:'print.png',mime:'image/png',tamanho:3,em:Date.now(),origem:'teste',estado:'RECEBIDO',tentativas:0,erro:''};
     await cache.put(new Request('/share-fallback/'+idDoc),new Response(new Blob(['abc'],{type:'image/png'}),{headers:{'x-bipnota-meta':encodeURIComponent(JSON.stringify(meta))}}));
   },[idCompra,idDoc,TXT,chaveUF('42',200)]); }
 async function estadoDoc(idCompra){
   return page.evaluate(async(idCompra)=>{
     const cache=await caches.open('bipnota-share-fallback');const keys=await cache.keys();let meta=null;
     if(keys.length){const r=await cache.match(keys[0]);meta=JSON.parse(decodeURIComponent(r.headers.get('x-bipnota-meta')))}
     const v=JSON.parse(localStorage.getItem('bipnota-mvp-v1'));const c=v.compras.find(x=>x.id===idCompra);
     return {docs:keys.length,meta,compras:v.compras.length,total:c&&c.total,pendente:c&&c.pendente};
   },idCompra); }

 /* G: falha de RELEITURA (getItem devolve total adulterado apos salvar) */
 await semearDoc('navG','share-G');
 await page.addInitScript(()=>{try{if(sessionStorage.getItem('falharReleitura')==='1'){
   const orig=Storage.prototype.getItem;let armado=true;
   Storage.prototype.getItem=function(k){const v=orig.call(this,k);
     if(armado&&k==='bipnota-mvp-v1'&&v&&v.includes('navG')&&v.includes('"total":35')){armado=false;
       const o=JSON.parse(v);o.compras[0].total=99;return JSON.stringify(o);}return v;};}}catch(e){}});
 await page.evaluate(()=>sessionStorage.setItem('falharReleitura','1'));
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3500);
 const g1=await estadoDoc('navG');
 await page.evaluate(()=>sessionStorage.removeItem('falharReleitura'));
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3500);
 const g2=await estadoDoc('navG');
 t('G','Falha releitura: doc preservado, storage restaurado (total 0), retentativa 35 sem duplicar',
   g1.docs===1&&g1.meta.estado==='ERRO_RECUPERAVEL'&&g1.total===0&&g1.pendente===true&&g2.docs===0&&g2.total===35&&g2.compras===1,
   JSON.stringify({g1:{docs:g1.docs,estado:g1.meta&&g1.meta.estado,total:g1.total},g2:{docs:g2.docs,total:g2.total,compras:g2.compras}}));

 /* H: falha ao gravar marcacao CONCLUIDO (Cache.put) */
 await semearDoc('navH','share-H');
 await page.addInitScript(()=>{try{if(sessionStorage.getItem('falharMarcacao')==='1'){
   const orig=Cache.prototype.put;
   Cache.prototype.put=function(req,resp){try{const m=resp.headers.get('x-bipnota-meta')||'';
     if(decodeURIComponent(m).includes('"estado":"CONCLUIDO"'))return Promise.reject(new Error('put marcacao forcado'));}catch(e){}
     return orig.call(this,req,resp);};}}catch(e){}});
 await page.evaluate(()=>sessionStorage.setItem('falharMarcacao','1'));
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3500);
 const h1=await estadoDoc('navH');
 await page.evaluate(()=>sessionStorage.removeItem('falharMarcacao'));
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3500);
 const h2=await estadoDoc('navH');
 t('H','Falha marcacao CONCLUIDO: nao finge, doc reprocessavel, sem duplicar compra/itens',
   h1.docs===1&&h1.meta.estado!=='CONCLUIDO'&&h1.total===35&&h2.docs===0&&h2.compras===1&&h2.total===35,
   JSON.stringify({h1:{docs:h1.docs,estado:h1.meta&&h1.meta.estado,total:h1.total},h2:{docs:h2.docs,compras:h2.compras,total:h2.total}}));

 /* I: falha de exclusao no IndexedDB (documento no IDB, nao fallback) */
 await page.evaluate(async([txt,chave])=>{
   const v=JSON.parse(localStorage.getItem('bipnota-mvp-v1'));
   v.compras=[{id:'navI',usuario:'Titular',loja:'Aguardando',data:'2026-12-24',total:0,itens:[],pendente:true,fonteDados:'pendente',origem:'qr',chaveNfce:chave,pagamento:'Outro'}];
   localStorage.setItem('bipnota-mvp-v1',JSON.stringify(v));
   await caches.delete('bipnota-share-fallback');
   await new Promise((res,rej)=>{const rq=indexedDB.open('bipnota-share',1);
     rq.onupgradeneeded=()=>{try{rq.result.createObjectStore('inbox')}catch(e){}};
     rq.onsuccess=()=>{const db=rq.result;const tx=db.transaction('inbox','readwrite');
       tx.objectStore('inbox').put({id:'share-I',estado:'RECEBIDO',title:'DANFE',text:txt,url:'https://sat.sef.sc.gov.br/nfce/consulta?p=I',nome:'print.png',mime:'image/png',em:Date.now(),origem:'teste',tentativas:0,erro:''},'share-I');
       tx.oncomplete=res;tx.onerror=()=>rej(tx.error);};rq.onerror=()=>rej(rq.error);});
 },[TXT,chaveUF('42',201)]);
 await page.addInitScript(()=>{try{if(sessionStorage.getItem('falharDeleteIdb')==='1'){
   const orig=IDBObjectStore.prototype.delete;
   IDBObjectStore.prototype.delete=function(k){if(k==='share-I')throw new Error('delete idb forcado');return orig.call(this,k);};}}catch(e){}});
 await page.evaluate(()=>sessionStorage.setItem('falharDeleteIdb','1'));
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3500);
 const lerIdb=()=>page.evaluate(async()=>new Promise(res=>{const rq=indexedDB.open('bipnota-share',1);
   rq.onsuccess=()=>{const g=rq.result.transaction('inbox').objectStore('inbox').get('share-I');
     g.onsuccess=()=>res(g.result?{estado:g.result.estado,compraId:g.result.compraId}:null);g.onerror=()=>res(null);};
   rq.onerror=()=>res(null);}));
 const i1=await lerIdb();let eI=await estado();
 await page.goto(base+'index.html?compartilhado=1',{waitUntil:'load'});await page.waitForTimeout(3500);
 const i2=await lerIdb();eI=await estado();
 await page.evaluate(()=>sessionStorage.removeItem('falharDeleteIdb'));
 t('I','Falha exclusao IndexedDB: CONCLUIDO duravel c/ compraId, reabrir nao duplica',
   i1&&i1.estado==='CONCLUIDO'&&i1.compraId==='navI'&&eI.compras.length===1&&eI.compras[0].total===35,
   JSON.stringify({i1,i2,compras:eI.compras.length,total:eI.compras[0]&&eI.compras[0].total}));

 t('UI7','Console sem erros (jornada UI + falhas)',erros.length===0,erros.length?erros.join(' | '):'0 erros');
 console.log(R.map(x=>x.id+' [FECH] '+x.status+' '+x.nome+' — '+x.ev).join('\n'));
 const res={pass:R.filter(x=>x.status==='PASS').length,fail:R.filter(x=>x.status==='FAIL').length};
 console.log('TOTAL',JSON.stringify(res),'console='+erros.length);
 fs.writeFileSync(path.join(__dirname,'resultado-fechamento.json'),JSON.stringify({versao:'v50.10-SC',versionCode:60,categoria:'PASS_AUTOMATIZADO Chromium UI+falhas',resumo:res,consoleErros:erros,testes:R},null,2));
 await browser.close();server.close();if(res.fail)process.exit(1);
})().catch(e=>{console.error('ERRO',e);try{server.close()}catch(_){}process.exit(2)});

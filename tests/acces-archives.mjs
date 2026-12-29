// Essai sur la page générée, toutes les requêtes interceptées avant la navigation.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const navigateur = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
const fichiers = fileURLToPath(new URL('../work/essais/',import.meta.url));
mkdirSync(fichiers,{recursive:true});
try {
  const page=await navigateur.newPage({viewport:{width:390,height:664}});
  page.setDefaultTimeout(5000);
  const erreurs=[], appels=[];
  page.on('pageerror',e=>erreurs.push(e.message));
  page.on('console',m=>{if(/Content Security Policy/i.test(m.text())) erreurs.push(m.text());});
  const bureau={id:'a',prenom:'Back Office',role:'admin',actif:true,cle:'1'.repeat(32)};
  const equipe=['Camille','Alex','Ancien'].map((prenom,i)=>({
    id:'e'+i,prenom,nom:'Essai',role:'employe',actif:i<2,metier:'Sanitaire',cle:String(i+2).repeat(32)
  }));
  const jour='2026-12-16';
  const donnees={ok:true,aujourdhui:jour,employes:[bureau,...equipe,{id:'c',prenom:'Fiduciaire',role:'compta',actif:false}],
    pointages:[{jour,employe_id:'e2',approuve:true,confirme:true,matin_type:'vacances',apm_type:'vacances'}]};
  const adresse='https://essai.invalid/horaires/';
  await page.route('**/*',route=>{
    const req=route.request(),url=req.url();
    if(url.split('#')[0]===adresse)return route.fulfill({path:'docs/index.html',contentType:'text/html; charset=utf-8'});
    if(url.endsWith('/xlsx.bundle.js') && process.env.HORAIRES_MODULE_XLSX)
      return route.fulfill({path:process.env.HORAIRES_MODULE_XLSX,headers:{'Access-Control-Allow-Origin':'*'},contentType:'text/javascript'});
    if(!url.includes('/rest/v1/rpc/'))return route.abort();
    const fn=url.split('/').at(-1), args=req.postDataJSON();
    appels.push({fn,args});
    let json={ok:true};
    if(fn==='connexion_cle')json={ok:true,employe:bureau,token:'test'};
    if(fn==='admin_donnees')json=donnees;
    if(fn==='messages_lire')json={ok:true,messages:[],fils:[{employe_id:'e2',nom:'Ancien Essai'}],non_lus:0};
    if(fn==='retards_saisie')json={ok:true,retards:[]};
    return route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.clock.setFixedTime(new Date(jour+'T09:00:00Z'));
  await page.goto(adresse+'#c='+bureau.cle);
  await page.waitForSelector('#equipe-indicateurs');
  assert.equal(appels[0].args.p_cle,bureau.cle);
  assert.equal(await page.evaluate(()=>lienPersonnel(S.employes[1].cle)),adresse+'#c='+equipe[0].cle);
  assert.equal(await page.locator('#equipe-indicateurs strong').first().innerText(),'2');
  assert.equal(await page.locator('.equipe-fiche').count(),2);
  await page.click('#voir-archives');
  assert.equal(await page.locator('.equipe-fiche').count(),3);
  assert.equal(await page.locator('#equipe-indicateurs strong').first().innerText(),'2');
  const ouvrir=async onglet=>{await page.click('#adm-menu');await page.click('[data-ong="'+onglet+'"]');};
  await ouvrir('employes');
  assert.equal(await page.locator('[data-lien]').count(),3);
  assert.doesNotMatch(await page.locator('#ong-employes').innerText(),/Ancien|Fiduciaire/);
  assert.equal(await page.locator('#me-role').count(),0);
  await page.screenshot({path:fichiers+'acces-mobile.png',fullPage:true});
  await page.click('#btn-ajout-emp');
  assert.equal(await page.locator('#me-pin').isVisible(),false);
  await page.evaluate(()=>document.getElementById('voile-emp').classList.remove('ouvert'));
  await ouvrir('messages');
  await page.waitForSelector('[data-fil="e2"]');
  assert.equal(await page.locator('[data-fil=""]').count(),0);
  await page.fill('#msg-texte','Réservé à Camille');
  await page.click('[data-fil="e1"]');
  assert.equal(await page.inputValue('#msg-texte'),'');
  await page.fill('#msg-texte','Pour Alex');
  await page.click('[data-fil="e0"]');
  assert.equal(await page.inputValue('#msg-texte'),'Réservé à Camille');
  await page.click('[data-fil="e2"]');
  assert.equal(await page.locator('#msg-texte').count(),0);
  await page.click('[data-fil="e1"]');
  await page.waitForFunction(()=>S.msgCharges);
  await page.screenshot({path:fichiers+'questions-mobile.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.click('#msg-envoyer');
  await page.waitForFunction(()=>!document.getElementById('msg-texte').value);
  assert.deepEqual(appels.filter(a=>a.fn==='message_ecrire').map(a=>[a.args.p_employe,a.args.p_texte]),[['e1','Pour Alex']]);
  if(process.env.HORAIRES_MODULE_XLSX) assert.equal(await page.evaluate(async()=>{await chargerXLSX();return !!window.XLSX;}),true);
  await page.evaluate(()=>deconnexion());
  assert.equal(await page.evaluate(()=>!S.token && !S.employes.length && !brouillons.size && !localStorage.getItem('hor_token')),true);
  assert.deepEqual(erreurs,[]);
} finally {await navigateur.close();}

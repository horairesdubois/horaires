// Contrat employé, y compris si une ancienne réponse contient encore des heures provisoires.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
try{
 const ctx=await browser.newContext({viewport:{width:390,height:664},timezoneId:'America/New_York',hasTouch:true,isMobile:true});
 await ctx.route(/^https?:/,route=>route.abort());
 const page=await ctx.newPage(),erreurs=[];
 page.on('pageerror',e=>erreurs.push(e.message));
 page.setDefaultTimeout(4000);
 await page.addInitScript(()=>{
  const employe={id:'E1',prenom:'Alex',nom:'Martin',role:'employe',actif:true,pointage_actif:true};
  localStorage.setItem('hor_token','test');localStorage.setItem('hor_moi',JSON.stringify(employe));
  window.appels=[];
  const pointages=[
   {jour:'2026-12-29',approuve:false,pointe_etat:'travail',pointe_segments:[[600,703]],remarque:'Brouillon confidentiel'},
   {jour:'2026-12-28',approuve:true,pointe_segments:[[480,720],[780,1050]],pointe_etat:'termine',minutes_refusees:30,motif_refus:'<img src=x> Motif'},
   {jour:'2026-12-24',approuve:true,matin_type:'travail',matin_debut:'08:00',matin_fin:'12:00',apm_type:'vacances'}];
  window.fetch=async(url,o)=>{
   const n=String(url).split('/rpc/')[1],a=JSON.parse(o.body);
   appels.push({n,a});
   const rep=x=>new Response(JSON.stringify({ok:true,...x}));
   if(n==='mes_pointages')return rep({employe,pointages,aujourdhui:'2026-12-29'});
   if(n==='messages_lire')return rep({messages:[],non_lus:0,autres_mois:[]});
   if(n==='pointage_lire')return rep({mes_reactions:[]});
   if(n==='message_ecrire')await new Promise(r=>setTimeout(r,100));
   return rep({});
  };
 });
 await page.goto(new URL('../docs/index.html',import.meta.url).href);
 await page.waitForSelector('#v-emp');
 await page.evaluate(async()=>{S.mois=12;S.annee=2026;await charger();});
 assert.equal(await page.innerText('#emp-total'),'12 h 00');
 assert.doesNotMatch(await page.innerText('#v-emp'),/pointer|à saisir|à terminer|brouillon confidentiel|↗/i);
 await page.tap('#derniers-liste [data-jour="2026-12-29"]');
 assert.match(await page.innerText('#pointe-contenu'),/En vérification/);
 assert.doesNotMatch(await page.innerText('#pointe-contenu'),/10:00|Brouillon/);
 await page.tap('#pointe-fermer');
 await page.tap('#derniers-liste [data-jour="2026-12-28"]');
 assert.match(await page.innerText('#pointe-contenu'),/0h30 refusées/);
 assert.equal(await page.locator('#pointe-contenu img').count(),0);
 await page.tap('[data-signaler]');
 await page.tap('[data-envoyer-demande]');
 assert.equal(await page.evaluate(()=>appels.filter(c=>c.n==='message_ecrire').length),0);
 await page.fill('[data-texte-demande]','Pouvez-vous vérifier la fin de journée ?');
 await page.evaluate(()=>{const b=document.querySelector('[data-envoyer-demande]');b.click();b.click();});
 await page.waitForFunction(()=>document.querySelector('[data-texte-demande]').disabled);
 assert.deepEqual(await page.evaluate(()=>appels.filter(c=>c.n==='message_ecrire').map(c=>c.a.p_jour)),['2026-12-28']);
 assert.match(await page.evaluate(()=>appels.find(c=>c.n==='message_ecrire').a.p_texte),/^Demande de modification/);
 await page.tap('#pointe-fermer');
 await page.tap('#derniers-liste [data-jour="2026-12-28"]');
 await page.tap('[data-question-emp]');
 await page.fill('[data-texte-demande]','Pourquoi ?');
 await page.tap('[data-envoyer-demande]');
 await page.waitForFunction(()=>document.querySelector('[data-texte-demande]').disabled);
 assert.match(await page.evaluate(()=>appels.filter(c=>c.n==='message_ecrire')[1].a.p_texte),/^Question du 28.12.2026/);
 await page.tap('#pointe-fermer');
 await page.tap('#btn-tout-mois');
 assert.equal(await page.innerText('#emp-mois-total'),'12h00');
 assert.equal(await page.innerText('#emp-attente'),'1');
 assert.match(await page.innerText('#emp-decisions-mois'),/Vacances/);
 await page.tap('#emp-liste [data-jour="2026-12-24"]');
 assert.match(await page.innerText('#pointe-contenu'),/Vacances/);
 assert.deepEqual(await page.evaluate(()=>appels.filter(c=>['pointage_pointer','pointage_corriger','enregistrer_jour','supprimer_jour'].includes(c.n))),[]);
 await page.evaluate(()=>sessionPerdue());
 assert(!await page.isVisible('#voile-pointe'));
 assert.equal(await page.textContent('#emp-total'),'');
 assert.deepEqual(erreurs,[]);
}finally{await browser.close();}

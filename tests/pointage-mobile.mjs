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
 assert.match(await page.innerText('#emp-periode'),/décembre 2026/i);
 assert.match(await page.innerText('.emp-semaine:first-child h3'),/28 au 31 décembre.*8h00/s);
 assert.doesNotMatch(await page.innerText('.emp-jour:first-of-type[data-jour="2026-12-29"]'),/10:00/);
 assert.match(await page.innerText('#derniers-liste'),/0h30 refusées/);
 assert.match(await page.innerText('#derniers-liste'),/Vacances/);
 assert.equal(await page.locator('#derniers-liste img,#derniers-liste button,#v-emp textarea').count(),0);
 assert.deepEqual(await page.evaluate(()=>appels.filter(c=>['pointage_pointer','pointage_corriger','enregistrer_jour','supprimer_jour'].includes(c.n))),[]);
 await page.evaluate(()=>sessionPerdue());
 assert(!await page.isVisible('#voile-pointe'));
 assert.equal(await page.textContent('#emp-total'),'');
 assert.deepEqual(erreurs,[]);
}finally{await browser.close();}

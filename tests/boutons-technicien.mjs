import assert from 'node:assert/strict';
// Essai tactile sur téléphone (390×844, écran tactile, serveur simulé).
// Lancer : npm i playwright && node tests/boutons-technicien.mjs
import { chromium } from 'playwright';
const D={id:'D1',prenom:'Démo',nom:'',metier:"Compte d'essai",role:'employe',actif:true,demo:false,
  matin_debut_def:'08:00',matin_fin_def:'12:00',apm_debut_def:'13:00',apm_fin_def:'17:00'};
const P=(j,md,mf,ad,af,o)=>({id:j,employe_id:'D1',jour:j,matin_type:'travail',matin_debut:md,matin_fin:mf,
  apm_type:'travail',apm_debut:ad,apm_fin:af,remarque:'',approuve:!!(o&&o.app),
  demande_etat:o?.conf===false?"accordee":null,confirme:!(o&&o.conf===false),saisi_par:'D1'});
const PTG=[P('2026-09-01','08:00','12:00','13:00','17:00',{app:true}),
           P('2026-09-02','08:00','12:00','13:00','17:30',{}),
           P('2026-09-04','07:00','12:00','13:00','18:00',{conf:false})];
const MSG=[{id:'M1',auteur:'Back Office',auteur_id:'A1',role:'admin',texte:'Bonjour',jour:'2026-09-04',
  quand:'07.09.2026 08:00',modifie:false,automatique:false}];

const nav=await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
const ctx=await nav.newContext({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'});
const pg=await ctx.newPage();
pg.on('pageerror', e=>console.log('  !! ERREUR JS :', e.message));
pg.on('dialog', d=>d.accept());
await pg.addInitScript(({D,PTG,MSG})=>{
 localStorage.setItem('hor_token','tok');localStorage.setItem('hor_moi',JSON.stringify(D));
 const rep=o=>new Response(JSON.stringify(o),{status:200,headers:{'Content-Type':'application/json'}});
 window.__rpc=[];
 window.fetch=async (u,o)=>{const n=String(u).split('/rpc/')[1];window.__rpc.push(n);
  if(n==='mes_pointages')return rep({ok:true,employe:D,pointages:PTG});
  if(n==='messages_lire')return rep({ok:true,messages:MSG,non_lus:0,fils:[],fil:null,autres_mois:[]});
  return rep({ok:true});};},{D,PTG,MSG});
await pg.goto(new URL('../app/index.html', import.meta.url).href);
await pg.waitForTimeout(900);

const poser = async () => { await pg.evaluate(()=>{
  ['voile-jour','voile-emp','voile-det'].forEach(v=>document.getElementById(v).classList.remove('ouvert'));
  S.annee=2026;S.mois=9;S.auj='2026-09-07';
  S.jourSel='2026-09-07';S.vueEmp='aujourdhui';S.moisDeplie=false;S.qOuvert=false;renderEmp();renderMsgEmp();});
  await pg.waitForTimeout(250); };


await poser();
await pg.tap('#btn-tout-mois');
assert(await pg.isVisible('#emp-liste'));
await pg.tap('#emp-liste [data-jour="2026-09-01"]');
assert(await pg.isVisible('.detail-emp'));assert.equal(await pg.locator('.detail-emp button').count(),0);
await pg.tap('#pointe-fermer');
await pg.tap('#q-tete');
await pg.fill('#emp-msg-texte','Essai');
await pg.tap('#emp-msg-envoyer');
await pg.waitForFunction(()=>window.__rpc.includes('message_ecrire'));
await pg.tap('#emp-nav-aujourdhui');
assert(await pg.isVisible('#emp-total'));
assert(!await pg.evaluate(()=>window.__rpc.some(n=>['pointage_pointer','enregistrer_jour','supprimer_jour'].includes(n))));
await nav.close();

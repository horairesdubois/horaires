// Circuit de confirmation, demande d'ouverture et approbation.
// Serveur intégralement simulé : aucune connexion aux API ni donnée réelle.
// Les assertions font échouer la suite en cas de régression du verrouillage.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ADMIN = { id: 'A1', prenom: 'Back Office', nom: '', role: 'admin', actif: true, demo: false };
const EMPLOYE = { id: 'E1', prenom: 'Technicien', nom: 'Essai', role: 'employe', actif: true,
  demo: false, metier: 'Dépannage', matin_debut_def: '08:00', matin_fin_def: '12:00',
  apm_debut_def: '13:00', apm_fin_def: '17:00' };
const COMPTA = { id: 'C1', prenom: 'Fiduciaire', nom: '', role: 'compta', actif: true, demo: false };
const creerJour = (jour, extra = {}) => ({ id: jour, employe_id: EMPLOYE.id, jour,
  matin_type: 'travail', matin_debut: '08:00', matin_fin: '12:00',
  apm_type: 'travail', apm_debut: '13:00', apm_fin: '17:00', remarque: '',
  approuve: false, confirme: true, saisi_par: EMPLOYE.id, minutes_refusees: 0, version_decision: 'essai-1',
  demande_etat: null, demande_motif: null, demande_reponse: null, ...extra });
const serveur = {
  pointages: [creerJour('2026-09-01', { approuve: true, approuve_le: '02.09.2026' }),
    creerJour('2026-09-02'), creerJour('2026-09-03', { confirme: false, saisi_par: ADMIN.id })],
  appels: [], inconnus: []
};
const jour = date => serveur.pointages.find(p => p.jour === date);
const appels = nom => serveur.appels.filter(a => a.nom === nom);

// Ce simulateur représente le contrat attendu par l'interface. La protection
// SQL est vérifiée séparément par les scénarios de supabase/tests/.
async function repondre(nom, args) {
  serveur.appels.push({ nom, args: structuredClone(args) });
  const p = jour(args.p_jour);
  switch (nom) {
    case 'mes_pointages':
      return { ok: true, employe: EMPLOYE, pointages: serveur.pointages };
    case 'admin_donnees':
    case 'compta_donnees':
      return { ok: true, entreprise: 'Entreprise de test', employes: [ADMIN, EMPLOYE, COMPTA],
        pointages: serveur.pointages, moi: nom === 'compta_donnees' ? COMPTA : ADMIN,
        msg_non_lus: 0, tracabilite_depuis: '2026-01-01', aujourdhui: '2026-09-10' };
    case 'messages_lire':
      return { ok: true, messages: [], non_lus: 0, fils: [], fil: null, autres_mois: [] };
    case 'retards_saisie':
      return { ok: true, retards: [], aujourdhui: '2026-09-10' };
    case 'pointage_lire':
    case 'marque_lire':
    case 'journal_noter':
    case 'activite_noter':
    case 'messages_marquer_lus':
      return { ok: true };
    case 'demande_modification':
      assert(p && (p.approuve || p.confirme), 'Une demande concerne une journée verrouillée');
      assert.notEqual(p.demande_etat, 'attente', 'Pas de demande en double');
      Object.assign(p, { demande_etat: 'attente', demande_motif: args.p_motif,
        demande_le: '10.09.2026 09:00', demande_reponse: null });
      return { ok: true };
    case 'admin_repondre_demande':
      assert.equal(args.p_token, 'tok-admin');
      assert.equal(p.demande_etat, 'attente');
      Object.assign(p, { demande_etat: args.p_accorde ? 'accordee' : 'refusee',
        demande_reponse: args.p_reponse });
      if (args.p_accorde) Object.assign(p, { approuve: false, confirme: false, approuve_le: null });
      return { ok: true };
    case 'admin_enregistrer_jour':
    case 'enregistrer_jour': {
      const admin = nom === 'admin_enregistrer_jour';
      assert.equal(args.p_token, admin ? 'tok-admin' : 'tok-employe');
      if (!admin && p && (p.confirme || p.approuve)) return { ok: false, erreur: 'Journée verrouillée' };
      const cible = p || creerJour(args.p_jour);
      for (const champ of ['matin_type', 'matin_debut', 'matin_fin', 'apm_type', 'apm_debut', 'apm_fin', 'remarque']) {
        cible[champ] = args['p_' + champ];
      }
      Object.assign(cible, { confirme: !admin, approuve: false, demande_etat: null, saisi_par: admin ? ADMIN.id : EMPLOYE.id, version_decision: cible.version_decision + 's' });
      if (!p) serveur.pointages.push(cible);
      return { ok: true };
    }
    case 'admin_decider_heures': {
      assert.equal(args.p_token,'tok-admin');
      assert.equal(args.p_version,p.version_decision);
      assert.notEqual(p.demande_etat,'attente');
      const min=t=>t ? Number(t.slice(0,2))*60+Number(t.slice(3)) : 0;
      const total=min(p.matin_fin)-min(p.matin_debut)+min(p.apm_fin)-min(p.apm_debut);
      assert(args.p_minutes_approuvees>=0 && args.p_minutes_approuvees<=total);
      Object.assign(p,{approuve:true,minutes_refusees:total-args.p_minutes_approuvees,
        motif_refus:total>args.p_minutes_approuvees?args.p_motif:null,approuve_le:'10.09.2026',version_decision:p.version_decision+'n'});
      return {ok:true};
    }
    case 'admin_approuver':
      assert.equal(args.p_token, 'tok-admin');
      if (args.p_approuve && p.demande_etat === 'attente') {
        return { ok: false, erreur: 'Confirmation du technicien requise' };
      }
      if (p) Object.assign(p, { approuve: args.p_approuve,
        approuve_le: args.p_approuve ? '10.09.2026' : null });
      return { ok: true };
    default:
      serveur.inconnus.push(nom);
      throw new Error('RPC non simulée : ' + nom);
  }
}

const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const erreursJS = [];
let acceptation = true;
const dialogues = [];
const contexts = [];
async function ecran(role, largeur = 390) {
  const ctx = await navigateur.newContext({ viewport: { width: largeur, height: largeur < 600 ? 664 : 900 },
    isMobile: largeur < 600, hasTouch: largeur < 600, serviceWorkers: 'block' });
  contexts.push(ctx);
  // Même les polices, images ou requêtes accidentelles ne sortent pas du test.
  await ctx.route(/^https?:\/\//, route => route.abort('blockedbyclient'));
  const page = await ctx.newPage();
  page.on('pageerror', e => erreursJS.push(e.message));
  page.on('dialog', async d => {
    dialogues.push({ type: d.type(), message: d.message() });
    if (d.type() === 'confirm' && !acceptation) await d.dismiss(); else await d.accept();
  });
  await page.exposeFunction('__serveurEssai', repondre);
  await page.clock.install({ time: new Date('2026-09-10T09:00:00+02:00') });
  await page.addInitScript(({ moi, role }) => {
    localStorage.setItem('hor_token', 'tok-' + role);
    localStorage.setItem('hor_moi', JSON.stringify(moi));
    window.fetch = async (url, options) => {
      const nom = String(url).split('/rpc/')[1];
      if (!nom) throw new Error('Requête réseau hors simulateur interdite');
      const args = options?.body ? JSON.parse(options.body) : {};
      const resultat = await window.__serveurEssai(nom, args);
      return new Response(JSON.stringify(resultat), { status: 200,
        headers: { 'Content-Type': 'application/json' } });
    };
  }, { moi: role === 'admin' ? ADMIN : role === 'compta' ? COMPTA : EMPLOYE, role });
  await page.goto(new URL('../app/index.html', import.meta.url).href);
  if (role === 'compta') { await page.locator('#v-login').waitFor(); return page; }
  await page.locator(role === 'employe' ? '#v-emp' : '#v-admin').waitFor({ state: 'visible' });
  await page.evaluate(async () => { S.annee = 2026; S.mois = 9; S.auj = '2026-09-10'; await charger(); });
  return page;
}
async function ouvrir(page, date) {
  await page.evaluate(j => ouvrirJour('E1', j), date);
  if(await page.isVisible('#v-emp')){
    assert(!await page.isVisible('#voile-pointe.ouvert'));
    await page.locator('.emp-jour[data-jour="'+date+'"]').waitFor();
    return;
  }
  await page.locator('#voile-jour.ouvert').waitFor({ state: 'visible' });
  const options=page.locator('#voile-jour details').filter({has:page.locator('#mj-decision')});
  if(await options.isVisible())await options.locator('summary').click();
}
async function verrouille(page,message){
  assert.equal(await page.locator('#derniers-liste input, #derniers-liste select, #derniers-liste button').count(),0,message);
  assert(!await page.isVisible('#mj-save'));
  await page.evaluate(async()=>{await sauverJour();await supprimerJour();});
  assert.equal(appels('enregistrer_jour').length+appels('supprimer_jour').length,0);

}
async function rafraichir(page) {
  await page.evaluate(async () => { fermerJour(); fermerDetails(); await charger(); });
}
async function etatJour(page,date,attendu){
  const el=page.locator('.emp-jour[data-jour="'+date+'"]');
  assert.match(await el.locator('.retenu').count()?'validées':await el.innerText(),attendu);
}

try {
  const employe = await ecran('employe');
  await etatJour(employe,'2026-09-01',/validées/);
  await etatJour(employe,'2026-09-02',/En vérification/);
  await ouvrir(employe,'2026-09-02');
  assert.doesNotMatch(await employe.innerText('.emp-jour[data-jour="2026-09-02"]'),/08:00|17:00/);
  await verrouille(employe,'Heures non validées');
  Object.assign(jour('2026-09-02'),{demande_etat:'attente',demande_motif:'Départ à 17 h 30',demande_le:'10.09.2026 09:00'});
  const bureau = await ecran('admin');
  await bureau.locator('[data-dem="E1|2026-09-02"]').click();
  assert.match(await bureau.locator('#mj-dem-admin-txt').innerText(), /17 h 30/);
  assert(await bureau.locator('#mj-approuver').isDisabled() || !(await bureau.locator('#mj-approuver').isVisible()),
    'Le bureau traite la demande de correction avant de pouvoir approuver');
  await bureau.locator('#mj-dem-rep').fill('Merci de préciser la référence de l’intervention.');
  await bureau.locator('#mj-dem-refuser').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({ state: 'hidden' });
  assert.equal(jour('2026-09-02').demande_etat,'refusee');
  // Une ancienne demande doit toujours pouvoir être instruite au bureau.
  Object.assign(jour('2026-09-02'),{demande_etat:'attente',demande_motif:'Intervention HD-TEST'});
  await rafraichir(bureau);
  await bureau.click('[data-dem="E1|2026-09-02"]');
  await bureau.fill('#mj-dem-rep','Correction prise en charge.');
  await bureau.click('#mj-dem-accorder');
  await bureau.locator('#voile-jour.ouvert').waitFor({state:'hidden'});
  await rafraichir(employe);
  await ouvrir(employe,'2026-09-02');await verrouille(employe,'Consultation même après réouverture');
  await ouvrir(bureau,'2026-09-02');
  await bureau.fill('#mj-af','17:30');
  await bureau.fill('#mj-rem','Intervention HD-TEST');
  await bureau.click('#mj-save');
  await bureau.waitForFunction(()=>MJ.pointage.apm_fin==='17:30'&&!document.getElementById('mj-save').disabled);
  assert.equal(jour('2026-09-02').approuve,false);
  await bureau.click('#mj-annuler');

  await rafraichir(bureau);
  await ouvrir(bureau, '2026-09-03');
  assert(await bureau.locator('#mj-approuver').isEnabled(), 'BO décide sans confirmation employé');
  await bureau.locator('#mj-approuver').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({state:'hidden'});
  assert.equal(jour('2026-09-03').approuve, true);
  assert.equal(jour('2026-09-03').confirme, false, 'Ne simule pas une confirmation employé');
  await rafraichir(employe); await ouvrir(employe, '2026-09-03');
  await verrouille(employe, 'Approbation directe BO');
  await ouvrir(bureau, '2026-09-02');
  const nbApprobations = appels('admin_decider_heures').length;
  acceptation = false;
  await bureau.locator('#mj-approuver').click();
  assert.equal(appels('admin_decider_heures').length, nbApprobations, 'Annuler le contrôle ne valide rien');
  acceptation = true;
  await bureau.locator('#mj-approuver').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({ state: 'hidden' });
  assert.equal(jour('2026-09-02').approuve, true, 'Le contrôle confirmé valide la correction');
  await rafraichir(employe);
  await etatJour(employe, '2026-09-02', /validées/i);
  await ouvrir(employe, '2026-09-02');
  await verrouille(employe, 'Correction approuvée par le bureau');
  console.log('✓ Approbation directe du back office, confirmation annulable, résultat visible chez l’employé');
  await ouvrir(bureau,'2026-09-02');
  await bureau.locator('#mj-decision-h').fill('8');
  await bureau.locator('#mj-decision-m').fill('0');
  await bureau.locator('#mj-decision-motif').fill('');
  await bureau.locator('#mj-decision-save').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({state:'hidden'});
  assert.equal(jour('2026-09-02').minutes_refusees,30);
  assert.equal(jour('2026-09-02').approuve,true);
  await rafraichir(employe);
  await ouvrir(employe,'2026-09-02');
  assert.match(await employe.locator('.emp-jour[data-jour="2026-09-02"] .decision-resume').innerText(),/8h00 approuvées.*0h30 refusées/);
  assert.match(await employe.locator('.emp-jour[data-jour="2026-09-02"] .decision-resume').innerText(),/Sans motif/);
  await verrouille(employe,'Approbation partielle');
  await ouvrir(bureau,'2026-09-02');
  await bureau.locator('#mj-decision-motif').fill('<img src=x onerror=alert(1)>');
  await bureau.locator('#mj-decision-save').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({state:'hidden'});
  await rafraichir(employe);await ouvrir(employe,'2026-09-02');
  assert.equal(await employe.locator('.emp-jour[data-jour="2026-09-02"] .decision-resume img').count(),0);
  assert.match(await employe.locator('.emp-jour[data-jour="2026-09-02"] .decision-resume').innerText(),/onerror/);
  console.log('✓ Refus partiel sans motif, motif échappé, décision visible et journée verrouillée');


  await rafraichir(bureau);
  assert(await bureau.locator('#ong-equipe .equipe-mobile').isVisible(), 'Fiches d’équipe visibles sur téléphone');
  assert(!(await bureau.locator('#ong-equipe .grille').isVisible()), 'Le tableau large est replié sur téléphone');
  assert.equal(await bureau.locator('#ong-equipe .etapes-controle').count(), 0);
  assert(await bureau.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'Le bureau mobile ne déborde pas horizontalement');
  await bureau.locator('#ong-equipe .equipe-fiche').first().click();
  await bureau.locator('#voile-det.ouvert').waitFor({ state: 'visible' });
  assert.match(await bureau.locator('#det-liste').innerText(), /approuvée/i);
  await bureau.locator('#det-fermer').click();
  await bureau.screenshot({ path: new URL('../work/essais/approbation-bureau-mobile.png', import.meta.url).pathname,
    fullPage: true });
  const bureauOrdi = await ecran('admin', 1440);
  assert(await bureauOrdi.isVisible('.cal-mois'));
  await bureauOrdi.click('#equipe-table');
  assert(await bureauOrdi.locator('#ong-equipe .grille').isVisible(), 'Tableau visible sur ordinateur');
  assert(!(await bureauOrdi.locator('#ong-equipe .equipe-mobile').isVisible()), 'Les fiches mobiles sont repliées sur ordinateur');
  await bureauOrdi.screenshot({ path: new URL('../work/essais/approbation-bureau-ordinateur.png', import.meta.url).pathname,
    fullPage: true });
  for(const [date,demi,total] of [['2026-09-04','m','4h00'],['2026-09-05','a','4h00'],['2026-09-06','deux','0h00']]){
    await ouvrir(bureau,date);
    await bureau.click('#mj-defaut');
    if(demi!=='a')await bureau.click('#mj-zero-m');
    if(demi!=='m')await bureau.click('#mj-zero-a');
    assert.equal(await bureau.innerText('#mj-total'),total);
    await bureau.click('#mj-save');
    await bureau.waitForFunction(date=>MJ.existe&&MJ.jour===date&&!document.getElementById('mj-save').disabled,date);
    await bureau.click('#mj-annuler');
    await ouvrir(bureau,date);
    if(demi!=='a')assert.equal(await bureau.inputValue('#mj-md'),'');
    if(demi!=='m')assert.equal(await bureau.inputValue('#mj-ad'),'');
    await bureau.click('#mj-annuler');
  }
  await ouvrir(bureau, '2026-09-07');
  await bureau.locator('#mj-zero-m').click();
  await bureau.locator('#mj-zero-a').click();
  await bureau.locator('#mj-save').click();
  await bureau.waitForFunction(() => MJ.existe && MJ.jour === '2026-09-07' && !document.getElementById('mj-save').disabled);
  assert(await bureau.locator('#mj-approuver').isEnabled(), 'Décision disponible immédiatement après saisie BO');
  await bureau.locator('#mj-approuver').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({state:'hidden'});
  assert.equal(jour('2026-09-07').approuve, true);
  await ouvrir(bureau, '2026-09-07');
  await bureau.locator('#mj-ad').fill('13:00');
  await bureau.locator('#mj-af').fill('17:00');
  await bureau.locator('#mj-save').click();
  await bureau.waitForFunction(() => !MJ.approuve && MJ.pointage.apm_fin === '17:00' && !document.getElementById('mj-save').disabled);
  await bureau.locator('#mj-approuver').click();
  await bureau.locator('#voile-jour.ouvert').waitFor({state:'hidden'});
  assert.equal(jour('2026-09-07').approuve, true, 'Correction BO approuvée sans retour employé');
  await ouvrir(bureau, '2026-09-08');
  await bureau.locator('#mj-zero-m').click();
  await bureau.screenshot({path: new URL('../work/essais/zero-matin-mobile.png', import.meta.url).pathname});
  await bureau.locator('#mj-annuler').click();
  console.log('✓ Matin, après-midi et journée à zéro sauvegardés sur téléphone');
  const compta = await ecran('compta', 1440);
  assert.equal(await compta.evaluate(()=>localStorage.getItem('hor_token')),null);
  assert(!(await compta.locator('#v-admin').isVisible()), 'Ancienne session comptable fermée');
  assert(!(await compta.locator('#mj-approuver').isVisible()), 'Aucune approbation par la comptabilité');
  assert.deepEqual(erreursJS, [], 'Aucune erreur JavaScript');
  assert.deepEqual(serveur.inconnus, [], 'Tous les appels restent dans le simulateur');
  console.log('✓ Bureau ordinateur et fiduciaire ; aucune API réelle appelée, aucune erreur JavaScript');
} finally {
  for (const ctx of contexts) await ctx.close();
  await navigateur.close();
}

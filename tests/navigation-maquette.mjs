// La refonte doit reprendre la structure de la maquette tout en conservant
// les parcours réels. Données locales, requêtes externes bloquées.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const LOGO = 'data:image/svg+xml;base64,' + readFileSync(new URL('./fixtures/logo-hugo-dubois.svg', import.meta.url)).toString('base64');
const EMPLOYES = ['Alex', 'Camille', 'Charlie'].map((prenom, i) => ({ id: 'E' + (i + 1), prenom,
  nom: 'Essai', metier: 'Dépannage', role: 'employe', actif: true, demo: false,
  matin_debut_def: '08:00', matin_fin_def: '12:00', apm_debut_def: '13:00', apm_fin_def: '17:00' }));
const ADMIN = { id: 'A1', prenom: 'Back Office', nom: '', role: 'admin', actif: true, demo: false };
const COMPTA = { id: 'C1', prenom: 'Fiduciaire', nom: '', role: 'compta', actif: true, demo: false };
const POINTAGES = EMPLOYES.flatMap((e, i) => ['2026-08-31', '2026-09-01', '2026-09-07', '2026-09-14', '2026-09-15'].map(jour => ({
  version_decision:'v1', id: e.id + '-' + jour, employe_id: e.id, jour, matin_type: 'travail', matin_debut: '08:00', matin_fin: '12:00',
  apm_type: 'travail', apm_debut: '13:00', apm_fin: i === 1 ? '17:30' : '17:00',
  approuve: jour < '2026-09-14' || i === 2, confirme: jour < '2026-09-15', remarque: '', saisi_par: e.id
})));
const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const contexts = [];
const erreurs = [];

async function ecran(role, largeur) {
  const ctx = await navigateur.newContext({ viewport: { width: largeur, height: largeur < 600 ? 664 : 900 },
    isMobile: largeur < 600, hasTouch: largeur < 600, serviceWorkers: 'block' });
  contexts.push(ctx);
  await ctx.route(/^https?:\/\//, route => route.abort('blockedbyclient'));
  const pg = await ctx.newPage();
  pg.on('pageerror', erreur => erreurs.push(erreur.message));
  pg.on('dialog', dialogue => dialogue.dismiss());
  await pg.clock.install({ time: new Date('2026-09-15T14:32:00+02:00') });
  await pg.addInitScript(({ role, ADMIN, COMPTA, EMPLOYES, POINTAGES, LOGO }) => {
    const moi = role === 'admin' ? ADMIN : role === 'compta' ? COMPTA : EMPLOYES[0];
    localStorage.setItem('hor_token', 'test-' + role);
    localStorage.setItem('hor_moi', JSON.stringify(moi));
    window.__appels = [];
    window.fetch = async (url, options) => {
      const nom = String(url).split('/rpc/')[1];
      if (!nom) throw new Error('Accès hors simulateur interdit');
      const args = JSON.parse(options?.body || '{}');
      window.__appels.push({ nom, args });
      const prefixe = args.p_annee + '-' + String(args.p_mois).padStart(2, '0');
      const pointages = POINTAGES.filter(p => p.jour.startsWith(prefixe));
      let resultat = { ok: true };
      if (nom === 'marque_lire') resultat = { ok: true, entreprise: 'Hugo Dubois', couleur: '#013384', logo: LOGO };
      if (nom === 'mes_pointages') resultat = { ok: true, employe: EMPLOYES[0], pointages: pointages.filter(p => p.employe_id === 'E1') };
      if (nom === 'admin_donnees' || nom === 'compta_donnees') resultat = { ok: true, entreprise: 'Hugo Dubois',
        employes: [ADMIN, ...EMPLOYES, COMPTA], pointages, moi, msg_non_lus: 0,
        tracabilite_depuis: '2026-01-01', aujourdhui: '2026-09-15' };
      if (nom === 'messages_lire') resultat = { ok: true, messages: [], non_lus: 0,
        fils: EMPLOYES.map(e => ({ employe_id: e.id, nom: e.prenom, non_lus: 0 })), fil: 'E1', autres_mois: [] };
      if (nom === 'retards_saisie') resultat = { ok: true, retards: [], aujourdhui: '2026-09-15' };
      if (nom === 'journal_lire') resultat = { ok: true, lignes: [], acteurs: [] };
      return new Response(JSON.stringify(resultat), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
  }, { role, ADMIN, COMPTA, EMPLOYES, POINTAGES, LOGO });
  await pg.goto(new URL('../app/index.html', import.meta.url).href);
  if (role === 'compta') { await pg.locator('#v-login').waitFor(); return pg; }
  await pg.locator(role === 'employe' ? '#v-emp' : '#v-admin').waitFor({ state: 'visible' });
  await pg.waitForFunction(() => S.marqueChargee);
  return pg;
}
async function sansDebordement(pg, contexte) {
  const taille = await pg.evaluate(() => ({ page: document.documentElement.scrollWidth, fenetre: innerWidth }));
  if (taille.page > taille.fenetre + 1) {
    const conteneurs = await pg.evaluate(() => ['#v-admin', '.adm-sidebar', '.adm-espace', '.adm-entete', '.adm-compte', '.adm-contenu', '#ong-equipe', '.equipe-commandes', '.equipe-tableau', '.sr-seul'].map(sel => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return { sel, gauche: r?.left, droite: r?.right, largeur: r?.width };
    }));
    console.log('Débordement', contexte, JSON.stringify({ ...taille, conteneurs }));
    await capture(pg, 'debordement-' + taille.fenetre);
  }
  assert(taille.page <= taille.fenetre + 1, contexte + ' : absence de défilement horizontal de la page');
}
async function atteignable(pg, selecteur, contexte) {
  const resultat = await pg.locator(selecteur).evaluate(el => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const touche = document.elementFromPoint(x, y);
    return { largeur: r.width, hauteur: r.height,
      dansEcran: r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1,
      recu: touche === el || el.contains(touche) };
  });
  assert(resultat.dansEcran && resultat.recu, contexte + ' : contrôle visible et atteignable');
  assert(resultat.hauteur >= 40, contexte + ' : cible tactile assez haute');
}
async function capture(pg, nom) {
  await pg.screenshot({ path: new URL('../work/essais/refonte-' + nom + '.png', import.meta.url).pathname });
}
async function afficherOngletBO(pg, nom, mobile) {
  if (mobile) {
    await pg.locator('#adm-menu').click();
    assert.equal(await pg.locator('#adm-menu').getAttribute('aria-expanded'), 'true');
  }
  await pg.locator('#adm-sidebar [data-ong="' + nom + '"]').click();
  await pg.locator('#ong-' + nom).waitFor({ state: 'visible' });
  if (mobile) assert.equal(await pg.locator('#adm-menu').getAttribute('aria-expanded'), 'false', 'Le menu se referme après navigation');
}
const nbJoursBO = pg => pg.locator('.equipe-tableau .grille tr').nth(1).locator('.cellule[data-jour]').count();

try {
  const employe = await ecran('employe', 390);
  assert(await employe.locator('#emp-logo').isVisible(), 'Identité Hugo Dubois visible chez le technicien');
  assert(await employe.locator('#emp-vue-jour').isVisible());
  assert.equal(await employe.innerText('#emp-total'),'16 h 00');
  assert.equal(await employe.locator('#derniers-liste button').count(),4);
  for (const id of ['emp-nav-aujourdhui', 'q-tete']) await atteignable(employe, '#' + id, 'Navigation basse ' + id);
  await sansDebordement(employe, 'Aujourd’hui');
  await capture(employe, 'employe-aujourdhui');
  await employe.click('#btn-tout-mois');
  assert(await employe.locator('#emp-vue-mois').isVisible());
  assert(!(await employe.locator('#emp-vue-jour').isVisible()));
  assert.equal(await employe.locator('#emp-liste .date-emp').count(),30);
  assert.equal(await employe.locator('#emp-liste .valide').count(),2);
  assert.equal(await employe.locator('#emp-liste .attente').count(),2);
  await capture(employe, 'employe-mois');
  await employe.locator('#emp-prev').click();
  await employe.waitForFunction(() => S.mois === 8 && S.pointages.some(p => p.jour === '2026-08-31'));
  assert.equal(await employe.locator('#emp-liste .date-emp').count(), 31, 'La navigation recharge le mois précédent');
  await employe.locator('#emp-next').click();
  await employe.waitForFunction(() => S.mois === 9 && S.pointages.some(p => p.jour === '2026-09-14'));
  assert(await employe.locator('#emp-liste [data-jour="2026-09-14"]').isDisabled());
  await employe.locator('#emp-liste [data-jour="2026-09-07"]').click();
  assert.match(await employe.innerText('#pointe-contenu'),/8h00 validées/);
  assert.equal(await employe.locator('.detail-emp button,.detail-emp input').count(),0);
  await capture(employe,'employe-detail');
  await employe.click('#pointe-fermer');
  await employe.locator('#q-tete').click();
  assert(await employe.locator('#emp-vue-questions').isVisible());
  assert(!(await employe.locator('#emp-vue-mois').isVisible()));
  assert(await employe.locator('#emp-msg-texte').isVisible(), 'Le fil conserve la saisie de questions');
  await capture(employe, 'employe-questions');
  await employe.fill('#emp-msg-texte','Brouillon de septembre');
  await employe.click('#emp-prev');
  await employe.waitForFunction(()=>S.mois===8&&S.msgCharges);
  assert.equal(await employe.inputValue('#emp-msg-texte'),'');
  await employe.click('#emp-next');
  await employe.waitForFunction(()=>S.mois===9&&S.msgCharges);
  assert.equal(await employe.inputValue('#emp-msg-texte'),'Brouillon de septembre');
  await employe.locator('#emp-nav-aujourdhui').click();
  assert.equal(await employe.innerText('#emp-total'),'16 h 00');
  await sansDebordement(employe,'Accueil');
  await employe.setViewportSize({ width: 320, height: 664 });
  await sansDebordement(employe, 'Employé à 320 px');
  for (const id of ['emp-nav-aujourdhui', 'q-tete']) await atteignable(employe, '#' + id, 'Navigation à 320 px ' + id);
  assert(await employe.isVisible('#derniers-liste'));
  await employe.setViewportSize({ width: 390, height: 664 });
  console.log('✓ Employé : navigation basse atteignable, trois vraies vues, calendrier et détail en lecture seule');

  const bureau = await ecran('admin', 1440);
  assert(await bureau.locator('#adm-sidebar').isVisible(), 'Navigation visible sur ordinateur');
  assert(await bureau.evaluate(()=>document.querySelector('#adm-sidebar').getBoundingClientRect().bottom<=
    document.querySelector('.adm-espace').getBoundingClientRect().top+1),'Navigation horizontale');
  assert(await bureau.locator('#adm-logo').isVisible(), 'Identité Hugo Dubois visible au bureau');
  assert.equal(await bureau.locator('#adm-sidebar [data-ong]').count(),6);
  assert(await bureau.locator('#equipe-indicateurs').isVisible());
  assert.equal(await bureau.locator('#equipe-mois').getAttribute('aria-pressed'),'true','Ouverture sur le mois');
  assert.equal(await bureau.locator('.date-mois').count(),30);
  assert.equal(await bureau.locator('.totaux-equipe strong').first().textContent(),'16h00','Les heures en attente sont exclues');
  assert.equal(await bureau.locator('.date-mois.ce-jour .numero-mois').textContent(),'15');
  for(const largeur of [801,930,1024,1141,1366,1440]){
    await bureau.setViewportSize({width:largeur,height:900});
    await sansDebordement(bureau,'Mois '+largeur);
    assert(await bureau.evaluate(()=>document.querySelector('.cases-mois').scrollWidth<=document.querySelector('.cases-mois').clientWidth));
    for(const sel of ['#adm-prev','#adm-next','#equipe-mois','#equipe-semaine','#mois-actuel','#btn-sortir-adm']){
      await bureau.locator(sel).click({trial:true,timeout:1800});
    }
  }
  await capture(bureau,'bureau-ordinateur-calendrier');
  for(const [an,mois,jours] of [[2026,8,31],[2026,2,28],[2025,12,31],[2026,9,30]]){
    await bureau.selectOption('#adm-choix-mois',String(an*12+mois-1));
    await bureau.waitForFunction(([an,mois])=>S.mois===mois&&S.annee===an&&chargeSeq===chargeTerminee,[an,mois]);
    assert.equal(await bureau.locator('.date-mois').count(),jours);
    assert.equal(await bureau.locator('.cases-mois').evaluate(el=>el.children.length%7),0);
  }
  await bureau.click('.ligne-mois[data-fiche="E2"][data-date="2026-09-01"]');
  assert.match(await bureau.innerText('.ctrl-nom'),/Camille/);
  assert.match(await bureau.innerText('.ctrl-nom'),/1 septembre/);
  assert.deepEqual(await bureau.locator('.ctrl-mesures strong').allTextContents(),['8h30','9h30','1h00']);
  assert(await bureau.evaluate(()=>{
    const liste=document.querySelector('.ctrl-liste'), selection=liste.querySelector('[aria-pressed=true]');
    return selection.offsetTop>=liste.scrollTop&&selection.offsetTop+selection.offsetHeight<=liste.scrollTop+liste.clientHeight;
  }),'La journée sélectionnée est visible dans le volet');
  await bureau.selectOption('.ctrl-tete select','E1');
  assert.doesNotMatch(await bureau.innerText('.ctrl-liste'),/Camille/);
  await bureau.click('[data-ong="equipe"]');
  await bureau.click('[data-date-semaine="2026-09-15"]');
  assert.equal(await bureau.locator('#equipe-semaine').getAttribute('aria-pressed'),'true');
  assert.equal(await bureau.locator('.rail i').count(),6);
  await bureau.click('[data-plages="2026-09-14"]');
  assert.match(await bureau.innerText('.plages-equipe h2'),/14 septembre/);
  assert((await nbJoursBO(bureau)) >= 5 && (await nbJoursBO(bureau)) <= 7, 'Tableau hebdomadaire lisible');
  await sansDebordement(bureau, 'Bureau ordinateur');
  await capture(bureau, 'bureau-ordinateur-semaine');
  await bureau.click('[data-ong="controle"]');
  for (const [width,height] of [[1366,768],[1440,900],[1280,720]]) {
    await bureau.setViewportSize({width,height});
    assert(await bureau.evaluate(()=>document.querySelector('[data-ouvrir-fiche]').getBoundingClientRect().bottom<=innerHeight),'Action accessible sans défilement');
  }
  await bureau.setViewportSize({width:1440,height:900});
  assert.match(await bureau.innerText('.ctrl-detail'),/supplémentaires/);
  await bureau.click('[data-confirmer-jour]');
  assert.equal(await bureau.evaluate(()=>__appels.some(a=>a.nom==='admin_decider_heures')),false);
  await bureau.click('[data-interroger]');
  await bureau.fill('[data-question-jour]','À préciser');
  await bureau.locator('.ctrl-liste button').last().click();
  await bureau.click('[data-interroger]');
  assert.equal(await bureau.inputValue('[data-question-jour]'),'');
  await bureau.click('[data-lot="1"]');
  assert.equal(await bureau.locator('.ctrl-liste button').count(),6);
  await bureau.locator('.ctrl-liste button').last().click();
  assert.match(await bureau.innerText('.ctrl-nom'),/Charlie/);
  await bureau.click('[data-lot="0"]');
  await bureau.click('[data-ouvrir-fiche]');
  assert(await bureau.isVisible('#voile-jour.ouvert'));
  await bureau.click('#mj-annuler');
  await bureau.evaluate(()=>{window.confirm=()=>true;});
  await bureau.click('[data-confirmer-jour]');
  assert.deepEqual(await bureau.evaluate(()=>__appels.filter(a=>a.nom==='admin_decider_heures').map(a=>a.args)),[
    {p_token:'test-admin',p_employe:'E2',p_jour:'2026-09-15',p_minutes_approuvees:510,p_motif:'',p_version:'v1'}]);
  assert(!await bureau.isVisible('#voile-jour.ouvert'));
  await bureau.evaluate(()=>{delete window.confirm;});
  await bureau.click('[data-ong="equipe"]');
  const periode = await bureau.locator('#equipe-periode').innerText();
  await bureau.locator('#equipe-prev').click();
  assert.notEqual(await bureau.locator('#equipe-periode').innerText(), periode);
  await bureau.locator('#equipe-suiv').click();
  assert.equal(await bureau.locator('#equipe-periode').innerText(), periode);
  await bureau.locator('#equipe-mois').click();
  assert.equal(await bureau.locator('#equipe-mois').getAttribute('aria-pressed'), 'true');
  assert.equal(await bureau.locator('.date-mois').count(),30);
  await bureau.click('#equipe-table');
  assert.equal(await nbJoursBO(bureau), 30, 'Le mois complet reste accessible');
  await capture(bureau, 'bureau-ordinateur-mois');
  await bureau.locator('#adm-next').click();
  await bureau.waitForFunction(() => S.mois === 10 && document.querySelector('.equipe-tableau .cellule[data-jour^="2026-10"]'));
  assert.equal(await nbJoursBO(bureau), 31, 'Le mois suivant affiche toutes ses journées');
  await bureau.click('#mois-actuel');
  await bureau.waitForFunction(() => S.mois === 9 && document.querySelector('.ce-jour'));
  for (const nom of ['employes', 'export', 'messages', 'journal', 'equipe']) await afficherOngletBO(bureau, nom, false);
  await bureau.locator('#equipe-semaine').click();
  await bureau.locator('.equipe-tableau .emp-lien').first().click();
  await bureau.locator('#voile-det.ouvert').waitFor({ state: 'visible' });
  assert.match(await bureau.locator('#det-sous').innerText(), /Revue du mois.*septembre 2026/i,
    'La revue annonce explicitement le mois complet depuis la vue semaine');
  assert.equal(await bureau.locator('#det-liste .jour-ligne').count(), 30, 'Le contrôle individuel conserve le détail mensuel');
  await bureau.locator('#det-fermer').click();
  await bureau.evaluate(() => { S.semaineEquipe = '2026-09-01'; S.vueEquipe = 'semaine'; renderEquipe(); });
  assert.equal(await nbJoursBO(bureau), 6, 'Au bord du mois la semaine affiche les six journées de septembre chargées');
  await bureau.locator('#equipe-prev').click();
  await bureau.waitForFunction(() => S.mois === 8 && document.querySelector('.equipe-tableau .cellule[data-jour="2026-08-31"]'));
  assert.equal(await nbJoursBO(bureau), 1, 'Le 31 août est chargé dans sa propre période');
  await bureau.locator('#equipe-suiv').click();
  await bureau.waitForFunction(() => S.mois === 9 && document.querySelector('.equipe-tableau .cellule[data-jour="2026-09-01"]'));
  assert.equal(await nbJoursBO(bureau), 6, 'Le retour en septembre ne fabrique pas de données pour août');
  for (const largeur of [800, 801]) {
    await bureau.setViewportSize({ width: largeur, height: 900 });
    await sansDebordement(bureau, 'Bureau au seuil ' + largeur + ' px');
    assert.equal(await bureau.locator('#adm-menu').isVisible(), largeur === 800, 'Seuil du menu mobile');
    assert.equal(await bureau.locator('.equipe-mobile').isVisible(), largeur === 800, 'Seuil des fiches mobiles');
    assert.equal(await bureau.locator('.equipe-tableau').isVisible(), largeur === 801, 'Seuil du tableau ordinateur');
  }
  await bureau.setViewportSize({ width: 1440, height: 900 });
  console.log('✓ Bureau ordinateur : mois complet par défaut, contrôle, semaine et revue');

  const mobile = await ecran('admin', 390);
  assert.equal(await mobile.locator('#adm-menu').getAttribute('aria-expanded'), 'false');
  await atteignable(mobile, '#adm-menu', 'Menu du bureau mobile');
  assert(await mobile.locator('.equipe-mobile').isVisible());
  assert(!(await mobile.locator('.equipe-tableau').isVisible()));
  assert.equal(await mobile.locator('.equipe-mobile .equipe-fiche').count(), 3);
  await sansDebordement(mobile, 'Bureau mobile');
  await capture(mobile, 'bureau-mobile');
  await mobile.locator('#adm-menu').click();
  for (const nom of ['equipe', 'employes', 'export', 'messages', 'journal']) {
    await atteignable(mobile, '#adm-sidebar [data-ong="' + nom + '"]', 'Menu mobile ' + nom);
  }
  await capture(mobile, 'bureau-mobile-menu');
  await mobile.locator('#adm-menu').click();
  for (const nom of ['employes', 'export', 'messages', 'journal', 'equipe']) await afficherOngletBO(mobile, nom, true);
  await mobile.locator('.equipe-mobile .equipe-fiche').first().click();
  await mobile.locator('#voile-det.ouvert').waitFor({ state: 'visible' });
  await mobile.locator('#det-fermer').click();
  await mobile.setViewportSize({ width: 320, height: 664 });
  await mobile.evaluate(() => window.scrollTo(0, 0));
  await sansDebordement(mobile, 'Bureau à 320 px');
  await atteignable(mobile, '#adm-menu', 'Menu du bureau à 320 px');
  console.log('✓ Bureau mobile : menu tactile complet, fiches d’équipe et contrôle des journées accessibles');

  const compta = await ecran('compta', 1440);
  assert.equal(await compta.evaluate(()=>localStorage.getItem('hor_token')),null);
  assert(!(await compta.locator('#v-admin').isVisible()), 'Ancienne session comptable fermée');
  assert(!(await compta.locator('#ong-btn-journal').isVisible()), 'La refonte ne montre pas le journal à la fiduciaire');
  assert(!(await compta.locator('#mj-approuver').isVisible()), 'Aucune action comptable');
  for (const ctx of contexts) for (const page of ctx.pages()) {
    const ecritures = await page.evaluate(() => window.__appels.filter(a => /^(enregistrer_jour|admin_enregistrer_jour|supprimer_jour|admin_supprimer_jour|admin_approuver)$/.test(a.nom)));
    assert.deepEqual(ecritures, [], 'Naviguer ne modifie aucune feuille de temps');
  }
  assert.deepEqual(erreurs, [], 'Aucune erreur JavaScript');
  console.log('✓ Navigation sans écriture d’horaires ni requête réelle ; rôles conservés');
} finally {
  for (const ctx of contexts) await ctx.close();
  await navigateur.close();
}

import assert from 'node:assert/strict';
// Essai d’écran, serveur simulé : la bande de jours, les états, la hauteur.
// Lancer : npm i playwright && node tests/ecran-technicien.mjs
import { chromium } from 'playwright';
const SAMI = { id: 'E1', prenom: 'Sami', nom: 'Ferjani', metier: 'Ferblantier', role: 'employe',
  actif: true, demo: false, matin_debut_def: '08:00', matin_fin_def: '12:00',
  apm_debut_def: '13:00', apm_fin_def: '17:00' };
const j = (jour, md, mf, ad, af, o = {}) => ({ id: jour, employe_id: 'E1', jour,
  matin_type: 'travail', matin_debut: md, matin_fin: mf, apm_type: 'travail',
  apm_debut: ad, apm_fin: af, remarque: o.rem || '', approuve: !!o.val, confirme: o.conf !== false,
  saisi_par: 'E1' });
const PTG = [
  j('2026-09-01','08:00','12:00','13:00','17:00',{val:true}),
  j('2026-09-02','08:00','12:00','13:00','17:30',{val:true, rem:'Fin de chantier'}),
  j('2026-09-04','07:00','12:00','13:00','18:00',{conf:false}),   // posée, à confirmer
];
// le 3 manque, le 7 (aujourd'hui) n'est pas saisi

const nav = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const pg = await ctx.newPage();
await pg.addInitScript(({ SAMI, PTG }) => {
  localStorage.setItem('hor_token', 'tok'); localStorage.setItem('hor_moi', JSON.stringify(SAMI));
  const rep = o => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (u, o) => {
    const n = String(u).split('/rpc/')[1];
    if (n === 'mes_pointages') return rep({ ok: true, employe: SAMI, pointages: PTG });
    if (n === 'messages_lire') return rep({ ok: true, messages: [], non_lus: 0, fils: [], fil: null, autres_mois: [] });
    return rep({ ok: true });
  };
}, { SAMI, PTG });
await pg.goto(new URL('../app/index.html', import.meta.url).href);
await pg.waitForTimeout(900);
await pg.evaluate(() => { S.annee = 2026; S.mois = 9; S.auj = '2026-09-07';
  S.jourSel = '2026-09-07'; S.vueEmp = 'aujourdhui'; renderEmp(); });
await pg.waitForTimeout(400);

const D = new URL('../work/essais/', import.meta.url).pathname;
await pg.screenshot({ path: D + 'tech-1.png' });

assert.equal(await pg.locator('#derniers-liste button').count(),3);
assert.equal(await pg.locator('[data-pointe-action], #btn-pointer').count(),0);
await pg.click('#btn-tout-mois');
await pg.click('#emp-liste [data-jour="2026-09-01"]');
assert.match(await pg.innerText('#pointe-contenu'),/8h00 validées/);
await pg.click('#pointe-fermer');
assert.equal(await pg.locator('#emp-liste button').count(),30);
await nav.close();

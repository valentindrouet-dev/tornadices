// Vérifications du moteur V6, des campagnes et des probabilités.
// `node tests/moteur.test.js` — quelques secondes.

import { Moteur } from '../src/core/engine.js';
import {
  configDepuis, configParDefaut, placement, MISE_EN_PLACE, NOMBRES_JOUEURS, CARTES, COMBOS,
  FACES_OFFICIELLES, ecartsDeRegles, comboServie, CARTES_PAR_ID, PROFILS_IA,
} from '../src/core/config.js';
import { lancerCampagne, creerCampagne, wilson } from '../src/core/sim.js';
import { probaLancerUnique, courseCombinaison, courseAvecGarde } from '../src/core/proba.js';
import { makeRng } from '../src/core/rng.js';

let echecs = 0;
function verifier(nom, condition, detail = '') {
  if (condition) console.log(`  ok   ${nom}`);
  else { echecs++; console.log(`  ÉCHEC ${nom}${detail ? ' — ' + detail : ''}`); }
}
const ia = (n, profil = 'equilibre') => Array.from({ length: n }, (_, i) => ({ nom: `J${i + 1}`, type: 'ia', profil }));
const proche = (a, b, tol) => Math.abs(a - b) <= tol;
// Une partie réduite à la Chauffe puis une seule carte : la manche 2 la joue.
const avecCarte = (id, nb, extra = {}) => ({
  ...configParDefaut(nb), cartes: ['chauffe', id], melangerCartes: false, ...extra,
});

// ── 1. Mise en place V6 ──────────────────────────────────────────────────────
console.log('\nMise en place');
verifier('3 à 6 joueurs', NOMBRES_JOUEURS.join() === '3,4,5,6');
verifier('équipes alternées, Cow-boy à effectif impair',
  placement(4).join() === 'bleu,jaune,bleu,jaune' && placement(5).join() === 'bleu,jaune,bleu,jaune,vert'
  && placement(3).join() === 'bleu,jaune,vert');
verifier('lots : 2, 2, 3, 3', [3, 4, 5, 6].map((n) => configParDefaut(n).lots).join() === '2,2,3,3');
verifier('Jetons Équipe : autant que de joueurs par équipe, 2 par joueur à trois',
  [3, 4, 5, 6].map((n) => configParDefaut(n).jetons).join() === '2,2,2,3'
  && configParDefaut(3).jetonsVert === 2 && configParDefaut(5).jetonsVert === 1);
verifier('le Cow-boy suit les équipes quand on ne règle que les leurs',
  configDepuis({ cartes: { 5: 6 } }, 5).cartesVert === 6 && configDepuis({ jetons: { 5: 4 } }, 5).jetonsVert === 1);
verifier('cartes pour gagner : 3 à trois joueurs, 4 sinon ; 5 dés par lot ; 10 manches au plus',
  [3, 4, 5, 6].map((n) => configParDefaut(n).cartesPourGagner).join() === '3,4,4,4' && configParDefaut(3).cartesVert === 3
  && configParDefaut(5).cartesVert === 4 && configParDefaut(6).desParLot === 5 && configParDefaut(6).manchesMax === 10);
verifier('faces : 2 Réveil, 2 Sommeil, 1 Abri, 1 Tornade',
  FACES_OFFICIELLES.slice().sort().join() === 'grange,lune,lune,soleil,soleil,tornade');
verifier('quatre combinaisons à 3 dés', COMBOS.map((c) => c.id).join() === 'reveil,abri,sommeil,envol'
  && COMBOS.every((c) => Object.values(c.requis).join() === '3'));
verifier('aucun écart sans réglage', NOMBRES_JOUEURS.every((n) => ecartsDeRegles({}, {}, n).length === 0));
verifier('un réglage se lit comme un écart',
  ecartsDeRegles({ jetons: { 6: 1 } }, {}, 6).length === 1 && ecartsDeRegles({ jetons: { 6: 1 } }, {}, 4).length === 0);
verifier('réglages hors bornes ramenés', configDepuis({ desParLot: 99, lots: { 4: -3 } }, 4).desParLot === 12
  && configDepuis({ lots: { 4: -3 } }, 4).lots === 1 && configDepuis({}, 9).nbJoueurs === 6);
verifier('le paquet : 17 cartes imprimées et la Silencieuse',
  CARTES.map((c) => c.id).join() === 'chauffe,paisible,maladroite,tricheurs,chapardeuse,siecle,mega,sommeil,vaches,poules,reveilEquipe,silencieuse,equilibrage,frenetique,noix,hurlante,soporifique,injuste'
  && CARTES_PAR_ID.chauffe.texte === 'Jouez cette Carte Tornade en premier');
verifier('combinaison vide jamais servie', !comboServie({ soleil: 5 }, {}) && comboServie({ soleil: 3 }, { soleil: 3 }));

// ── 2. Parties menées à terme, invariants ────────────────────────────────────
console.log('\nParties et invariants');
for (const n of NOMBRES_JOUEURS) {
  const cfg = configParDefaut(n);
  let ok = true, detail = '';
  const noter = (d) => { if (ok) { ok = false; detail = d; } };
  for (let g = 0; g < 40; g++) {
    const m = new Moteur(cfg, ia(n), `inv-${n}-${g}`);
    // Un Abri ne se joue qu'éveillé ; un dé figé ne roule plus.
    const depart = m._demanderDepart.bind(m);
    m._demanderDepart = (j, motif, dispo) => { if (dispo && dispo.id === 'abri' && !j.eveille) noter('Abri endormi'); depart(j, motif, dispo); };
    const poser = m._poserDes.bind(m);
    m._poserDes = (lot, indices) => {
      if (indices.some((i) => lot.des[i].verrou)) noter('dé figé relancé');
      poser(lot, indices);
    };
    // La manche se gagne au dernier jeton : autant d'Abris que de jetons posés.
    const attendus = { bleu: cfg.jetons, jaune: cfg.jetons, vert: cfg.jetonsVert };
    if (g === 0 && Object.values(m.equipes).some((e) => e.objectif !== attendus[e.id])) noter('jetons de départ faux');
    const fin = m._finManche.bind(m);
    m._finManche = (eq, cause) => {
      if (cause && cause.raison === 'abri' && m.equipes[eq].abris !== m.equipes[eq].objectif) noter('manche gagnée avant le dernier jeton');
      if (Object.values(m.equipes).some((e) => e.abris > e.objectif)) noter('plus d’Abris que de jetons');
      fin(eq, cause);
    };
    let t = 0;
    while (!m.termine && t < 4e6) {
      t += 700;
      m.avancerJusqua(t);
      if (m.termine || m.transition) continue;
      const lots = m.joueurs.reduce((s, j) => s + j.lots.length, 0) + m.transits.length;
      const attendu = Math.min(n, cfg.lots);
      if (lots !== attendu) noter(`${lots} lots au lieu de ${attendu}`);
      if (m.joueurs.some((j) => j.lots.length > 1)) noter('deux lots dans une main');
    }
    const r = m.resultat();
    if (!m.termine) noter('partie sans fin');
    if (r.raison === 'cartes' && r.equipes[r.vainqueur].cartes < m.cartesPourGagner(r.vainqueur)) noter('vainqueur sans ses cartes');
    const chauffe = m.statsManches[0];
    if (chauffe.carte !== 'chauffe' || (chauffe.vainqueur && !chauffe.compte)) noter('Chauffe mal jouée');
  }
  verifier(`${n} joueurs : 40 parties conformes`, ok, detail);
}

const a = new Moteur(configParDefaut(5), ia(5), 'memes').jouerJusquAuBout();
const b = new Moteur(configParDefaut(5), ia(5), 'memes').jouerJusquAuBout();
const c = new Moteur(configParDefaut(5), ia(5), 'autres').jouerJusquAuBout();
verifier('même graine, même partie', JSON.stringify(a) === JSON.stringify(b));
verifier('autre graine, autre partie', JSON.stringify(a) !== JSON.stringify(c));
{
  const avec = new Moteur(configParDefaut(4), ia(4), 'journal');
  const sans = new Moteur(configParDefaut(4), ia(4), 'journal', { journal: false });
  verifier('le journal ne change pas la partie',
    JSON.stringify(avec.jouerJusquAuBout()) === JSON.stringify(sans.jouerJusquAuBout()) && avec.journal.length > 0 && !sans.journal.length);
}

// ── 3. Qui reçoit les dés ────────────────────────────────────────────────────
console.log('\nLots de départ');
{
  const porteurs = (m) => m.joueurs.filter((j) => j.lots.length).map((j) => j.equipe).sort().join();
  verifier('manche 1 : les Jaunes', porteurs(new Moteur(configParDefaut(4), ia(4), 'd4')) === 'jaune,jaune');
  verifier('le Cow-boy prend le lot restant', porteurs(new Moteur(configParDefaut(5), ia(5), 'd5')) === 'jaune,jaune,vert'
    && porteurs(new Moteur(configParDefaut(3), ia(3), 'd3')) === 'jaune,vert');
  let perdants = true, vert = true, tricheurs = true, sensVus = new Set();
  for (let g = 0; g < 60; g++) {
    const m = new Moteur(configParDefaut(g % 2 ? 5 : 4), ia(g % 2 ? 5 : 4), `des-${g}`);
    sensVus.add(m.sens);
    m.onDebutManche = ({ manche, porteurs: p }) => {
      const avant = m.statsManches[manche - 2];
      if (!avant || !avant.vainqueur) return;
      const equipes = p.map((id) => m.joueurs[id].equipe);
      if (m.equipes.vert && !equipes.includes('vert')) vert = false;
      if (avant.vainqueur === 'vert') return;
      const garde = avant.carte === 'tricheurs';
      const attendue = garde ? avant.vainqueur : (avant.vainqueur === 'bleu' ? 'jaune' : 'bleu');
      if (!equipes.includes(attendue) || m.equipeDes !== attendue) { if (garde) tricheurs = false; else perdants = false; }
    };
    m.jouerJusquAuBout();
  }
  verifier('les perdants reçoivent les lots', perdants);
  verifier('Tricheurs : les gagnants les gardent', tricheurs);
  verifier('le Cow-boy garde toujours un lot', vert);
  verifier('Carte Rotation posée au hasard', sensVus.size === 2);
}

// ── 4. Abris et tourbillon ───────────────────────────────────────────────────
console.log('\nAbris et tourbillon');
{
  const r6 = lancerCampagne(configParDefaut(6), ia(6), 'abris6', 60);
  const r4 = lancerCampagne(configParDefaut(4), ia(4), 'abris4', 60);
  verifier('la Chauffe se gagne comme une autre carte',
    r6.parCarte.find((c) => c.id === 'chauffe').jouee === 60 && r6.premierGain.parties === 60);
  verifier('le tourbillon existe', r6.totaux.pousses > 0 && r4.totaux.pousses > 0);
  // Un lot qui arrive chez un porteur le force à passer le sien.
  const m = new Moteur(configParDefaut(4), ia(4), 'tourbillon');
  const de = m.joueurs.find((j) => j.lots.length);
  const vers = m._suivant(de);
  vers.lots = [m._nouveauLot()];
  const lot = de.lots[0];
  m._envoyerLot(de, lot, 'combo');
  m.avancerJusqua(m.now + m.cfg.dureePassage + 1);
  verifier('arrivée sur un porteur : son lot repart', vers.lots.length === 1 && vers.lots[0] === lot && vers.stats.pousses === 1);
}

// ── 5. Cartes Tornade ────────────────────────────────────────────────────────
console.log('\nCartes Tornade');
{
  const manche2 = (id, nb, extra) => {
    const m = new Moteur(avecCarte(id, nb, extra), ia(nb), `carte-${id}`);
    while (!m.termine && m.manche < 2) m.avancerJusqua(m.now + 500);
    return m;
  };
  // Paisible : un seul dé relancé à la fois, sauf le lot neuf.
  let m = manche2('paisible', 4);
  let unParUn = true;
  const lancer = m._demarrerLancer.bind(m);
  m._demarrerLancer = (j, i) => {
    const neuf = j.lots[0] && j.lots[0].des.some((d) => d.sym === null);
    const res = lancer(j, i);
    if (!neuf && j.lots[0] && j.lots[0].des.filter((d) => d.roule).length > 1) unParUn = false;
    return res;
  };
  m.jouerJusquAuBout();
  verifier('Paisible : un dé à la fois', unParUn && m.statsManches.length === 2);

  // Tornade du Réveil : quatre soleils réveillent toute l'équipe.
  m = manche2('reveilEquipe', 6);
  const lanceur = m.joueurs[0];
  for (const j of m.joueurs) j.eveille = false;
  m._effet(lanceur, { source: 'carte', id: 'reveilEquipe', effet: 'reveillerEquipe' });
  verifier('Réveil : toute l’équipe se réveille, pas les autres',
    m.joueurs.every((j) => j.eveille === (j.equipe === lanceur.equipe)));

  let double = true, vole = false, combos = { mega: 0, sommeil: 0, reveilEquipe: 0 };
  for (let g = 0; g < 30; g++) {
    const r = new Moteur(avecCarte('siecle', 4), ia(4), `siecle-${g}`).jouerJusquAuBout();
    // Pioche de deux cartes : la seconde carte du Siècle n'existe pas, deux cartes gagnées en tout.
    if (r.equipes.bleu.cartes + r.equipes.jaune.cartes !== 2) double = false;
    const s = new Moteur({ ...configParDefaut(4), cartes: ['chauffe', 'paisible', 'chapardeuse', 'siecle', 'maladroite'], melangerCartes: false },
      ia(4), `vol-${g}`);
    s.jouerJusquAuBout();
    const [, p, ch] = s.statsManches;
    if (p.vainqueur && ch.vainqueur && p.vainqueur !== ch.vainqueur) {
      // Après le vol, le premier gagnant n'a plus rien pour la manche 4.
      vole = true;
    }
    for (const id of ['mega', 'sommeil', 'reveilEquipe']) {
      const x = new Moteur(avecCarte(id, 4), ia(4), `combo-${id}-${g}`).jouerJusquAuBout();
      combos[id] += x.statsManches[1] ? x.statsManches[1].comboCarte : 0;
    }
  }
  verifier('Siècle : pas de seconde carte quand la pioche est vide', double);
  verifier('Chapardeuse : la partie va au bout avec un vol possible', vole);
  verifier('les combinaisons de carte sortent (Sommeil, Réveil)', combos.sommeil > 0 && combos.reveilEquipe > 0,
    JSON.stringify(combos));
  // Siècle et cartes doubles avec une vraie pioche.
  const d = new Moteur({ ...configParDefaut(4), cartes: ['chauffe', 'siecle', 'paisible', 'maladroite'], melangerCartes: false }, ia(4), 'double');
  while (!d.termine && d.manche < 3) d.avancerJusqua(d.now + 500);
  const gagnees = (m, n) => m.equipes[m.statsManches[1].vainqueur].cartes.length - (m.statsManches[0].vainqueur === m.statsManches[1].vainqueur ? 1 : 0) === n;
  verifier('Siècle : deux cartes d’un coup', gagnees(d, 2));
  const v = new Moteur({ ...configParDefaut(4), cartes: ['chauffe', 'vaches', 'paisible', 'maladroite'], melangerCartes: false }, ia(4), 'vaches');
  while (!v.termine && v.manche < 3) v.avancerJusqua(v.now + 500);
  verifier('Tornade de Vaches : double pour les Bleus seulement',
    gagnees(v, v.statsManches[1].vainqueur === 'bleu' ? 2 : 1));
  verifier('toutes les cartes ont un nom et un texte', CARTES.every((x) => x.nom && x.texte) && CARTES.length === 18);
}

// ── 5 bis. Les six Tornades de décembre ──────────────────────────────────────
console.log('\nTornades d’Équilibrage, Frénétique, à la Noix, Hurlante, Soporifique, Injuste');
{
  // Une manche de Chauffe, puis la carte : en manche 2, une équipe a déjà une carte.
  const enManche2 = (id, nb, graine) => {
    const m = new Moteur(avecCarte(id, nb), ia(nb), graine);
    while (!m.termine && m.manche < 2) m.avancerJusqua(m.now + 300);
    return m;
  };
  const base = (m, e) => (e.id === 'vert' ? m.cfg.jetonsVert : m.cfg.jetons);
  let equi = true, noix = true, injuste = true, sopo = true, essais = 0;
  for (let g = 0; g < 25; g++) {
    const nb = g % 2 ? 5 : 4;
    const e1 = enManche2('equilibrage', nb, `eq-${g}`);
    for (const e of Object.values(e1.equipes)) if (e.objectif !== base(e1, e) + (e.id === 'vert' ? 1 : 0)) equi = false;
    const n = enManche2('noix', nb, `noix-${g}`);
    const max = Math.max(...Object.values(n.equipes).map((e) => e.cartes.length));
    for (const e of Object.values(n.equipes)) if (e.objectif !== base(n, e) + (max > 0 && e.cartes.length === max ? 1 : 0)) noix = false;
    const i = enManche2('injuste', nb, `inj-${g}`);
    const min = Math.min(...Object.values(i.equipes).map((e) => e.cartes.length));
    for (const e of Object.values(i.equipes)) if (e.objectif !== Math.max(1, base(i, e) - (e.cartes.length === min ? 1 : 0))) injuste = false;
    const so = enManche2('soporifique', nb, `sop-${g}`);
    if (so.manche === 2 && !so.termine) {
      essais++;
      const minS = Math.min(...Object.values(so.equipes).map((e) => e.cartes.length));
      // Juste après l'ouverture de la manche : les dernières sont debout, les autres non.
      const m2 = new Moteur(avecCarte('soporifique', nb), ia(nb), `sop-${g}`);
      m2.onDebutManche = ({ manche }) => {
        if (manche !== 2) return;
        for (const j of m2.joueurs) if (j.eveille !== (m2.equipes[j.equipe].cartes.length === minS)) sopo = false;
      };
      while (!m2.termine && m2.manche < 2) m2.avancerJusqua(m2.now + 300);
    }
  }
  verifier('Équilibrage : le joueur seul doit sauver un jeton de plus', equi);
  verifier('à la Noix : l’équipe en tête (et les ex æquo) doit sauver un jeton de plus', noix);
  verifier('Injuste : les dernières sauvent un jeton de moins, jamais moins d’un', injuste);
  verifier('Soporifique : les dernières commencent réveillées', sopo && essais > 5);

  // Frénétique : exactement deux dés par relance (hors lot neuf), tant que deux
  // dés au moins ne sont pas des tornades.
  const f = enManche2('frenetique', 4, 'fren');
  let deux = true, vus = 0;
  const lancer = f._demarrerLancer.bind(f);
  f._demarrerLancer = (j, idx) => {
    const lot = j.lots[0];
    const neuf = lot && lot.des.some((d) => d.sym === null);
    const avant = lot ? lot.des.filter((d) => d.roule).length : 0;
    const horsTornades = lot ? lot.des.filter((d) => !d.verrou).length : 0;
    const res = lancer(j, idx);
    if (!neuf && res) {
      vus++;
      if (lot.des.filter((d) => d.roule).length - avant !== Math.min(2, horsTornades)) deux = false;
    }
    return res;
  };
  f.jouerJusquAuBout();
  verifier('Frénétique : exactement deux dés par relance', deux && vus > 20);

  // Le cas vécu : 2 tornades, 2 soleils et un dé libre ; on ne désigne que ce dé
  // (Espace avec « ne pas relancer les Soleils ») : un soleil part avec lui.
  const specH = ia(4); specH[0] = { nom: 'Moi', type: 'humain' };
  const fh = new Moteur(avecCarte('frenetique', 4), specH, 'fren-humain');
  while (!fh.termine && (fh.manche < 2 || !fh.joueurs[0].lots.length)) fh.avancerJusqua(fh.now + 200);
  const moi = fh.joueurs[0];
  const lotH = moi.lots[0];
  ['tornade', 'tornade', 'soleil', 'soleil', 'lune'].forEach((sym, i) => Object.assign(lotH.des[i], { sym, verrou: sym === 'tornade', roule: false }));
  lotH.lance = true; moi.fige = false; moi.departEnAttente = null;
  fh.lancerHumain(0, [4]);
  const partis = lotH.des.map((d, i) => (d.roule ? i : -1)).filter((i) => i >= 0);
  verifier('Frénétique : un seul dé désigné, un second part d’office', partis.length === 2 && partis.includes(4) && partis.some((i) => i === 2 || i === 3),
    JSON.stringify(partis));

  // Hurlante : un jeton sauvé qui ne finit pas la manche rendort le joueur.
  let rendormi = 0, reste = true;
  for (let g = 0; g < 10; g++) {
    const h = enManche2('hurlante', 6, `hur-${g}`);
    const abri = h._abri.bind(h);
    h._abri = (j) => {
      const fin = h.equipes[j.equipe].abris + 1 >= h.equipes[j.equipe].objectif;
      abri(j);
      if (h.carte && h.carte.id === 'hurlante' && !fin) { if (j.eveille) reste = false; else rendormi++; }
    };
    h.jouerJusquAuBout();
  }
  verifier('Hurlante : on se rendort après un jeton sauvé', reste && rendormi > 0);
}

// ── 6. Probabilités : le calcul exact et le moteur disent la même chose ──────
console.log('\nProbabilités');
{
  const exact = probaLancerUnique(FACES_OFFICIELLES, 5, { soleil: 3 });
  verifier('Réveil au premier lancer : 51/243', proche(exact, 51 / 243, 1e-12));
  verifier('Abri au premier lancer : 276/7776', proche(probaLancerUnique(FACES_OFFICIELLES, 5, { grange: 3 }), 276 / 7776, 1e-12));
  // Fréquence observée dans le moteur, sur les premiers lancers de dormeurs.
  let essais = 0, reveils = 0;
  for (let g = 0; g < 400; g++) {
    const m = new Moteur(configParDefaut(4), ia(4, 'logique'), `proba-${g}`, { journal: false });
    const fin = m._finLancer.bind(m);
    m._finLancer = (j, indices) => {
      const premier = j.lancersLot === 1 && indices.length === 5;
      const dormait = !j.eveille;
      fin(j, indices);
      if (premier && dormait && m.carte && !m.carte.combo) {
        essais++;
        if (j.departEnAttente && j.departEnAttente.dispo && j.departEnAttente.dispo.id === 'reveil') reveils++;
      }
    };
    m.jouerJusquAuBout();
  }
  const obs = wilson(reveils, essais);
  verifier(`moteur : ${(obs.part * 100).toFixed(1)} % de Réveils au premier lancer (${essais} lancers)`,
    essais > 3000 && exact > obs.bas - 0.005 && exact < obs.haut + 0.005, `exact ${(exact * 100).toFixed(1)} %`);

  const sommeil = [{ requis: { lune: 3 } }];
  const tout = courseCombinaison(FACES_OFFICIELLES, 5, { grange: 3 }, { arretsForces: sommeil });
  const garde = courseAvecGarde(FACES_OFFICIELLES, 5, { grange: 3 }, { arretsForces: sommeil }, 20000, makeRng('garde'));
  verifier('course : réussite + perte = 1', proche(tout.reussite + tout.perdu, 1, 1e-9) && tout.reussite > 0 && tout.reussite < 1);
  verifier('garder les bons dés vaut mieux que tout relancer', garde.reussite > tout.reussite);
  const seul = courseCombinaison(FACES_OFFICIELLES, 5, { soleil: 3 });
  verifier('Réveil : premier lancer cohérent avec la course', proche(seul.premierLancer, exact, 1e-12) && seul.reussite > exact);
}

// ── 7. Campagnes du Laboratoire ──────────────────────────────────────────────
console.log('\nCampagnes');
{
  const cfg = configParDefaut(6);
  const r = lancerCampagne(cfg, ia(6), 'camp', 300);
  const total = Object.values(r.victoires).reduce((s, x) => s + x, 0);
  verifier('autant de résultats que de parties', total === 300 && r.nbParties === 300);
  verifier('parts de victoire bornées par leur intervalle',
    r.parts.every((p) => p.bas <= p.part && p.part <= p.haut && p.haut - p.bas < 0.13) && r.marge > 0 && r.marge < 0.07);
  verifier('parties concluantes', r.concluantes > 0.95, String(r.concluantes));
  const tranches = creerCampagne(cfg, ia(6), 'camp');
  tranches.jouer(120); tranches.jouer(180);
  const strip = (x) => JSON.stringify({ ...x, calculMs: 0 });
  verifier('par tranches ou d’un trait : même résultat', strip(tranches.resultat()) === strip(r));
  verifier('Wilson : 50/100 → 40,4 % à 59,6 %', proche(wilson(50, 100).bas, 0.4038, 5e-4) && proche(wilson(50, 100).haut, 0.5962, 5e-4));
  verifier('Wilson reste dans [0, 1]', wilson(0, 20).bas === 0 && wilson(20, 20).haut === 1 && wilson(0, 0).part === 0);
  // Les deux équipes jouent le même jeu : à effectif pair, aucune ne domine nettement.
  const p = lancerCampagne(configParDefaut(4), ia(4, 'logique'), 'equite', 600);
  const bleu = p.parts.find((x) => x.equipe === 'bleu');
  verifier(`4 joueurs logiques : Bleus à ${(bleu.part * 100).toFixed(0)} %`, bleu.part > 0.3 && bleu.part < 0.7);
  // Le caractère des IA se voit : le logique bat le très pénible, qui ne vise jamais l'Abri.
  const spec = ia(4).map((j, i) => ({ ...j, profil: i % 2 ? 'tresPenible' : 'logique' }));
  const duel = lancerCampagne(configParDefaut(4), spec, 'profils', 300);
  verifier('les Logiques battent les Très pénibles', duel.parts.find((x) => x.equipe === 'bleu').bas > 0.6);
  verifier('tous les profils jouent', Object.keys(PROFILS_IA).every((id) => lancerCampagne(configParDefaut(3), ia(3, id), `p-${id}`, 5).nbParties === 5));
}

// ── 8. Joueur humain ─────────────────────────────────────────────────────────
console.log('\nJoueur humain');
{
  const spec = ia(4);
  spec[1] = { nom: 'Moi', type: 'humain' };
  const m = new Moteur(configParDefaut(4), spec, 'humain');
  const moi = m.joueurs[1];
  verifier('l’humain attend son geste', moi.lots.length === 1 && moi.attente && moi.attente.indicesLibres.length === 5);
  verifier('il lance', m.lancerHumain(1) && moi.lots[0].des.every((d) => d.roule));
  m.avancerJusqua(m.cfg.dureeLancer + 1);
  verifier('les dés se posent', moi.lots.length === 0 || moi.lots[0].des.every((d) => d.sym));
  verifier('un autre joueur ne lance pas à sa place', !m.lancerHumain(0));
  // Une partie entière, l'humain relançant dès qu'il peut.
  let t = 0;
  while (!m.termine && t < 3e6) {
    t += 400;
    m.avancerJusqua(t);
    if (m.choixSens && !m.choixSens.decide) m.choisirSens(true);
    if (moi.attente && moi.lots.length) m.lancerHumain(1, moi.attente.indicesLibres.filter((i) => moi.lots[0].des[i].sym !== (moi.eveille ? 'grange' : 'soleil')));
  }
  verifier('partie avec humain menée à terme', m.termine && m.vainqueur);
}

// ── 9. Thèmes ────────────────────────────────────────────────────────────────
console.log('\nThèmes');
{
  // Le moteur charge les modules avec leur empreinte de version : on charge les mêmes, sinon Node en
  // garderait deux copies, et le thème appliqué ici n'atteindrait pas le moteur.
  const { readFileSync } = await import('node:fs');
  const v = readFileSync(new URL('../src/core/engine.js', import.meta.url), 'utf8').match(/themes\.js(\?v=[\d.]+)/)[1];
  const { appliquerTheme, MOTS, cri, personnage } = await import(`../src/core/themes.js${v}`);
  const { EQUIPES: E, COMBOS: C, CARTES_PAR_ID: K, configParDefaut: cpd } = await import(`../src/core/config.js${v}`);
  const { Moteur: MoteurV } = await import(`../src/core/engine.js${v}`);
  appliquerTheme('engins');
  const engins = E.jaune.animal === 'Budies' && E.bleu.animal === 'Nadoes' && E.vert.un === 'Docteur'
    && C.map((c) => c.nom).join('|') === 'Redresse !|Sauvé !|Retourne !|Pousse !' && K.vaches.nom === 'Tornade des Nadoes'
    && MOTS.eveille === 'Redressé' && E.jaune.embleme === 'banane';
  const m = new MoteurV(cpd(5), ia(5), 'theme');
  const r = m.jouerJusquAuBout();
  const issues = m.journal.filter((e) => e.type === 'tour').map((e) => e.issue);
  appliquerTheme('ranch');
  verifier('Engins : équipes, combinaisons, cartes et jetons renommés', engins);
  verifier('Engins : pas de « ! ! » au journal', issues.length > 0 && issues.every((x) => !/!\s*!/.test(x)) && issues.includes('Redresse !'));
  verifier('Ranch rétabli', E.jaune.animal === 'Poules' && C[0].nom === 'Réveil' && K.vaches.nom === 'Tornade de Vaches' && cri('Réveil') === 'Réveil !');
  verifier('le thème ne change pas la partie', JSON.stringify(r) === JSON.stringify(new MoteurV(cpd(5), ia(5), 'theme').jouerJusquAuBout()));
  verifier('personnages par rang dans l’équipe', personnage('jaune', null, 2).nom === 'Léon Tournepaon' && personnage('bleu', 'assemblage').nom === 'L’Assemblage');
}

console.log(echecs ? `\n${echecs} vérification(s) en échec.` : '\nToutes les vérifications passent.');
process.exit(echecs ? 1 : 0);

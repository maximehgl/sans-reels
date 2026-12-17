(function () {
  'use strict';

  // ---- Réglages : true = activé, false = désactivé ----
  const MASQUER_VIDEOS_DU_FIL = true; // masque les posts du fil qui sont une vidéo seule
  const BLOQUER_EXPLORER = false;     // true = la page Explorer renvoie à l'accueil

  const css = `
    /* Toucher comme dans une appli : pas de flash gris, de sélection ni de zoom par erreur */
    * { -webkit-tap-highlight-color: transparent; }
    html { touch-action: manipulation; }
    body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    input, textarea, [contenteditable="true"], [contenteditable="true"] * { -webkit-user-select: text !important; user-select: text !important; }

    /* Derrière la page : même couleur que l'en-tête, pour ne rien voir de noir en tirant le fil */
    html[data-sr-fond]:is([data-sr-page="accueil"], [data-sr-page="messages"]), html[data-sr-fond]:is([data-sr-page="accueil"], [data-sr-page="messages"]) body { background-color: var(--sr-fond) !important; }

    /* Onglet Reels du menu + onglet Reels des profils */
    a[href="/reels/"], a[href$="/reels/"] { display: none !important; }

    /* Vignettes de Reels (Explorer, profils), sans toucher aux messages privés */
    html:not([data-sr-page="messages"]) main a[href*="/reel/"] { visibility: hidden !important; pointer-events: none !important; }

    /* Reels du fil : jamais display:none sur le post, sinon Instagram perd ses repères et le fil saute. */
    article[data-sr] { position: relative !important; }
    article[data-sr="reduit"] { height: 44px !important; min-height: 0 !important; overflow: hidden !important; }
    article[data-sr="reduit"] > * { display: none !important; }
    article[data-sr="couvert"] > * { opacity: 0 !important; pointer-events: none !important; }
    article[data-sr]::after {
      content: "Reel masqué"; position: absolute; inset: 0; display: flex;
      align-items: center; justify-content: center;
      font: 13px -apple-system, sans-serif; color: #8e8e8e;
    }
  `;

  function injecterStyle() {
    if (document.getElementById('sans-reels')) return;
    const parent = document.head || document.documentElement;
    if (!parent) return;
    const style = document.createElement('style');
    style.id = 'sans-reels';
    style.textContent = css;
    parent.appendChild(style);
  }

  function versAppli(message) {
    try { window.webkit.messageHandlers.natif.postMessage(message); } catch (e) { /* hors de l'appli */ }
  }

  function typeDePage(chemin) {
    if (chemin === '/') return 'accueil';
    if (chemin.startsWith('/direct/')) return 'messages';
    if (chemin.startsWith('/stories/')) return 'stories';
    return 'autre';
  }

  // ---- Fil d'accueil ----
  // La décision est gardée par post : Instagram retire et remet les posts pendant le défilement.
  const decisions = new Map();

  function identifiant(article) {
    const lien = article.querySelector('a[href*="/p/"], a[href*="/reel/"]');
    const trouve = lien && lien.getAttribute('href').match(/\/(?:p|reel)\/([^/?#]+)/);
    return trouve ? trouve[1] : null;
  }

  function estCarrousel(article) {
    if (article.querySelector('li[style*="translateX"]')) return true;
    return [...article.querySelectorAll('button[aria-label]')].some((b) =>
      /^(next|suivant|go back|retour|revenir|précédent)\b/i.test(b.getAttribute('aria-label')));
  }

  const idDecide = new WeakMap();
  let dernierDefilement = 0;

  function trierArticle(article) {
    const id = identifiant(article);
    // Décidé avant que le lien du post n'apparaisse : on garde la décision.
    if (id && article.dataset.sr && idDecide.get(article) === null) {
      decisions.set(id, article.dataset.sr);
      idDecide.set(article, id);
    }
    let decision = id ? decisions.get(id) : undefined;
    if (!decision) {
      const reel = article.querySelector('a[href*="/reel/"]') ||
        (MASQUER_VIDEOS_DU_FIL && article.querySelector('video'));
      if (reel && !estCarrousel(article)) {
        // Pas encore à l'écran, ou visible sans défilement en cours : on réduit tout de suite.
        // Sinon on couvre sans changer la taille, et on réduit à l'arrêt du défilement.
        const haut = article.getBoundingClientRect().top;
        const immobile = !doigtPose && Date.now() - dernierDefilement > 250;
        decision = haut >= innerHeight || (immobile && haut >= 0) ? 'reduit' : 'couvert';
        if (id) decisions.set(id, decision);
        idDecide.set(article, id);
        if (decision === 'couvert') programmerReduction();
      }
    }
    if (decision) {
      if (article.dataset.sr !== decision) article.dataset.sr = decision;
      article.querySelectorAll('video').forEach((v) => { if (!v.paused) v.pause(); });
    } else if (article.dataset.sr && id) {
      delete article.dataset.sr; // élément réutilisé pour un autre post
    }
  }

  function trierFil() {
    if (typeDePage(location.pathname) !== 'accueil') return;
    document.querySelectorAll('article').forEach(trierArticle);
  }

  // Ne vérifie que les posts touchés par un changement, pas tout le fil.
  let pageModifiee = true;
  function surChangement(changements) {
    pageModifiee = true;
    if (typeDePage(location.pathname) !== 'accueil') return;
    const touches = new Set();
    for (const c of changements) {
      if (!c.addedNodes.length) continue;
      const parent = c.target instanceof Element ? c.target.closest('article') : null;
      if (parent) { touches.add(parent); continue; }
      for (const n of c.addedNodes) {
        if (!(n instanceof Element)) continue;
        if (n.matches('article')) touches.add(n);
        else for (const a of n.getElementsByTagName('article')) touches.add(a);
      }
    }
    touches.forEach(trierArticle);
  }

  document.addEventListener('play', (e) => {
    if (e.target instanceof Element && e.target.closest('article[data-sr]')) e.target.pause();
  }, true);

  // Un Reel couvert garde sa hauteur pendant le défilement. À l'arrêt, on le réduit sans
  // déplacer ce qui est au-dessus, ou le post suivant si son début est déjà passé.
  let doigtPose = false;
  let repos = 0;
  function reduireCouverts() {
    if (doigtPose || typeDePage(location.pathname) !== 'accueil') return;
    const caches = [...document.querySelectorAll('article[data-sr="couvert"]')];
    if (!caches.length) return;
    const visibles = [...document.querySelectorAll('article')].filter((a) => {
      const r = a.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight;
    });
    if (!visibles.length) return;
    let repere = visibles[0];
    let avant = repere.getBoundingClientRect().top;
    if (repere.dataset.sr === 'couvert' && avant < 0) {
      const suivant = visibles.find((a) => !a.dataset.sr);
      if (suivant) {
        repere = suivant;
        avant = repere.getBoundingClientRect().top;
      } else {
        avant = 56; // juste sous l'en-tête
      }
    }
    caches.forEach((a) => {
      const id = identifiant(a);
      if (id) decisions.set(id, 'reduit');
      a.dataset.sr = 'reduit';
    });
    const ecart = repere.getBoundingClientRect().top - avant;
    if (Math.abs(ecart) > 0.5) (zoneDefilante(repere) || document.scrollingElement).scrollTop += ecart;
    window.dispatchEvent(new Event('scroll')); // Instagram charge la suite si l'écran s'est vidé
  }
  function programmerReduction() {
    clearTimeout(repos);
    repos = setTimeout(reduireCouverts, 250);
  }
  document.addEventListener('scroll', () => {
    dernierDefilement = Date.now();
    programmerReduction();
  }, { capture: true, passive: true });

  // ---- Reel ouvert (par exemple reçu en message) : on le regarde, sans passer au suivant ----
  let venuDesMessages = false;

  // Rend { video, zone } si un lecteur de Reels est ouvert, sinon null.
  // Un simple post vidéo (ouvert depuis un profil, par exemple) doit rester défilable.
  function lecteurReels() {
    const chemin = location.pathname;
    const page = typeDePage(chemin);
    if (page === 'accueil' || page === 'stories' || chemin.startsWith('/p/')) return null;
    for (const video of document.querySelectorAll('video')) {
      const r = video.getBoundingClientRect();
      const visible = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (r.width < innerWidth * 0.8 || r.height < innerHeight * 0.5 || visible <= innerHeight * 0.3) continue;
      if (verrou && verrou.zone.isConnected && verrou.zone.contains(video)) return { video, zone: verrou.zone };
      const zone = zoneDefilante(video.parentElement);
      const parPages = zone && /\b(y|block|both)\b/.test(getComputedStyle(zone).scrollSnapType);
      if (page === 'messages' || /^\/reels?\//.test(chemin) || parPages || (venuDesMessages && zone)) return { video, zone };
    }
    return null;
  }

  function zoneDefilante(depuis) {
    for (let p = depuis; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
    }
    return null;
  }

  let verrou = null; // { zone, ancien }

  function deverrouiller() {
    if (!verrou) return;
    verrou.zone.style.overflowY = verrou.ancien;
    verrou = null;
  }

  function gererVerrou() {
    const lecteur = lecteurReels();
    if (!lecteur) { deverrouiller(); return; }
    if (verrou && verrou.zone === lecteur.zone) return;
    deverrouiller();
    const zone = lecteur.zone;
    if (!zone) return;
    verrou = { zone, ancien: zone.style.overflowY };
    zone.style.setProperty('overflow-y', 'hidden', 'important');
  }

  // Les commentaires ouverts par-dessus le Reel doivent rester défilables.
  function dansUnPanneau(cible, video) {
    for (let p = cible; p && p !== document.body; p = p.parentElement) {
      if (p.contains(video)) return false;
      if (p.getAttribute('role') === 'dialog') return true;
      if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return true;
    }
    return false;
  }

  let depart = null;
  document.addEventListener('touchstart', (e) => {
    depart = null;
    if (e.touches.length !== 1) return;
    const lecteur = lecteurReels();
    if (!lecteur || !(e.target instanceof Element) || dansUnPanneau(e.target, lecteur.video)) return;
    depart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    gererVerrou();
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!depart || e.touches.length !== 1) return;
    const dx = Math.abs(e.touches[0].clientX - depart.x);
    const dy = Math.abs(e.touches[0].clientY - depart.y);
    if (dy < dx) return; // geste horizontal : retour en arrière, etc.
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }, { capture: true, passive: false });

  // ---- Onglets : même ordre que l'appli Instagram, sans les Reels ----
  // Le geste est suivi par l'appli, qui appelle ensuite srAllerOnglet.
  const ONGLETS = ['/', '/direct/inbox/', '/explore/', 'profil'];
  let profil = null;
  try { profil = localStorage.getItem('sr-profil'); } catch (e) { /* stockage indisponible */ }

  function hrefOnglet(i) {
    return ONGLETS[i] === 'profil' ? profil : ONGLETS[i];
  }

  function ongletCourant() {
    return ONGLETS.findIndex((_, i) => hrefOnglet(i) === location.pathname);
  }

  // Barre du bas : le plus petit bloc qui contient Accueil, Recherche et Messages.
  function barre() {
    for (const lien of document.querySelectorAll('a[href="/explore/"]')) {
      for (let p = lien.parentElement; p && p !== document.body; p = p.parentElement) {
        if (!p.querySelector('a[href="/"]') || !p.querySelector('a[href^="/direct/"]')) continue;
        const r = p.getBoundingClientRect();
        if (r.height > 0 && r.height < 120 && r.bottom > innerHeight - 60) return p;
        break;
      }
    }
    return null;
  }

  function rangerBarre() {
    const b = barre();
    if (!b) return;
    const liens = [...b.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    const moi = liens.filter((h) => /^\/[\w.]+\/$/.test(h) && h !== '/explore/' && h !== '/reels/').pop();
    if (moi && moi !== profil) {
      profil = moi;
      try { localStorage.setItem('sr-profil', moi); } catch (e) { /* stockage indisponible */ }
    }
    if (!/flex|grid/.test(getComputedStyle(b).display)) return;
    for (const bloc of b.children) {
      const contient = (h) => bloc.matches('a[href^="' + h + '"]') || !!bloc.querySelector('a[href^="' + h + '"]');
      const rang = contient('/direct/') ? 1 : contient('/explore/') ? 2 : profil && contient(profil) ? 3
        : bloc.matches('a[href="/"]') || bloc.querySelector('a[href="/"]') ? 0 : -1;
      if (contient('/reels/')) bloc.style.setProperty('display', 'none', 'important'); // plus de trou à sa place
      else if (rang >= 0 && bloc.style.order !== String(rang)) bloc.style.order = String(rang);
    }
  }

  function contenuPret(i) {
    if (i === 0) return !!document.querySelector('article');
    if (i === 1) return document.images.length >= 4;
    return !!document.querySelector('main img');
  }

  // L'écran Messages n'a pas de barre du bas : on revient d'abord en arrière pour la retrouver.
  // Le trajet est noté, au cas où la page se rechargerait en route.
  let trajet = null; // { i, debut, arrivee, recul, reculs, clic }
  function noterTrajet() {
    try {
      if (trajet) sessionStorage.setItem('sr-trajet', JSON.stringify(trajet));
      else sessionStorage.removeItem('sr-trajet');
    } catch (e) { /* stockage indisponible */ }
  }

  function suivreTrajet() {
    if (!trajet) return;
    const { i } = trajet;
    const t = Date.now();
    if (ongletCourant() === i) {
      if (!trajet.arrivee) trajet.arrivee = t;
      const depuis = t - trajet.arrivee;
      if ((depuis > 80 && contenuPret(i)) || depuis > 900) {
        trajet = null;
        noterTrajet();
        versAppli({ type: 'arrive' });
        return;
      }
    } else if (!trajet.clic) {
      const b = barre();
      const lien = b && b.querySelector('a[href' + (i === 1 ? '^' : '') + '="' + hrefOnglet(i) + '"]');
      if (lien) {
        trajet.clic = true;
        noterTrajet();
        lien.click();
      } else if (trajet.reculs < 3 && history.length > 1 && t - trajet.recul > 350) {
        trajet.recul = t;
        trajet.reculs++;
        noterTrajet();
        history.back();
      } else if (t - trajet.debut > 1500) {
        trajet.clic = true;
        noterTrajet();
        location.assign(hrefOnglet(i));
      }
    } else if (t - trajet.debut > 5000) {
      trajet = null;
      noterTrajet();
      versAppli({ type: 'arrive' });
      return;
    }
    setTimeout(suivreTrajet, 40);
  }

  window.srAllerOnglet = (i) => {
    if (!hrefOnglet(i)) { versAppli({ type: 'arrive' }); return; }
    trajet = { i, debut: Date.now(), arrivee: 0, recul: 0, reculs: 0, clic: false };
    noterTrajet();
    suivreTrajet();
  };

  // ---- Gestes et vibrations ----
  // Bande qui défile sur le côté (stories, notes…). Un grand bloc n'en est pas une : c'est la page.
  function bandeHorizontale(cible) {
    for (let p = cible; p && p !== document.body; p = p.parentElement) {
      if (p.clientHeight < innerHeight * 0.5 && p.scrollWidth > p.clientWidth + 5 &&
          /auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
    }
    return false;
  }

  // Photos d'un carrousel sous le doigt : 'milieu', 'derniere', ou null si on touche le reste du post.
  function photosSous(cible, y) {
    const article = cible.closest('article');
    if (!article || !estCarrousel(article)) return null;
    const boutons = [...article.querySelectorAll('button[aria-label]')].filter((b) =>
      /^(next|suivant|go back|retour|revenir|précédent)\b/i.test(b.getAttribute('aria-label')));
    let r = [...article.querySelectorAll('li[style*="translateX"]')]
      .map((li) => li.getBoundingClientRect()).find((q) => q.height > 150);
    for (let p = boutons[0]; !r && p && p !== article; p = p.parentElement) {
      const q = p.getBoundingClientRect();
      if (q.height > 150) r = q;
    }
    if (r && (y < r.top || y > r.bottom)) return null;
    const derniere = boutons.length && !boutons.some((b) => /^(next|suivant)\b/i.test(b.getAttribute('aria-label')));
    return derniere ? 'derniere' : 'milieu';
  }

  let bordPris = null; // départ d'un geste parti du bord, par-dessus des photos

  let glisse = null;
  let dernierTap = { t: 0, x: 0, y: 0 };
  document.addEventListener('touchstart', (e) => {
    doigtPose = true;
    glisse = null;
    if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
    const { clientX: x, clientY: y } = e.touches[0];
    glisse = { x, y, t: Date.now() };
    bordPris = null;

    // Prévient l'appli si ce toucher peut faire glisser vers un autre onglet.
    const onglet = ongletCourant();
    if (onglet < 0) return;
    const libre = !e.target.closest('[role="dialog"], input, textarea') && !lecteurReels();
    const photos = photosSous(e.target, y);
    const bande = bandeHorizontale(e.target);
    // Depuis le bord de l'écran, on change toujours d'onglet, même sur des photos ou les stories.
    const versPrecedent = libre && onglet > 0 && (x < 32 || (!bande && !photos));
    const versSuivant = libre && onglet < ONGLETS.length - 1 && !!hrefOnglet(onglet + 1) &&
      (x > innerWidth - 32 || (!bande && photos !== 'milieu'));
    if ((photos || bande) && ((x < 32 && versPrecedent) || (x > innerWidth - 32 && versSuivant))) bordPris = { x, y };
    const b = barre();
    versAppli({
      type: 'toucher',
      precedent: versPrecedent,
      suivant: versSuivant,
      barre: b ? Math.max(0, innerHeight - b.getBoundingClientRect().top) : 0,
    });
  }, { capture: true, passive: true });

  // Les photos ne doivent pas défiler en même temps que l'onglet.
  document.addEventListener('touchmove', (e) => {
    if (!bordPris || e.touches.length !== 1) return;
    const dx = Math.abs(e.touches[0].clientX - bordPris.x);
    const dy = Math.abs(e.touches[0].clientY - bordPris.y);
    if (dx <= dy) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  }, { capture: true, passive: false });

  document.addEventListener('touchend', (e) => {
    doigtPose = e.touches.length > 0;
    programmerReduction();
    const debut = glisse;
    glisse = null;
    if (!debut || !e.changedTouches.length) return;
    const { clientX: x, clientY: y } = e.changedTouches[0];
    const dx = x - debut.x;
    const dy = Math.abs(y - debut.y);
    const t = Date.now();

    // Double tap pour aimer.
    if (Math.abs(dx) > 10 || dy > 10 || t - debut.t > 250) return;
    const double = t - dernierTap.t < 300 && Math.hypot(x - dernierTap.x, y - dernierTap.y) < 30;
    dernierTap = double ? { t: 0, x: 0, y: 0 } : { t, x, y };
    if (double && e.target instanceof Element &&
        ((e.target.closest('article') && !e.target.closest('a, button, [role="button"] svg')) || verrou)) {
      versAppli({ type: 'vibration', force: 'moyenne' });
    }
  }, { capture: true, passive: true });
  document.addEventListener('touchcancel', () => { doigtPose = false; glisse = null; }, { capture: true, passive: true });

  // ---- Liste des messages : tirer pour actualiser ----
  // La liste défile dans sa propre zone, que l'appli ne voit pas : on suit le doigt ici.
  // Pas dans une conversation, où l'on remonte souvent vers les anciens messages.
  function listeMessages() {
    return /^\/direct\/(?!t\/)/.test(location.pathname);
  }

  function toutEnHaut(cible) {
    if (scrollY > 0) return false;
    for (let p = cible; p && p !== document.body; p = p.parentElement) {
      if (p.scrollTop > 0) return false;
    }
    return true;
  }

  const DISTANCE = 150;
  let tirage = null; // { x, y, avance }
  document.addEventListener('touchstart', (e) => {
    tirage = null;
    if (e.touches.length !== 1 || !(e.target instanceof Element) || !listeMessages()) return;
    if (e.target.closest('[role="dialog"], input, textarea') || lecteurReels() || !toutEnHaut(e.target)) return;
    tirage = { x: e.touches[0].clientX, y: e.touches[0].clientY, avance: 0 };
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!tirage) return;
    const dx = Math.abs(e.touches[0].clientX - tirage.x);
    const dy = e.touches[0].clientY - tirage.y;
    if (e.touches.length !== 1 || (tirage.avance === 0 && (dy < -5 || (dx > 10 && dx > dy)))) {
      finirTirage(false);
      return;
    }
    const avance = Math.round(Math.min(Math.max((dy - 20) / (DISTANCE - 20), 0), 1) * 20) / 20;
    if (avance === tirage.avance) return;
    if (avance === 1) versAppli({ type: 'vibration', force: 'legere' });
    tirage.avance = avance;
    versAppli({ type: 'tirage', avance });
  }, { capture: true, passive: true });

  function finirTirage(lache) {
    if (!tirage) return;
    const { avance } = tirage;
    tirage = null;
    if (lache && avance === 1) versAppli({ type: 'actualiser' });
    else if (avance > 0) versAppli({ type: 'tirage', avance: 0 });
  }
  document.addEventListener('touchend', () => finirTirage(true), { capture: true, passive: true });
  document.addEventListener('touchcancel', () => finirTirage(false), { capture: true, passive: true });

  const ACTIONS = /^(j.aime|je n.aime plus|like|unlike|enregistrer|supprimer|save|remove|republier|repost)/i;
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    const bouton = e.target.closest('a, button, [role="button"]');
    if (!bouton) return;
    const icone = bouton.querySelector('svg[aria-label]');
    const onglet = bouton.matches('a[href="/"], a[href="/explore/"], a[href^="/direct/inbox"]');
    if (onglet || (icone && ACTIONS.test(icone.getAttribute('aria-label')))) {
      versAppli({ type: 'vibration', force: 'legere' });
    }
  }, true);

  // ---- Couleurs des bandes du haut et du bas, et fin de l'écran de démarrage ----
  function couleurEn(y) {
    for (let p = document.elementFromPoint(innerWidth / 2, y); p; p = p.parentElement) {
      const c = getComputedStyle(p).backgroundColor.match(/[\d.]+/g);
      if (c && (c.length < 4 || Number(c[3]) > 0.95)) return c.slice(0, 3).map(Number);
    }
    return null;
  }

  let dernieresCouleurs = '';
  let pret = false;
  function habillerAppli() {
    if (!document.body) return;
    if (!pret) {
      const attendu = typeDePage(location.pathname) === 'accueil' ? 'article, input' : 'main a, input';
      // Liste des messages : on attend les photos de profil, pas seulement la barre de recherche.
      const charge = listeMessages() ? document.images.length >= 4 : document.querySelector(attendu);
      if (!charge && !(tours > 12 && document.querySelector('main a, button, input'))) return;
      pret = true;
      versAppli({ type: 'pret' });
    }
    if (doigtPose || scrollY < 0) return; // page tirée : couleurs faussées
    const haut = couleurEn(1);
    const bas = couleurEn(innerHeight - 2);
    const cle = JSON.stringify([haut, bas]);
    if (!haut || !bas || cle === dernieresCouleurs) return;
    dernieresCouleurs = cle;
    if (typeDePage(location.pathname) === 'accueil' || listeMessages()) {
      document.documentElement.style.setProperty('--sr-fond', 'rgb(' + haut.join(',') + ')');
      document.documentElement.dataset.srFond = '';
    }
    versAppli({ type: 'couleurs', haut, bas });
  }

  // ---- Bandeaux « Ouvrir l'application » ----
  const TEXTE_APP = /^(ouvrir|utiliser|obtenir|télécharger|installer|open|use|get|download|install)\b.{0,20}\b(app|appli|application|instagram)$/i;
  const dejaVus = new WeakMap();

  function masquerBandeauxApp() {
    if (typeDePage(location.pathname) === 'messages') return;
    document.querySelectorAll('a, button, [role="button"]').forEach((el) => {
      const brut = el.textContent || '';
      if (dejaVus.get(el) === brut) return;
      dejaVus.set(el, brut);
      const texte = brut.trim().replace(/’/g, "'");
      const versApp = /^(instagram:|itms-apps:|https:\/\/(apps|itunes)\.apple\.com)/.test(el.getAttribute('href') || '');
      if (!versApp && (texte.length > 40 || !TEXTE_APP.test(texte))) return;
      // Masque le bandeau entier s'il est petit, fixe et sans navigation dedans.
      let cible = el;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const position = getComputedStyle(p).position;
        if ((position === 'fixed' || position === 'sticky') && p.offsetHeight < 200 &&
            !p.querySelector('a[href="/"], a[href^="/direct/"], input')) {
          cible = p;
          break;
        }
      }
      cible.style.setProperty('display', 'none', 'important');
    });
  }

  // ---- Pages ----
  let dernierChemin = null;
  function verifierPage() {
    const chemin = location.pathname;
    if (chemin !== dernierChemin) {
      venuDesMessages = dernierChemin !== null && typeDePage(dernierChemin) === 'messages';
      dernierChemin = chemin;
      versAppli({ type: 'page', page: typeDePage(chemin), onglet: ongletCourant() });
      trierFil();
    }
    const page = typeDePage(chemin);
    const racine = document.documentElement;
    if (racine && racine.dataset.srPage !== page) racine.dataset.srPage = page;

    // /reels/ = défilement infini. Un Reel précis (/reels/ID/) est ouvert seul.
    const reels = chemin.match(/^\/reels(?:\/([^/]+))?\/?$/);
    if (reels) {
      const id = reels[1];
      let dejaEssaye = true; // sans stockage : retour accueil, jamais de boucle
      try {
        dejaEssaye = sessionStorage.getItem('sans-reels-id') === id;
        if (id) sessionStorage.setItem('sans-reels-id', id);
      } catch (e) { /* stockage indisponible */ }
      location.replace(id && !dejaEssaye ? '/p/' + id + '/' : '/');
      return;
    }

    if (BLOQUER_EXPLORER && /^\/explore\/?$/.test(chemin)) location.replace('/');
  }

  // Réagit aux changements de la page avant leur affichage, pour éviter les sauts.
  new MutationObserver(surChangement).observe(document, { childList: true, subtree: true });

  let tours = 0;
  function tick() {
    injecterStyle();
    verifierPage();
    gererVerrou();
    if (pageModifiee && (tours < 20 || tours % 5 === 0)) {
      pageModifiee = false;
      masquerBandeauxApp();
      rangerBarre();
    }
    if (tours < 20 || tours % 2 === 0) habillerAppli();
    tours++;
  }

  tick();
  // Instagram change de page sans recharger : on surveille l'adresse.
  setInterval(tick, 300);

  try {
    const note = JSON.parse(sessionStorage.getItem('sr-trajet'));
    if (note && Date.now() - note.debut < 5000) {
      trajet = note;
      suivreTrajet();
    }
  } catch (e) { /* pas de trajet en cours */ }
})();

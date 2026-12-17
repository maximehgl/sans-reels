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

  function trierArticle(article) {
    const id = identifiant(article);
    let decision = id ? decisions.get(id) : undefined;
    if (!decision) {
      const reel = article.querySelector('a[href*="/reel/"]') ||
        (MASQUER_VIDEOS_DU_FIL && article.querySelector('video'));
      if (reel && !estCarrousel(article)) {
        // Pas encore à l'écran : on réduit. Déjà visible : on couvre sans changer la taille.
        decision = article.getBoundingClientRect().top >= innerHeight ? 'reduit' : 'couvert';
        if (id) decisions.set(id, decision);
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

  // Un Reel couvert garde sa hauteur tant qu'il est visible. Une fois sorti de l'écran et le
  // défilement arrêté, on le réduit en gardant les posts visibles exactement à leur place.
  let doigtPose = false;
  let repos = 0;
  function reduireHorsEcran() {
    if (doigtPose || typeDePage(location.pathname) !== 'accueil') return;
    const caches = [...document.querySelectorAll('article[data-sr="couvert"]')].filter((a) => {
      const r = a.getBoundingClientRect();
      return r.bottom <= 0 || r.top >= innerHeight;
    });
    if (!caches.length) return;
    const repere = [...document.querySelectorAll('article')].find((a) => {
      const r = a.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight;
    });
    if (!repere) return;
    const avant = repere.getBoundingClientRect().top;
    caches.forEach((a) => {
      const id = identifiant(a);
      if (id) decisions.set(id, 'reduit');
      a.dataset.sr = 'reduit';
    });
    const ecart = repere.getBoundingClientRect().top - avant;
    if (Math.abs(ecart) > 0.5) (zoneDefilante(repere) || document.scrollingElement).scrollTop += ecart;
  }
  function programmerReduction() {
    clearTimeout(repos);
    repos = setTimeout(reduireHorsEcran, 250);
  }
  document.addEventListener('scroll', programmerReduction, { capture: true, passive: true });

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

  // ---- Gestes et vibrations ----
  function zoneHorizontale(cible) {
    const article = cible.closest('article');
    if (article && estCarrousel(article)) return true;
    for (let p = cible; p && p !== document.body; p = p.parentElement) {
      if (p.scrollWidth > p.clientWidth + 5 && /auto|scroll/.test(getComputedStyle(p).overflowX)) return true;
    }
    return false;
  }

  let glisse = null;
  let dernierTap = { t: 0, x: 0, y: 0 };
  document.addEventListener('touchstart', (e) => {
    doigtPose = true;
    glisse = null;
    if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const bord = x < 24 || x > innerWidth - 24; // réservé aux gestes d'iOS
    const possible = !bord && typeDePage(location.pathname) === 'accueil' &&
      !e.target.closest('[role="dialog"], input, textarea') && !zoneHorizontale(e.target);
    glisse = { x, y, t: Date.now(), possible };
  }, { capture: true, passive: true });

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

    // Accueil : glisser vers la gauche ouvre les messages.
    if (debut.possible && dx < -80 && dy < 50 && t - debut.t < 600) {
      const lien = document.querySelector('a[href^="/direct/"]');
      versAppli({ type: 'vibration', force: 'legere' });
      if (lien) lien.click(); else location.assign('/direct/inbox/');
      return;
    }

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
      if (!document.querySelector('article, main a, main input, form input')) return;
      pret = true;
      versAppli({ type: 'pret' });
    }
    const haut = couleurEn(1);
    const bas = couleurEn(innerHeight - 2);
    const cle = JSON.stringify([haut, bas]);
    if (!haut || !bas || cle === dernieresCouleurs) return;
    dernieresCouleurs = cle;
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
    }
    if (tours < 20 || tours % 2 === 0) habillerAppli();
    tours++;
  }

  tick();
  // Instagram change de page sans recharger : on surveille l'adresse.
  setInterval(tick, 300);
})();

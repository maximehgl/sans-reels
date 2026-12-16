(function () {
  'use strict';

  // ---- Réglages : true = activé, false = désactivé ----
  const MASQUER_VIDEOS_DU_FIL = true; // masque tout post du fil contenant une vidéo
  const BLOQUER_EXPLORER = false;     // true = la page Explorer renvoie à l'accueil

  const css = `
    /* Onglet Reels du menu + onglet Reels des profils */
    a[href="/reels/"], a[href$="/reels/"] { display: none !important; }

    /* Reels dans le fil d'accueil */
    html[data-sr-page="accueil"] article:has(a[href*="/reel/"]) { display: none !important; }
    ${MASQUER_VIDEOS_DU_FIL
      ? 'html[data-sr-page="accueil"] article:has(video) { display: none !important; }'
      : ''}

    /* Vignettes de Reels (Explorer, profils), sans toucher aux messages privés */
    html:not([data-sr-page="messages"]) main a[href*="/reel/"] { visibility: hidden !important; pointer-events: none !important; }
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

  // Bandeaux « Ouvrir l'application »
  const TEXTE_APP = /^(ouvrir|utiliser|obtenir|télécharger|installer|open|use|get|download|install)\b.{0,20}\b(app|appli|application|instagram)$/i;

  function masquerBandeauxApp() {
    if (typeDePage(location.pathname) === 'messages') return;
    document.querySelectorAll('a, button, [role="button"]').forEach((el) => {
      const texte = (el.textContent || '').trim().replace(/’/g, "'");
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

  function typeDePage(chemin) {
    if (chemin === '/') return 'accueil';
    if (chemin.startsWith('/direct/')) return 'messages';
    return 'autre';
  }

  function verifierPage() {
    const chemin = location.pathname;
    if (document.documentElement) {
      document.documentElement.dataset.srPage = typeDePage(chemin);
    }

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

  function tick() {
    injecterStyle();
    verifierPage();
    masquerBandeauxApp();
  }

  tick();
  // Instagram change de page sans recharger : on surveille l'adresse.
  setInterval(tick, 300);
})();

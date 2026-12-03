/* Mode daltonien — se règle dans le menu « Accessibilité » (site/accessibilite.js),
 * en haut de chaque page du site.
 *
 * - Bascule la classe « daltonien » sur <html> : site/daltonien.css adapte l'interface.
 * - Ajoute (ou retire) site/daltonien-documents.css dans chaque document HTML affiché
 *   dans un cadre (cours, programmes, pages interactives, exercices). Les fichiers
 *   d'origine ne sont jamais modifiés : la feuille est ajoutée en mémoire, à l'affichage.
 * - Prévient chaque document par l'événement « mm-daltonien » (pour les dessins en
 *   JavaScript, comme les solides 3D, qui doivent se redessiner).
 * - Le choix est mémorisé dans le navigateur (clé « mondemental:daltonien »).
 * - window.MondeMentalDaltonien : actif(), definir(booléen), appliquerAuCadre(cadre, actif)
 *   (utilisé par l'impression pour appliquer un choix temporaire).
 * - Indépendant du mode « Lecture facilitée » (dyslexie.js) : les deux peuvent être actifs
 *   ensemble.
 *
 * Les PDF, images et vidéos sont affichés tels quels : leurs couleurs font partie du contenu.
 */
(function () {
  "use strict";
  const CLE = "mondemental:daltonien";
  const ID_FEUILLE = "mm-daltonien";
  const VERSION = window.MONDE_MENTAL_MODE === "publie" && window.MONDE_MENTAL_VERSION
    ? "?v=" + encodeURIComponent(window.MONDE_MENTAL_VERSION) : "";
  const URL_FEUILLE = new URL("site/daltonien-documents.css" + VERSION, location.href).href;

  let actif = false;
  try { actif = localStorage.getItem(CLE) === "on"; } catch { /* stockage indisponible */ }

  /* ---- Documents dans des cadres (même origine) ----
   * valeur : état à appliquer (par défaut, celui du site). Renvoie une promesse résolue
   * quand la feuille est chargée (impression). */
  function appliquerAuCadre(cadre, valeur = actif) {
    let doc;
    try { doc = cadre.contentDocument; } catch { return Promise.resolve(); }   // autre origine
    if (!doc || !doc.head) return Promise.resolve();
    const existant = doc.getElementById(ID_FEUILLE);
    let pret = Promise.resolve();
    if (valeur && !existant) {
      const lien = doc.createElement("link");
      lien.id = ID_FEUILLE;
      lien.rel = "stylesheet";
      lien.href = URL_FEUILLE;
      pret = new Promise(ok => {
        lien.addEventListener("load", () => { prevenir(cadre, valeur); ok(); });
        lien.addEventListener("error", ok);
      });
      doc.head.appendChild(lien);
    } else if (!valeur && existant) {
      existant.remove();
      prevenir(cadre, valeur);
    }
    doc.documentElement.classList.toggle("daltonien", valeur);
    // cadres imbriqués éventuels
    doc.querySelectorAll("iframe").forEach(suivreCadre);
    return pret;
  }

  function prevenir(cadre, valeur = actif) {
    try { cadre.contentWindow.dispatchEvent(new CustomEvent("mm-daltonien", { detail: { actif: valeur } })); } catch { /* ignoré */ }
  }

  const suivis = new WeakSet();
  function suivreCadre(cadre) {
    if (!suivis.has(cadre)) {
      suivis.add(cadre);
      cadre.addEventListener("load", () => appliquerAuCadre(cadre));
    }
    appliquerAuCadre(cadre);
  }

  function appliquerPartout() {
    document.documentElement.classList.toggle("daltonien", actif);
    document.querySelectorAll("iframe").forEach(suivreCadre);
    // pour le menu « Accessibilité » et les pages interactives en module JavaScript, affichées dans le site lui-même
    window.dispatchEvent(new CustomEvent("mm-daltonien", { detail: { actif } }));
  }

  // Nouveaux cadres créés en naviguant (chaque document affiché)
  new MutationObserver(mutations => {
    for (const m of mutations) {
      m.addedNodes.forEach(n => {
        if (n.nodeType !== 1) return;
        if (n.tagName === "IFRAME") suivreCadre(n);
        else n.querySelectorAll && n.querySelectorAll("iframe").forEach(suivreCadre);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });

  function definir(valeur) {
    valeur = !!valeur;
    if (valeur === actif) return;
    actif = valeur;
    try { localStorage.setItem(CLE, actif ? "on" : "off"); } catch { /* ignoré */ }
    appliquerPartout();
  }

  // Même réglage dans plusieurs onglets ouverts
  window.addEventListener("storage", e => {
    if (e.key === CLE) { actif = e.newValue === "on"; appliquerPartout(); }
  });

  window.MondeMentalDaltonien = { actif: () => actif, definir, appliquerAuCadre };
  appliquerPartout();
})();

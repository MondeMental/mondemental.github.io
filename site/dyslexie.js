/* Mode « Lecture facilitée » (dyslexie) — se règle dans le menu « Accessibilité ».
 *
 * Trois états, mémorisés dans le navigateur (clé « mondemental:dyslexie ») :
 *   off          rien ne change (rendu d'origine) ;
 *   police       police OpenDyslexic + espacements plus larges ;
 *   espacements  espacements seuls, police d'origine.
 *
 * - Classe « dyslexie » (police) ou « dyslexie-espacement » (espacements seuls) sur
 *   <html> du site : site/dyslexie.css adapte l'interface.
 * - Ajoute (ou retire) site/dyslexie-documents.css et la même classe dans chaque cadre de
 *   DOCUMENT (.cadre-doc) — jamais dans les pages interactives ni d'exercices
 *   (.cadre-interactif), qui gardent leur police. Les fichiers d'origine ne sont jamais
 *   modifiés : la feuille est ajoutée en mémoire, à l'affichage.
 * - Indépendant du mode daltonien : les deux peuvent être actifs ensemble (l'un ne
 *   touche qu'aux couleurs, l'autre qu'à la typographie).
 * - window.MondeMentalDyslexie : etat(), definir(etat), appliquerAuCadre(cadre, etat)
 *   (utilisé par l'impression pour appliquer un choix temporaire).
 * - Annonce chaque changement par l'événement « mm-dyslexie » { etat } sur window.
 */
(function () {
  "use strict";
  const CLE = "mondemental:dyslexie";
  const ETATS = ["off", "police", "espacements"];
  const ID_FEUILLE = "mm-dyslexie";
  const VERSION = window.MONDE_MENTAL_MODE === "publie" && window.MONDE_MENTAL_VERSION
    ? "?v=" + encodeURIComponent(window.MONDE_MENTAL_VERSION) : "";
  const URL_FEUILLE = new URL("site/dyslexie-documents.css" + VERSION, location.href).href;
  const CADRES = "iframe.cadre-doc";

  let etat = "off";
  try { const v = localStorage.getItem(CLE); if (ETATS.includes(v)) etat = v; } catch { /* stockage indisponible */ }

  function classes(racine, valeur) {
    racine.classList.toggle("dyslexie", valeur === "police");
    racine.classList.toggle("dyslexie-espacement", valeur === "espacements");
  }

  // Police d'origine du document, relevée SANS le mode (classes retirées le temps de la
  // lecture, sans affichage entre-temps) : dyslexie-documents.css la redonne aux figures
  // SVG et au bouton « À valider » du cours (--mm-police-origine).
  function releverPoliceOrigine(doc) {
    const h = doc.documentElement;
    if (!doc.body || h.style.getPropertyValue("--mm-police-origine")) return;
    const avant = h.className;
    h.classList.remove("dyslexie", "dyslexie-espacement");
    h.style.setProperty("--mm-police-origine", doc.defaultView.getComputedStyle(doc.body).fontFamily);
    h.className = avant;
  }

  /* ---- Documents dans des cadres (même origine) ----
   * Renvoie une promesse résolue quand la feuille est chargée (impression). */
  function appliquerAuCadre(cadre, valeur = etat) {
    let doc;
    try { doc = cadre.contentDocument; } catch { return Promise.resolve(); }   // autre origine
    if (!doc || !doc.head || doc.URL === "about:blank") return Promise.resolve();
    let lien = doc.getElementById(ID_FEUILLE);
    let pret = Promise.resolve();
    if (valeur !== "off" && !lien) {
      lien = doc.createElement("link");
      lien.id = ID_FEUILLE;
      lien.rel = "stylesheet";
      lien.href = URL_FEUILLE;
      pret = new Promise(ok => { lien.addEventListener("load", ok); lien.addEventListener("error", ok); });
      doc.head.appendChild(lien);
    } else if (valeur === "off" && lien) {
      lien.remove();
    }
    if (doc.body) releverPoliceOrigine(doc);
    else doc.addEventListener("DOMContentLoaded", () => releverPoliceOrigine(doc), { once: true });
    classes(doc.documentElement, valeur);
    return pret;
  }

  const suivis = new WeakSet();
  function suivreCadre(cadre) {
    if (!cadre.matches(CADRES)) return;
    if (!suivis.has(cadre)) {
      suivis.add(cadre);
      cadre.addEventListener("load", () => appliquerAuCadre(cadre));
      // dès que le document commence à se lire (évite de voir la police changer)
      const debut = Date.now();
      (function attendre() {
        let d = null;
        try { d = cadre.contentDocument; } catch { return; }
        if (d && d.head && d.URL !== "about:blank") { appliquerAuCadre(cadre); return; }
        if (cadre.isConnected && Date.now() - debut < 8000) requestAnimationFrame(attendre);
      })();
    }
    appliquerAuCadre(cadre);
  }

  function appliquerPartout() {
    classes(document.documentElement, etat);
    document.querySelectorAll(CADRES).forEach(suivreCadre);
    window.dispatchEvent(new CustomEvent("mm-dyslexie", { detail: { etat } }));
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
    if (!ETATS.includes(valeur) || valeur === etat) return;
    etat = valeur;
    try { localStorage.setItem(CLE, etat); } catch { /* ignoré */ }
    appliquerPartout();
  }

  // Même réglage dans plusieurs onglets ouverts
  window.addEventListener("storage", e => {
    if (e.key === CLE) { etat = ETATS.includes(e.newValue) ? e.newValue : "off"; appliquerPartout(); }
  });

  window.MondeMentalDyslexie = { etat: () => etat, definir, appliquerAuCadre };
  appliquerPartout();
})();

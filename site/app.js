/* Monde Mental — navigation dans le dossier Connaissances.
 *
 * Données   : site/arborescence.js (window.ARBORESCENCE), servi par outils/serveur.py
 * Registre  : site/pages-interactives/registre.js (window.PAGES_INTERACTIVES)
 * Adresses  : #/Mathématiques/Les suites.pdf                    → le document
 *             #/Mathématiques/Les suites.pdf?vue=interactive    → sa page interactive
 *             #publier                                          → onglet « Publier en ligne » (local)
 *
 * Deux modes :
 *   local  (par défaut) — servi par outils/serveur.py sur cet ordinateur ;
 *   publié (window.MONDE_MENTAL_MODE === "publie") — copie statique sur GitHub Pages,
 *          produite par outils/exporter.py : pas de serveur, pas d'étoile « à valider »,
 *          pas d'onglet « Publier en ligne », PDF téléchargé directement ou imprimé.
 */
(function () {
  "use strict";

  const PUBLIE = window.MONDE_MENTAL_MODE === "publie";
  // Site publié : numéro de l'export, ajouté aux adresses (?v=…) pour qu'un navigateur ne
  // réutilise jamais une ancienne copie en cache après une mise à jour du site.
  const VERSION = PUBLIE && window.MONDE_MENTAL_VERSION ? "v=" + encodeURIComponent(window.MONDE_MENTAL_VERSION) : "";
  const avecVersion = url => VERSION ? url + (url.includes("?") ? "&" : "?") + VERSION : url;
  const DONNEES = window.ARBORESCENCE || { racine: "connaissances/", arbre: { nom: "Connaissances", type: "dossier", enfants: [] } };
  const REGISTRE = window.PAGES_INTERACTIVES || {};
  const DOSSIER_PAGES_INTERACTIVES = "site/pages-interactives/";
  // Pages d'exercices des cours du programme (même principe que les pages interactives)
  const REGISTRE_EX = window.PAGES_EXERCICES || {};
  const DOSSIER_EX = "site/exercices/";
  const $arbre = document.getElementById("arbre");
  const $fil = document.getElementById("fil");
  const $contenu = document.getElementById("contenu");
  const $recherche = document.getElementById("recherche");
  const $pied = document.getElementById("pied");

  /* ---------- Tri ---------- */
  // Dossiers d'abord ; noms prioritaires (Géométrie, Algèbre…) en tête dans l'ordre choisi ;
  // puis ordre « naturel » : 3.9 avant 3.10, majuscules et accents indifférents.
  const comparateur = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  const simplifier = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const PRIORITAIRES = (DONNEES.ordre_prioritaire || []).map(simplifier);
  const rang = n => { const i = PRIORITAIRES.indexOf(simplifier(n.nom)); return i < 0 ? PRIORITAIRES.length : i; };
  (function trier(noeud) {
    if (noeud.type !== "dossier") return;
    noeud.enfants.sort((a, b) =>
      (a.type === "dossier" ? 0 : 1) - (b.type === "dossier" ? 0 : 1) ||
      (a.type === "dossier" ? rang(a) - rang(b) : 0) ||
      comparateur.compare(a.nom, b.nom));
    noeud.enfants.forEach(trier);
  })(DONNEES.arbre);

  /* ---------- Indexation ---------- */
  const parChemin = new Map();   // chemin -> noeud
  const tousLesFichiers = [];
  (function indexer(noeud, chemin) {
    noeud.chemin = chemin;
    parChemin.set(chemin, noeud);
    if (noeud.type === "dossier") {
      noeud.enfants.forEach(e => indexer(e, chemin ? chemin + "/" + e.nom : e.nom));
    } else {
      tousLesFichiers.push(noeud);
    }
  })(DONNEES.arbre, "");

  /* ---------- Outils ---------- */
  const ext = nom => (nom.match(/\.([^.]+)$/) || [, ""])[1].toLowerCase();
  const sansExt = nom => nom.replace(/\.[^.]+$/, "");
  const encoder = chemin => chemin.split("/").map(encodeURIComponent).join("/");
  const urlFichier = chemin => avecVersion(DONNEES.racine + encoder(chemin));
  const lien = (chemin, vue) => "#/" + encoder(chemin) + (vue === "interactive" || vue === "exercices" ? "?vue=" + vue : "");
  const echapper = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const taille = o => o == null ? "" : o < 1024 ? o + " o" : o < 1048576 ? Math.round(o / 1024) + " Ko" : (o / 1048576).toFixed(1) + " Mo";
  const aUnePage = chemin => Object.prototype.hasOwnProperty.call(REGISTRE, chemin);
  const aDesExercices = chemin => Object.prototype.hasOwnProperty.call(REGISTRE_EX, chemin);

  const ICONES = { pdf: "📕", docx: "📘", doc: "📘", odt: "📘", jpg: "🖼️", jpeg: "🖼️", png: "🖼️", gif: "🖼️", webp: "🖼️", svg: "🖼️",
                   md: "📝", txt: "📝", html: "🌐", mp4: "🎬", webm: "🎬", mp3: "🎵", ogg: "🎵", xlsx: "📊", pptx: "📽️" };
  const icone = n => n.type === "dossier" ? "📁" : (ICONES[ext(n.nom)] || "📄");
  const compter = n => n.type === "dossier" ? n.enfants.reduce((s, e) => s + compter(e), 0) : 1;
  const PASTILLE = `<span class="pastille" title="Page interactive disponible">✦</span>`;

  /* ---------- Validation : étoile « à valider » ----------
   * Tout document HTML a un état « à valider / validé », gardé par le serveur dans
   * donnees/validation.json et repéré par le chemin du document (site/validation.js,
   * outils/validation.py). Allumé (« à valider ») par défaut. Tant qu'il est allumé, une
   * petite étoile jaune accompagne le document dans l'arbre, la recherche, les cartes et
   * son titre. Seuls les cours validés peuvent être publiés en ligne.
   * En mode publié : ni étoile, ni bouton, ni état (site/validation.js n'est pas publié). */
  const RE_PROGRAMME = /^Mathématiques\/Bases\/(?:.*\/)?(\d+\.\d+) - [^/]*\.html?$/i;
  const estProgramme = chemin => RE_PROGRAMME.test(chemin);   // cours du programme (onglet Exercices)
  const VALIDATION = PUBLIE ? null : window.MondeMentalValidation || null;
  const validable = chemin => !PUBLIE && /\.html?$/i.test(chemin);
  const aValider = chemin => validable(chemin) && (!VALIDATION || VALIDATION.etat(chemin) !== "off");
  const etoile = chemin => validable(chemin)
    ? `<span class="a-valider" data-chemin-valider="${echapper(chemin)}" title="Page encore à valider"${aValider(chemin) ? "" : " hidden"}>★</span>`
    : "";
  function majEtoiles() {
    document.querySelectorAll("[data-chemin-valider]").forEach(e => { e.hidden = !aValider(e.dataset.cheminValider); });
    majBoutonValider();
  }
  // Annoncé par site/validation.js à chaque changement (bouton d'un cours, bouton du site…)
  window.addEventListener("mm-validation", majEtoiles);

  // Bouton « À valider / Validé » du site, au-dessus de tout document HTML (site local).
  // Si la page a aussi son propre bouton, les deux restent synchronisés (mm-validation).
  function majBoutonValider() {
    const b = document.getElementById("valider-site");
    if (!b || !courant) return;
    const allume = aValider(courant.chemin);
    b.classList.toggle("on", allume);
    b.setAttribute("aria-pressed", allume ? "true" : "false");
    b.innerHTML = `<span class="voyant"></span>${allume ? "À valider" : "Validé"}`;
    b.title = allume ? "Document à valider (cliquer quand il est validé : il pourra alors être publié en ligne)"
                     : "Document validé (cliquer pour le remettre « à valider »)";
  }
  function preparerBoutonValider(noeud) {
    const b = document.getElementById("valider-site");
    if (!b || !VALIDATION) return;
    b.addEventListener("click", () => VALIDATION.changer(noeud.chemin, aValider(noeud.chemin) ? "off" : "on"));
  }


  /* ---------- Barre latérale : arbre ---------- */
  function construireArbre(noeud) {
    const ul = document.createElement("ul");
    noeud.enfants.forEach(enfant => {
      const li = document.createElement("li");
      li.dataset.chemin = enfant.chemin;
      const a = document.createElement("a");
      a.className = "ligne";
      a.href = lien(enfant.chemin);
      a.title = enfant.nom;
      const estDossier = enfant.type === "dossier";
      a.innerHTML =
        `<span class="chevron">${estDossier ? "▶" : ""}</span>` +
        `<span class="icone">${icone(enfant)}</span>` +
        `<span class="nom">${echapper(estDossier ? enfant.nom : sansExt(enfant.nom))}</span>` +
        (estDossier ? "" : etoile(enfant.chemin)) +
        (aUnePage(enfant.chemin) ? PASTILLE : "");
      if (estDossier) {
        a.querySelector(".chevron").addEventListener("click", ev => {
          ev.preventDefault(); ev.stopPropagation();
          li.classList.toggle("ouvert");
        });
      }
      li.appendChild(a);
      if (estDossier) li.appendChild(construireArbre(enfant));
      ul.appendChild(li);
    });
    return ul;
  }

  function afficherArbre() {
    $arbre.innerHTML = "";
    $arbre.appendChild(construireArbre(DONNEES.arbre));
  }

  function marquerActif(chemin) {
    $arbre.querySelectorAll(".ligne.actif").forEach(e => e.classList.remove("actif"));
    if (!chemin) return;
    const parties = chemin.split("/");
    for (let i = 1; i <= parties.length; i++) {
      const c = parties.slice(0, i).join("/");
      const li = $arbre.querySelector(`li[data-chemin="${CSS.escape(c)}"]`);
      if (!li) continue;
      if (i < parties.length || parChemin.get(c).type === "dossier") li.classList.add("ouvert");
      if (i === parties.length) {
        const ligne = li.querySelector(":scope > .ligne");
        ligne.classList.add("actif");
        ligne.scrollIntoView({ block: "nearest" });
      }
    }
  }

  /* ---------- Recherche ---------- */
  const normaliser = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  $recherche.addEventListener("input", () => {
    const q = normaliser($recherche.value.trim());
    if (!q) { afficherArbre(); marquerActif(adresse().chemin); return; }
    const mots = q.split(/\s+/);
    const resultats = [...parChemin.values()].filter(n => n.chemin && mots.every(m => normaliser(n.chemin).includes(m)));
    $arbre.innerHTML = resultats.length
      ? "<ul>" + resultats.map(n => `<li><a class="ligne" href="${lien(n.chemin)}" title="${echapper(n.chemin)}">
          <span class="icone">${icone(n)}</span><span class="nom">${echapper(n.nom)}</span>${n.type === "dossier" ? "" : etoile(n.chemin)}${aUnePage(n.chemin) ? PASTILLE : ""}</a></li>`).join("") + "</ul>"
      : `<p style="padding:8px;color:var(--doux)">Aucun résultat.</p>`;
  });

  /* ---------- Fil d'Ariane et dossiers ---------- */
  function afficherFil(chemin) {
    const morceaux = [`<a href="#/">Connaissances</a>`];
    if (chemin) {
      const parties = chemin.split("/");
      parties.forEach((p, i) => {
        const c = parties.slice(0, i + 1).join("/");
        // un dossier absent du site (cours en cours de fabrication) : nom sans lien
        morceaux.push(i === parties.length - 1 || !parChemin.has(c) ? `<span>${echapper(p)}</span>` : `<a href="${lien(c)}">${echapper(p)}</a>`);
      });
    }
    $fil.innerHTML = morceaux.join(`<span class="sep">›</span>`);
    $fil.scrollLeft = $fil.scrollWidth;   // téléphone : fil sur une ligne, on montre la fin
  }

  function afficherDossier(noeud) {
    const nb = compter(noeud);
    $contenu.innerHTML =
      `<h1>${echapper(noeud.chemin ? noeud.nom : "Connaissances")}</h1>
       <p style="margin:0;color:var(--doux)">${nb} document${nb > 1 ? "s" : ""}</p>` +
      (noeud.enfants.length
        ? `<div class="grille">` + noeud.enfants.map(e => `
            <a class="carte" href="${lien(e.chemin)}">
              <span class="icone">${icone(e)}</span>
              <span class="nom">${echapper(e.type === "dossier" ? e.nom : sansExt(e.nom))}${e.type === "dossier" ? "" : etoile(e.chemin)}${aUnePage(e.chemin) ? " ✦" : ""}</span>
              <span class="meta">${e.type === "dossier" ? compter(e) + " document(s)" : ext(e.nom).toUpperCase() + " · " + taille(e.taille)}</span>
            </a>`).join("") + `</div>`
        : `<div class="vide">Ce dossier est vide.</div>`);
  }

  /* ---------- Document : deux vues (document / page interactive) ---------- */
  // Module des visionneuses (pdf.js, lecteur docx…), chargé une seule fois
  const visionneuses = import(new URL(avecVersion("site/visionneuses.js"), location.href).href);
  let navigation = 0;          // jeton : ignore les chargements d'une page déjà quittée
  const nettoyages = [];       // fonctions appelées quand on quitte le document
  let courant = null;          // { chemin, infos, pageChargee }

  function afficherDocument(noeud, vue) {
    const url = urlFichier(noeud.chemin);
    const jeton = navigation;
    const existe = aUnePage(noeud.chemin);
    const programme = estProgramme(noeud.chemin);   // cours du programme (Mathématiques/Bases)
    const existeEx = aDesExercices(noeud.chemin);

    $contenu.innerHTML = `
      <div class="entete-doc">
        <h1>${echapper(sansExt(noeud.nom))}${etoile(noeud.chemin)}</h1>
        <div class="onglets" role="tablist">
          <a class="onglet" role="tab" data-vue="document" href="${lien(noeud.chemin)}">📄 Document</a>
          <a class="onglet${existe ? "" : " sans-page"}" role="tab" data-vue="interactive" href="${lien(noeud.chemin, "interactive")}"
             title="${existe ? "Ouvrir la page interactive" : "Aucune page interactive pour l'instant"}">✦ Page interactive</a>${programme ? `
          <a class="onglet${existeEx ? "" : " sans-page"}" role="tab" data-vue="exercices" href="${lien(noeud.chemin, "exercices")}"
             title="${existeEx ? "Ouvrir les exercices" : "Aucune page d'exercices pour l'instant"}">✎ Exercices</a>` : ""}
        </div>
        <button class="bouton principal" id="telecharger" type="button">⬇ Télécharger le PDF</button>${validable(noeud.chemin) && VALIDATION ? `
        <button class="bouton-valider on" id="valider-site" type="button" aria-pressed="true"></button>` : ""}
        <a class="bouton" href="${url}" target="_blank">Fichier d'origine</a>
      </div>
      <section id="document" class="vue"><p class="chargement">Chargement du document…</p></section>
      <section id="page-interactive" class="vue" hidden></section>
      <section id="page-exercices" class="vue" hidden></section>`;

    const $doc = document.getElementById("document");
    const infos = {
      chemin: noeud.chemin,
      nom: noeud.nom,
      url,
      // Dessine (une autre copie de) ce document dans un élément quelconque
      afficherDocument: cible => visionneuses.then(m => m.afficher(cible, infos)),
    };

    // Rendu du document lui-même
    infos.rendu = visionneuses
      .then(m => { $doc.innerHTML = ""; return m.afficher($doc, infos); })
      .then(rendu => {
        if (jeton !== navigation) { rendu.nettoyer(); return rendu; }
        nettoyages.push(() => rendu.nettoyer());
        return rendu;
      })
      .catch(err => {
        console.error(err);
        if (jeton === navigation) $doc.innerHTML = `<div class="vide">Impossible d'afficher ce document : ${echapper(err.message || String(err))}<br><br>
          <a class="bouton" href="${url}" target="_blank">Ouvrir le fichier d'origine</a></div>`;
        throw err;
      });
    infos.rendu.catch(() => {});

    document.getElementById("telecharger").addEventListener("click", ev => telechargerPdf(ev.currentTarget, noeud));

    courant = { chemin: noeud.chemin, infos, pageChargee: false, exercicesCharges: false };
    preparerBoutonValider(noeud);
    majBoutonValider();
    choisirVue(vue);
  }

  /* ---------- Télécharger le PDF ---------- */
  // Le serveur renvoie le PDF (tel quel, ou fabriqué à partir d'une page HTML / d'un Word).
  // S'il n'y parvient pas, on ouvre la boîte d'impression du navigateur
  // (choisir « Enregistrer au format PDF »).
  /* ---------- Impression : choix des modes d'accessibilité ----------
   * Pour un document HTML, « Télécharger le PDF » demande d'abord quels modes appliquer
   * (daltonien, lecture facilitée), cases pré-cochées selon l'affichage actuel.
   * modes = { daltonien: booléen, dyslexie: "off" | "police" | "espacements" } */
  const estHtml = nom => /\.html?$/i.test(nom);
  function choisirModesImpression() {
    const D = window.MondeMentalDaltonien, L = window.MondeMentalDyslexie;
    const dyslexieActuelle = L ? L.etat() : "off";
    const variante = dyslexieActuelle === "off" ? "police" : dyslexieActuelle;
    return new Promise(resoudre => {
      const dialogue = document.createElement("dialog");
      dialogue.id = "dialogue-impression";
      dialogue.setAttribute("aria-labelledby", "dialogue-impression-titre");
      dialogue.innerHTML = `
        <form method="dialog">
          <h2 id="dialogue-impression-titre">Imprimer le document</h2>
          <p>Modes d'accessibilité à appliquer au PDF :</p>
          <label><input type="checkbox" name="daltonien" ${D && D.actif() ? "checked" : ""}> Mode daltonien</label>
          <label><input type="checkbox" name="dyslexie" ${dyslexieActuelle !== "off" ? "checked" : ""}>
            Lecture facilitée (dyslexie)${variante === "espacements" ? " — espacements seuls" : ""}</label>
          <div class="actions">
            <button class="bouton" value="annuler" type="submit">Annuler</button>
            <button class="bouton principal" value="imprimer" type="submit">Imprimer</button>
          </div>
        </form>`;
      document.body.appendChild(dialogue);
      dialogue.addEventListener("close", () => {
        const f = dialogue.querySelector("form");
        const modes = dialogue.returnValue === "imprimer"
          ? { daltonien: f.daltonien.checked, dyslexie: f.dyslexie.checked ? variante : "off" } : null;
        dialogue.remove();
        resoudre(modes);
      });
      dialogue.showModal();
      dialogue.querySelector('button[value="imprimer"]').focus();
    });
  }
  const listeModes = modes => [modes.daltonien && "daltonien",
    modes.dyslexie === "police" && "dyslexie", modes.dyslexie === "espacements" && "espacements"].filter(Boolean);

  async function telechargerPdf(bouton, noeud) {
    if (bouton.disabled) return;
    let modes = null;
    if (estHtml(noeud.nom)) {
      modes = await choisirModesImpression();
      if (!modes) return;                                   // annulé
    }
    // Site publié : pas de serveur pour fabriquer le PDF, et seuls des cours HTML y sont :
    // boîte d'impression du navigateur (« Enregistrer au format PDF »), sans le bouton
    // « À valider » (masqué par protegerCadre, y compris à l'impression).
    if (PUBLIE) { imprimer(modes); return; }
    const texte = bouton.textContent;
    bouton.disabled = true;
    bouton.textContent = ext(noeud.nom) === "pdf" ? "Téléchargement…" : "Préparation du PDF…";
    try {
      // un PDF d'origine est téléchargé tel quel ; une page HTML avec les modes choisis
      const requete = "pdf/" + encoder(noeud.chemin) + (modes ? "?modes=" + listeModes(modes).join(",") : "");
      const reponse = await fetch(requete);
      if (!reponse.ok) throw new Error(await reponse.text());
      const lienTemp = document.createElement("a");
      lienTemp.href = URL.createObjectURL(await reponse.blob());
      lienTemp.download = sansExt(noeud.nom) + ".pdf";
      document.body.appendChild(lienTemp);
      lienTemp.click();
      lienTemp.remove();
      setTimeout(() => URL.revokeObjectURL(lienTemp.href), 60000);
    } catch (err) {
      console.warn("PDF non fabriqué par le serveur, impression à la place :", err);
      imprimer(modes);
    } finally {
      bouton.disabled = false;
      bouton.textContent = texte;
    }
  }

  /* Impression par le navigateur. Page HTML : sa propre mise en page, avec les modes
   * choisis appliqués TEMPORAIREMENT au cadre (feuilles + classes, police chargée), puis
   * l'affichage d'avant est rétabli après l'impression (afterprint, délai de secours). */
  async function imprimer(modes = null) {
    const cadre = document.querySelector("#document .cadre-doc");
    if (!cadre || !cadre.contentWindow) { window.print(); return; }   // autres : vue « impression »
    const D = window.MondeMentalDaltonien, L = window.MondeMentalDyslexie;
    if (!modes || (!D && !L)) { cadre.contentWindow.print(); return; }
    let retabli = false;
    const retablir = () => {
      if (retabli) return;
      retabli = true;
      if (D) D.appliquerAuCadre(cadre);          // état actuel de l'affichage
      if (L) L.appliquerAuCadre(cadre);
    };
    try {
      await Promise.all([D && D.appliquerAuCadre(cadre, modes.daltonien), L && L.appliquerAuCadre(cadre, modes.dyslexie)]);
      if (modes.dyslexie === "police") {         // police prête avant d'imprimer
        const polices = cadre.contentDocument.fonts;
        await Promise.all(["400", "700", "italic 400", "italic 700"].map(g => polices.load(`${g} 1em "OpenDyslexic MM"`).catch(() => null)));
        await polices.ready;
      }
    } catch (err) { console.warn("Modes d'impression :", err); }
    cadre.contentWindow.addEventListener("afterprint", retablir, { once: true });
    cadre.contentWindow.print();
    setTimeout(retablir, 60000);                 // secours si « afterprint » n'arrive jamais
  }

  function choisirVue(vue) {
    if (vue === "exercices" && !$contenu.querySelector('.onglet[data-vue="exercices"]')) vue = "document";
    const interactive = vue === "interactive", exercices = vue === "exercices";
    document.getElementById("document").hidden = interactive || exercices;
    const $page = document.getElementById("page-interactive");
    const $ex = document.getElementById("page-exercices");
    $page.hidden = !interactive;
    $ex.hidden = !exercices;
    $contenu.querySelectorAll(".onglet").forEach(o => o.classList.toggle("actif", o.dataset.vue === vue));
    if (interactive && !courant.pageChargee) {
      courant.pageChargee = true;
      chargerPageInteractive($page, courant.infos);
    }
    if (exercices && !courant.exercicesCharges) {
      courant.exercicesCharges = true;
      chargerPageInteractive($ex, courant.infos, "exercices");
    }
  }

  /* ---------- Pages interactives ---------- */
  const modulesCharges = new Map(); // script -> fonction
  let enregistrement = null;

  window.MondeMental = {
    /** Appelé par chaque fichier site/pages-interactives/<nom>/page.js */
    enregistrerPageInteractive(fonction) { enregistrement = fonction; },
    urlFichier,
    donnees: DONNEES,
  };

  function lancer(fonction, zone, doc) {
    try {
      const r = fonction(zone, doc);
      Promise.resolve(r).then(n => { if (typeof n === "function") nettoyages.push(n); })
        .catch(err => erreurPage(zone, err));
    } catch (err) {
      erreurPage(zone, err);
    }
  }

  function erreurPage(zone, err) {
    console.error(err);
    zone.innerHTML = `<div class="vide" style="color:#c92a2a">Erreur dans la page interactive : ${echapper(err.message || String(err))}</div>`;
  }

  // sorte : "interactive" (site/pages-interactives/) ou "exercices" (site/exercices/)
  function chargerPageInteractive(zone, doc, sorte = "interactive") {
    const ex = sorte === "exercices";
    const DOSSIER_PAGES = ex ? DOSSIER_EX : DOSSIER_PAGES_INTERACTIVES;
    const fichier = (ex ? REGISTRE_EX : REGISTRE)[doc.chemin];
    if (!fichier && PUBLIE) {
      zone.innerHTML = `<div class="vide"><p style="font-size:1.1rem;margin:0">${ex
        ? "✎ Pas encore d'exercices pour ce cours."
        : "✦ Pas encore de page interactive pour ce document."}</p></div>`;
      return;
    }
    if (!fichier) {
      zone.innerHTML = ex
        ? `<div class="vide">
        <p style="font-size:1.1rem;margin-top:0">✎ Aucune page d'exercices n'est encore associée à ce cours.</p>
        <p style="margin-bottom:0">Pour en créer une : voir <code>documentation technique/exercices.md</code>.<br>
        Chemin à déclarer dans <code>site/exercices/registre.js</code> : <code>${echapper(doc.chemin)}</code></p></div>`
        : `<div class="vide">
        <p style="font-size:1.1rem;margin-top:0">✦ Aucune page interactive n'est encore associée à ce document.</p>
        <p style="margin-bottom:0">Pour en créer une : voir <code>documentation technique/pages-interactives.md</code>.<br>
        Chemin à déclarer dans le registre : <code>${echapper(doc.chemin)}</code></p></div>`;
      return;
    }
    doc = Object.assign({}, doc);
    doc.dossierPage = DOSSIER_PAGES + fichier.replace(/[^/]*$/, "");

    // Variante 1 : page HTML autonome, affichée dans un cadre
    if (/\.html?$/i.test(fichier)) {
      const params = new URLSearchParams({ doc: new URL(doc.url, location.href).href, chemin: doc.chemin });
      if (VERSION) params.set("v", window.MONDE_MENTAL_VERSION);
      zone.innerHTML = `<iframe class="cadre-interactif" src="${DOSSIER_PAGES + encoder(fichier)}?${params}"></iframe>`;
      return;
    }

    // Variante 2 : module JavaScript qui dessine dans la zone
    const cle = DOSSIER_PAGES + fichier;
    if (modulesCharges.has(cle)) return lancer(modulesCharges.get(cle), zone, doc);
    zone.innerHTML = `<p class="chargement">Chargement de la page…</p>`;
    const jeton = navigation;
    const balise = document.createElement("script");
    balise.src = avecVersion(DOSSIER_PAGES + encoder(fichier));
    balise.onload = () => {
      if (!enregistrement) { erreurPage(zone, new Error(`${fichier} n'a pas appelé MondeMental.enregistrerPageInteractive()`)); return; }
      modulesCharges.set(cle, enregistrement);
      enregistrement = null;
      if (jeton === navigation) { zone.innerHTML = ""; lancer(modulesCharges.get(cle), zone, doc); }
    };
    balise.onerror = () => erreurPage(zone, new Error(`Fichier introuvable : ${DOSSIER_PAGES}${fichier}`));
    document.head.appendChild(balise);
  }

  /* ---------- Routage ---------- */
  function adresse() {
    const brut = location.hash.replace(/^#\/?/, "");
    const [partieChemin, requete = ""] = brut.split("?");
    let chemin = "";
    try { chemin = partieChemin.split("/").map(decodeURIComponent).join("/").replace(/\/$/, ""); } catch { /* adresse invalide */ }
    const v = new URLSearchParams(requete).get("vue");
    return { chemin, vue: v === "interactive" || v === "exercices" ? v : "document" };
  }

  /* ---------- Onglet « Publier en ligne » (mode local seulement) ---------- */
  // Le code est dans site/publication.js, chargé à la première ouverture ;
  // il n'est jamais copié dans le site publié.
  let modulePublication = null;
  function afficherPublication() {
    $fil.innerHTML = `<a href="#/">Connaissances</a><span class="sep">›</span><span>Publier en ligne</span>`;
    document.title = "Publier en ligne — Monde Mental";
    marquerActif("");
    $contenu.innerHTML = `<p class="chargement">Chargement…</p>`;
    const jeton = navigation;
    modulePublication = modulePublication || new Promise((ok, echec) => {
      const balise = document.createElement("script");
      balise.src = "site/publication.js";
      balise.onload = () => window.MondeMentalPublication ? ok(window.MondeMentalPublication) : echec(new Error("publication.js invalide"));
      balise.onerror = () => echec(new Error("site/publication.js introuvable"));
      document.head.appendChild(balise);
    });
    modulePublication
      .then(m => { if (jeton === navigation) { const n = m.afficher($contenu); if (typeof n === "function") nettoyages.push(n); } })
      .catch(err => { modulePublication = null; $contenu.innerHTML = `<div class="vide">${echapper(err.message)}</div>`; });
  }

  /* ---------- Site publié : cadres des cours ----------
   * Les cours et les pages interactives s'affichent dans des cadres (même origine).
   * Sans modifier leurs fichiers, on y ajoute :
   *  - une feuille de style qui cache le bouton « À valider » (#valider), à l'écran ET à
   *    l'impression (« Télécharger le PDF » imprime le cadre). Le cadre reste invisible
   *    tant qu'elle n'est pas posée : le bouton n'apparaît jamais, même un instant ;
   *  - l'interception des clics sur les liens vers un autre cours : cours publié → ouvert
   *    dans le site ; cours non publié (à valider) → ouvert lui aussi à son adresse, où le
   *    site affiche « Ce cours est en cours de fabrication » (afficherFabrication) ;
   *    autre document (PDF, Word…) → bref message « pas disponible en ligne ». */
  const STYLE_CADRE_PUBLIE = "#valider{display:none!important}@media print{#valider{display:none!important}}";
  const EXT_DOCUMENTS = /\.(html?|pdf|docx?|odt|md|markdown|txt|rtf|xlsx?|ods|pptx?|odp|epub)$/i;
  let minuterieMessage = null;
  function message(texte) {
    let $m = document.getElementById("message-site");
    if (!$m) {
      $m = document.createElement("div");
      $m.id = "message-site";
      $m.setAttribute("role", "status");
      $m.setAttribute("aria-live", "polite");
      document.body.appendChild($m);
    }
    $m.textContent = texte;
    $m.classList.add("visible");
    clearTimeout(minuterieMessage);
    minuterieMessage = setTimeout(() => $m.classList.remove("visible"), 4000);
  }
  function lienDansCadre(ev, cadre) {
    const a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!a || ev.defaultPrevented) return;
    let url;
    try { url = new URL(a.getAttribute("href"), cadre.contentDocument.baseURI); } catch { return; }
    if (url.origin !== location.origin) return;                         // lien externe
    const racine = new URL(DONNEES.racine, location.href).pathname;      // « /connaissances/ »
    if (!url.pathname.startsWith(racine) || !EXT_DOCUMENTS.test(url.pathname)) return;   // ressource
    let ici = "";
    try { ici = cadre.contentWindow.location.pathname; } catch { /* ignoré */ }
    if (url.pathname === ici) return;                                    // ancre dans la page
    ev.preventDefault();
    let chemin = "";
    try { chemin = decodeURIComponent(url.pathname.slice(racine.length)).normalize("NFC"); } catch { /* ignoré */ }
    const noeud = parChemin.get(chemin);
    if ((noeud && noeud.type !== "dossier") || /\.html?$/i.test(chemin)) location.hash = lien(chemin);
    else message("Ce document n'est pas disponible en ligne.");
  }
  function protegerCadre(cadre) {
    if (cadre.__mmProtege) return;
    cadre.__mmProtege = true;
    cadre.style.visibility = "hidden";
    let docVu = null;
    const appliquer = () => {
      let d = null;
      try { d = cadre.contentDocument; } catch { /* autre origine */ }
      if (!d || !d.documentElement || d.URL === "about:blank") return false;
      if (d !== docVu) {                    // nouveau document dans le cadre
        docVu = d;
        const style = d.createElement("style");
        style.id = "monde-mental-publie";
        style.textContent = STYLE_CADRE_PUBLIE;
        (d.head || d.documentElement).appendChild(style);
        d.addEventListener("click", ev => lienDansCadre(ev, cadre), true);
      }
      cadre.style.visibility = "";
      return true;
    };
    const debut = Date.now();
    (function attendre() {
      if (appliquer() || !cadre.isConnected) return;
      if (Date.now() - debut > 8000) { cadre.style.visibility = ""; return; }   // secours
      requestAnimationFrame(attendre);
    })();
    cadre.addEventListener("load", () => { cadre.style.visibility = "hidden"; appliquer(); });
  }
  /* ---------- Cadres des documents : feuille pour petits écrans ----------
   * site/mobile-documents.css est ajoutée dans chaque cadre de document (.cadre-doc) et
   * de page interactive ou d'exercices (.cadre-interactif), en local comme en ligne, sans
   * modifier les cours (même principe que daltonien-documents.css). Ses règles ne
   * s'appliquent que si le cadre fait au plus 800 px de large (téléphone, petite fenêtre).
   * Ajoutée dès que le document du cadre commence à se lire, puis à chaque nouveau
   * document chargé dans le cadre. */
  const FEUILLE_MOBILE = new URL(avecVersion("site/mobile-documents.css"), location.href).href;
  function ajouterFeuilleMobile(cadre) {
    if (cadre.__mmMobile) return;
    cadre.__mmMobile = true;
    const ajouter = () => {
      let d = null;
      try { d = cadre.contentDocument; } catch { /* autre origine */ }
      if (!d || !d.documentElement || d.URL === "about:blank") return false;
      if (!d.getElementById("monde-mental-mobile")) {
        const lienCss = d.createElement("link");
        lienCss.id = "monde-mental-mobile";
        lienCss.rel = "stylesheet";
        lienCss.href = FEUILLE_MOBILE;
        (d.head || d.documentElement).appendChild(lienCss);
      }
      return true;
    };
    const debut = Date.now();
    (function attendre() {
      if (ajouter() || !cadre.isConnected || Date.now() - debut > 8000) return;
      requestAnimationFrame(attendre);
    })();
    cadre.addEventListener("load", ajouter);
  }
  const CADRES_DOCUMENTS = "iframe.cadre-doc, iframe.cadre-interactif";
  new MutationObserver(mutations => {
    for (const m of mutations) {
      m.addedNodes.forEach(n => {
        if (n.nodeType !== 1) return;
        (n.tagName === "IFRAME" ? [n] : [...n.querySelectorAll("iframe")]).forEach(cadre => {
          if (cadre.matches(CADRES_DOCUMENTS)) ajouterFeuilleMobile(cadre);
          if (PUBLIE) protegerCadre(cadre);
        });
      });
    }
  }).observe(document.body, { childList: true, subtree: true });

  /* ---------- Téléphone : liste des documents en menu ---------- */
  // Sur petit écran (style.css, max-width 760px), la barre latérale est cachée et
  // s'ouvre par-dessus la page avec le bouton ☰ ; elle se referme dès qu'on navigue.
  const $boutonMenu = document.getElementById("bouton-menu");
  const $voile = document.getElementById("voile");
  function menu(ouvert) {
    document.body.classList.toggle("menu-ouvert", ouvert);
    if ($voile) $voile.hidden = !ouvert;
    if ($boutonMenu) $boutonMenu.setAttribute("aria-expanded", String(ouvert));
  }
  if ($boutonMenu) $boutonMenu.addEventListener("click", () => menu(!document.body.classList.contains("menu-ouvert")));
  if ($voile) $voile.addEventListener("click", () => menu(false));
  document.addEventListener("keydown", ev => { if (ev.key === "Escape") menu(false); });

  /* ---------- Site publié : bouton « Recharger » ---------- */
  // Sur mobile, recharger ne suffit pas toujours : le navigateur garde les fichiers en
  // cache (GitHub Pages les déclare valables ~10 min). On recharge donc à une adresse
  // unique (?maj=…) : index.html est forcément redemandé, et avec lui le nouveau numéro
  // de version de tous les fichiers. Le paramètre est retiré de l'adresse au chargement.
  if (PUBLIE) {
    const url = new URL(location.href);
    if (url.searchParams.has("maj")) {
      url.searchParams.delete("maj");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    const $recharger = document.getElementById("bouton-recharger");
    if ($recharger) {
      $recharger.hidden = false;
      $recharger.addEventListener("click", async () => {
        $recharger.disabled = true;
        try {   // au cas où : caches gérés par script (aucun aujourd'hui)
          if (window.caches) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
        } catch (e) { /* sans importance */ }
        const cible = new URL(location.href);
        cible.searchParams.set("maj", Date.now().toString(36));
        location.replace(cible.href);
      });
    }
  }

  /* ---------- Site publié : cours en cours de fabrication ---------- */
  // Affiché à l'adresse d'un cours qui n'est pas (encore) publié — il est à valider, ou son
  // dossier n'est pas coché. Seul le nom du fichier (déjà présent dans le lien) apparaît.
  function afficherFabrication(chemin) {
    const nom = sansExt(chemin.split("/").pop());
    $contenu.innerHTML = `
      <div class="entete-doc"><h1>${echapper(nom)}</h1></div>
      <div class="fabrication">
        <div class="fabrication-icone" aria-hidden="true">🚧</div>
        <h2>Ce cours est en cours de fabrication</h2>
        <p>Il n'est pas encore publié. Il le sera dès qu'il sera prêt : revenez bientôt !</p>
        <p><button class="bouton principal" type="button" id="fabrication-retour">← Revenir à la page précédente</button></p>
      </div>`;
    document.getElementById("fabrication-retour").addEventListener("click", () => {
      if (history.length > 1) history.back(); else location.hash = "#/";
    });
    marquerActif("");
    document.title = nom + " (en cours de fabrication) — Monde Mental";
    $contenu.scrollTop = 0;
  }

  function router() {
    menu(false);
    if (!PUBLIE && location.hash === "#publier") {
      navigation++;
      courant = null;
      while (nettoyages.length) { try { nettoyages.pop()(); } catch (e) { console.error(e); } }
      afficherPublication();
      return;
    }
    const { chemin, vue } = adresse();

    // Même document, autre vue : on bascule sans tout recharger
    if (courant && courant.chemin === chemin && document.getElementById("page-interactive")) {
      choisirVue(vue);
      return;
    }

    navigation++;
    courant = null;
    while (nettoyages.length) { try { nettoyages.pop()(); } catch (e) { console.error(e); } }

    const noeud = parChemin.get(chemin);
    // Site publié : un cours pas encore publié (lien depuis un cours publié)
    if (!noeud && PUBLIE && /\.html?$/i.test(chemin)) {
      afficherFil(chemin);
      afficherFabrication(chemin);
      return;
    }
    afficherFil(noeud ? chemin : "");
    if (!noeud) {
      $contenu.innerHTML = `<div class="vide">Document introuvable : ${echapper(chemin)}</div>`;
    } else if (noeud.type === "dossier") {
      afficherDossier(noeud);
    } else {
      afficherDocument(noeud, vue);
    }
    if (!$recherche.value) marquerActif(chemin);
    majEtoiles();
    document.title = (noeud && chemin ? noeud.nom + " — " : "") + "Monde Mental";
    $contenu.scrollTop = 0;
  }

  /* ---------- Démarrage ---------- */
  if (location.protocol === "file:") {
    document.body.innerHTML = `<div class="vide" style="margin:auto;max-width:520px">
      <h2>Ouvre Monde Mental avec « Monde Mental.bat »</h2>
      <p>Le navigateur interdit de lire les documents depuis une page ouverte directement.
      Le lanceur démarre un petit serveur local et ouvre la page au bon endroit.</p></div>`;
    return;
  }

  // Vue « impression » (utilisée pour fabriquer les PDF) : le document seul
  if (/(^|[?&])impression\b/.test(location.search.slice(1))) document.body.classList.add("impression");

  afficherArbre();
  $pied.textContent = PUBLIE
    ? `${tousLesFichiers.length} documents · mis à jour le ${DONNEES.genere_le || "?"}`
    : `${tousLesFichiers.length} documents · index du ${DONNEES.genere_le || "?"}`;
  if (!PUBLIE) {
    const lienPublier = document.createElement("a");
    lienPublier.href = "#publier";
    lienPublier.id = "lien-publier";
    lienPublier.textContent = "☁ Publier en ligne";
    $pied.prepend(lienPublier);
    // Rappel discret : le site en ligne n'est plus à jour (cours modifiés, validés,
    // dévalidés depuis la dernière publication). Comparaison légère faite par le serveur.
    let minuteriePastille = null;
    const majPastille = async () => {
      try {
        const r = await fetch("api/publication/etat", { headers: { "X-MondeMental-Jeton": window.MONDE_MENTAL_JETON || "" } });
        const e = r.ok ? await r.json() : null;
        let $p = lienPublier.querySelector(".pastille");
        if (e && e.publie && e.en_retard) {
          const n = e.apparaissent.length + e.disparaissent.length + e.modifies.length;
          if (!$p) { $p = document.createElement("span"); $p.className = "pastille"; lienPublier.appendChild($p); }
          $p.textContent = n;
          lienPublier.title = `Le site en ligne n'est plus à jour : ${n} cours modifié(s), validé(s) ou dévalidé(s) depuis la dernière publication`;
        } else if ($p) {
          $p.remove();
          lienPublier.title = "";
        }
      } catch { /* serveur arrêté : rien à signaler */ }
    };
    const plusTard = () => { clearTimeout(minuteriePastille); minuteriePastille = setTimeout(majPastille, 1500); };
    window.addEventListener("mm-validation", plusTard);
    window.addEventListener("mm-publication", plusTard);
    majPastille();
  }
  window.addEventListener("hashchange", router);
  router();
})();

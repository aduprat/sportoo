# 🏀 Sportoo

**Le planning de votre tournoi, sans prise de tête.**
Sportoo aide à préparer un tournoi de basket-ball, ou de n'importe quel sport collectif : équipes, poules, terrains, horaires, puis des feuilles prêtes à imprimer.

👉 **Application en ligne : https://aduprat.github.io/sportoo/**

## Fonctionnalités

1. **Équipes** : nom du tournoi, date, lieu, nombre d'équipes, noms et couleurs (on peut aussi coller une liste de noms).
2. **Poules** : nombre de poules, répartition automatique (tirage au sort ou ordre de la liste), glisser-déposer pour changer une équipe de poule. Phase finale en option (finale, demi-finales, quarts…, petite finale).
3. **Terrains & horaires** : nombre de terrains en parallèle, heure de début, durée des matchs, temps entre deux matchs, nombre maximum de matchs d'affilée, pauses (déjeuner…).
4. **Planning** : calculé automatiquement et mis à jour à chaque modification.
   - dans chaque poule, toutes les équipes se rencontrent ;
   - une équipe ne joue jamais plus que le nombre de matchs d'affilée autorisé (1 par défaut : toujours un créneau de repos) ;
   - on cherche le planning le plus court, avec des temps d'attente aussi réguliers que possible ;
   - une poule garde autant que possible le même terrain ;
   - **ajustement manuel** : cliquez sur un match (ou glissez-le) puis sur une case libre, sur un autre match (échange) ou sur « + ici » (nouveau créneau). Un créneau qui n'a plus de match est supprimé et les horaires sont recalculés. Les conflits (équipe en double, trop de matchs d'affilée, phase finale trop tôt) sont signalés en rouge. Le bouton « Revenir au planning automatique » annule les ajustements.
5. **Documents** (impression ou PDF) : planning complet, feuille de classement par poule (tableau des résultats + classement à remplir), planning par équipe, planning par table de marque (avec cases pour les scores), panneaux de terrain (gros numéro sur une feuille A4).

## Sauvegarde

Pas de compte, pas de serveur : le tournoi est enregistré dans un **fichier `.json`** sur votre appareil (bouton « Sauvegarder » ou <kbd>Ctrl</kbd>+<kbd>S</kbd>). Rechargez-le depuis l'accueil pour reprendre la préparation. Un brouillon est aussi gardé automatiquement dans le navigateur.

## Développement

Site 100 % statique (HTML, CSS, JavaScript modules), sans étape de compilation.

```bash
npm start        # serveur local (ou : python3 -m http.server)
npm test         # tests du moteur de planification
```

Avant chaque mise en ligne : `node tools/bump-version.mjs` (numéro de version sur les fichiers CSS/JS, pour que les navigateurs ne gardent pas une ancienne version en cache).

- `js/scheduler.js` : moteur de planification (pur, testable avec Node)
- `js/state.js` : modèle de données, normalisation, fichier JSON
- `js/app.js` : interface
- `js/documents.js` + `css/documents.css` : documents A4

## Mise en ligne (GitHub Pages)

Dans **Settings → Pages** du dépôt : *Source* = « Deploy from a branch », branche `main`, dossier `/ (root)`.

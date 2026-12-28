"""
Branche les mods restylés façon HR-808 dans une mise en page clonée.

- haut et pied de la colonne de gauche : `sheet-side` → `sheet-tree`
  (compteurs d'état dans le pied) ;
- barre d'onglets : `sheet-tabs` → `barre-onglets` (voyants, numéros) ;
- en-tête de pane : `sheet-pane` → `entete-pane` (étiquette du programme) ;
- onglet Pipelines : voyant lu dans `pipelines.etat` ;
- police des mods : Inter (`ui_font` à la racine), livrée avec Fira Code dans
  mods/sheet-tree/fonts/ (Geist, celle de Herdr, n'a qu'une graisse).

Usage (après ancrer-onglets.py) :
    python3 layout/ancrer-styles.py pilotage
    python3 layout/ancrer-styles.py --fichier partage/pilotage.json

Corrige le fichier de la mise en page et son état vivant
(`layouts/.state/<nom>.json`, clé `file`). Idempotent.
"""

import json
import pathlib
import sys

REMPLACE = {"sheet-tabs": "barre-onglets", "sheet-pane": "entete-pane"}
PARTS_GAUCHE = {"top", "foot"}
POLICE_UI = "Inter"


def corrige(noeud):
    """Vrai si quelque chose a changé sous ce nœud."""
    change = False
    if isinstance(noeud, dict):
        if noeud.get("id") == "root" and noeud.get("ui_font") != POLICE_UI:
            noeud["ui_font"] = POLICE_UI
            change = True
        contenu = noeud.get("content")
        if isinstance(contenu, dict):
            mod = contenu.get("mod")
            if mod in REMPLACE:
                contenu["mod"] = REMPLACE[mod]
                change = True
            elif mod == "sheet-side" and (contenu.get("props") or {}).get("part") in PARTS_GAUCHE:
                contenu["mod"] = "sheet-tree"
                change = True
            elif mod == "onglets":
                for onglet in (contenu.get("props") or {}).get("onglets", []):
                    if onglet.get("id") == "pipelines-body" and onglet.get("etat") != "pipelines.etat":
                        onglet["etat"] = "pipelines.etat"
                        change = True
        for valeur in noeud.values():
            if isinstance(valeur, (dict, list)):
                change |= corrige(valeur)
    elif isinstance(noeud, list):
        for valeur in noeud:
            change |= corrige(valeur)
    return change


def traite(chemin):
    doc = json.loads(chemin.read_text())
    if corrige(doc):
        chemin.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n")
        print(f"corrigé : {chemin}")
    else:
        print(f"déjà à jour : {chemin}")


def main(args):
    if len(args) == 2 and args[0] == "--fichier":
        traite(pathlib.Path(args[1]))
        return
    if len(args) != 1:
        sys.exit(__doc__)
    maison = pathlib.Path.home() / ".config" / "herdr-app" / "layouts"
    traite(maison / f"{args[0]}.json")
    etat = maison / ".state" / f"{args[0]}.json"
    if etat.exists():
        traite(etat)


if __name__ == "__main__":
    main(sys.argv[1:])

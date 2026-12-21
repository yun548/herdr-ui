#!/usr/bin/env python3
"""
Pose la carte Statut Slack dans la colonne des spaces, juste au-dessus de la
bande Usage, dans une mise en page Herdr.

Pourquoi un script plutôt qu'un fichier de mise en page versionné : voir
ancrer-pipelines.py. On greffe sur un clone, jamais sur `main`.

Usage :
    python3 layout/ancrer-slack.py pilotage

Corrige le fichier de la mise en page et son état vivant
(`layouts/.state/<nom>.json`, clé `file`) : Herdr relit l'un ou l'autre selon
le moment. Idempotent : relancé sur une mise en page déjà ancrée, il ne fait
rien.
"""

import json
import pathlib
import sys

# Titre + une ligne de statut, dans une carte comme celle d'Usage.
HAUTEUR_PX = 70

BLOC = {
    "id": "slack",
    "type": "block",
    "size": {"px": HAUTEUR_PX},
    "min": HAUTEUR_PX,
    "max": HAUTEUR_PX,
    "content": {"mod": "slack-status"},
}


def trouve(noeud, identifiant):
    if isinstance(noeud, dict):
        if noeud.get("id") == identifiant:
            return noeud
        for enfant in noeud.get("children", []) or []:
            trouve_ = trouve(enfant, identifiant)
            if trouve_:
                return trouve_
    return None


def greffe(mise_en_page):
    """Vrai si la carte a été ajoutée, faux si elle y était déjà."""
    if trouve(mise_en_page, "slack"):
        return False
    listes = trouve(mise_en_page, "sidebar-lists")
    if not listes:
        sys.exit("colonne « sidebar-lists » introuvable : la structure de la mise en page a changé")
    enfants = listes["children"]
    # Au-dessus d'Usage si elle est là, sinon tout en bas.
    rang = next((i for i, e in enumerate(enfants) if e.get("id") == "usage"), len(enfants))
    enfants.insert(rang, dict(BLOC))
    listes["resizable"] = False
    return True


def main(nom):
    if nom in {"main", "terminals", "win98"}:
        sys.exit(f"« {nom} » est livrée avec l'app : elle est remise à neuf à chaque démarrage. Cloner d'abord.")
    dossier = pathlib.Path.home() / ".config/herdr-app/layouts"
    chemin = dossier / f"{nom}.json"
    if not chemin.exists():
        sys.exit(f"mise en page introuvable : {chemin}\nla cloner d'abord (voir ancrer-pipelines.py)")

    mise_en_page = json.loads(chemin.read_text())
    if greffe(mise_en_page):
        chemin.write_text(json.dumps(mise_en_page, indent=2, ensure_ascii=False))
        print(f"{nom} : carte Slack ancrée ({HAUTEUR_PX} px, au-dessus d'Usage)")
    else:
        print(f"{nom} : déjà ancrée")

    etat = dossier / ".state" / f"{nom}.json"
    if etat.exists():
        vivant = json.loads(etat.read_text())
        if isinstance(vivant.get("file"), dict) and greffe(vivant["file"]):
            etat.write_text(json.dumps(vivant, indent=2, ensure_ascii=False))
            print(f"{nom} : état vivant corrigé aussi")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "pilotage")

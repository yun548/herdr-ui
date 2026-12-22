#!/usr/bin/env python3
"""
Met la colonne Pipelines en onglets : « Pipelines » et « Slack ».

La colonne `pipelines` (posée par ancrer-pipelines.py) devient une barre
d'onglets (mod `onglets`) au-dessus d'un `stack` qui tient le panneau
Pipelines et l'onglet Slack (mod `slack-inbox`), comme Files/Changes.

Usage (après ancrer-pipelines.py) :
    python3 layout/ancrer-onglets.py pilotage

Corrige le fichier de la mise en page et son état vivant
(`layouts/.state/<nom>.json`, clé `file`). Idempotent.
"""

import json
import pathlib
import sys

HAUTEUR_ONGLETS_PX = 42

ONGLETS = {
    "id": "droite-onglets",
    "type": "block",
    "size": {"px": HAUTEUR_ONGLETS_PX},
    "min": HAUTEUR_ONGLETS_PX,
    "max": HAUTEUR_ONGLETS_PX,
    "content": {
        "mod": "onglets",
        "props": {
            "stack": "droite-corps",
            "onglets": [
                {"id": "pipelines-body", "titre": "Pipelines", "compte": "pipelines.compte"},
                {"id": "slack-body", "titre": "Slack", "compte": "slack-inbox.compte", "vif": True},
            ],
        },
    },
}

SLACK = {"id": "slack-body", "type": "block", "content": {"mod": "slack-inbox"}}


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
    """Vrai si la mise en page a changé : onglets posés, ou barre remise à jour."""
    barre = trouve(mise_en_page, "droite-onglets")
    if barre and trouve(mise_en_page, "droite-corps"):
        # Déjà en onglets : on remet la barre à jour (taille, libellés, compteurs).
        neuve = json.loads(json.dumps(ONGLETS))
        if all(barre.get(k) == neuve[k] for k in neuve):
            return False
        barre.update(neuve)
        return True
    colonne = trouve(mise_en_page, "pipelines")
    if not colonne:
        sys.exit("colonne « pipelines » introuvable : lancer ancrer-pipelines.py d'abord")
    corps = trouve(colonne, "pipelines-body")
    if not corps:
        sys.exit("bloc « pipelines-body » introuvable : la structure de la colonne a changé")
    colonne["children"] = [
        json.loads(json.dumps(ONGLETS)),
        {
            "id": "droite-corps",
            "type": "stack",
            "active": "pipelines-body",
            "size": {"weight": 1},
            "children": [corps, dict(SLACK)],
        },
    ]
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
        print(f"{nom} : onglets Pipelines / Slack à jour")
    else:
        print(f"{nom} : déjà à jour")

    etat = dossier / ".state" / f"{nom}.json"
    if etat.exists():
        vivant = json.loads(etat.read_text())
        if isinstance(vivant.get("file"), dict) and greffe(vivant["file"]):
            etat.write_text(json.dumps(vivant, indent=2, ensure_ascii=False))
            print(f"{nom} : état vivant corrigé aussi")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "pilotage")

#!/usr/bin/env python3
"""
Ancre le panneau Pipelines en colonne fixe dans une mise en page Herdr.

Pourquoi un script plutôt qu'un fichier de mise en page versionné : la mise en
page `main` livrée avec l'app est remplacée à chaque démarrage et refuse qu'on y
ajoute une colonne. Il faut donc la cloner, puis greffer la colonne sur le
clone. Un clone copié tel quel se périmerait à la prochaine version de l'app ;
ce script, lui, repart du `main` du jour.

Usage :
    herdr-app do layout.clone '{"name":"main","as":"pilotage"}'
    python3 layout/ancrer-pipelines.py pilotage
    herdr-app do layout.switch '{"name":"pilotage"}'

Idempotent : relancé sur une mise en page déjà ancrée, il ne fait rien.
"""

import json
import pathlib
import sys

LARGEUR_PX = 300


def trouve(noeud, identifiant):
    if isinstance(noeud, dict):
        if noeud.get("id") == identifiant:
            return noeud
        for enfant in noeud.get("children", []) or []:
            trouve_ = trouve(enfant, identifiant)
            if trouve_:
                return trouve_
    return None


def main(nom):
    chemin = pathlib.Path.home() / ".config/herdr-app/layouts" / f"{nom}.json"
    if not chemin.exists():
        sys.exit(f"mise en page introuvable : {chemin}\nla cloner d'abord (voir l'en-tête)")
    if nom in {"main", "terminals", "win98"}:
        sys.exit(f"« {nom} » est livrée avec l'app : elle est remise à neuf à chaque démarrage. Cloner d'abord.")

    mise_en_page = json.loads(chemin.read_text())

    if trouve(mise_en_page, "pipelines"):
        print(f"{nom} : déjà ancrée, rien à faire")
        return

    # `sheet` est la rangée qui tient les panes et le panneau Files/Changes.
    feuille = trouve(mise_en_page, "sheet")
    if not feuille:
        sys.exit("rangée « sheet » introuvable : la structure de la mise en page a changé")

    # En dernier, donc tout à droite. Le panneau Files/Changes reste repliable.
    feuille["children"].append({
        "id": "pipelines",
        "type": "column",
        "size": {"px": LARGEUR_PX},
        "min": 220,
        "max": 520,
        "children": [{
            "id": "pipelines-body",
            "type": "block",
            "content": {"mod": "pipelines"},
        }],
        "padding": [1, 0],
    })

    chemin.write_text(json.dumps(mise_en_page, indent=2, ensure_ascii=False))
    print(f"{nom} : colonne Pipelines ancrée ({LARGEUR_PX} px, à droite)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "pilotage")

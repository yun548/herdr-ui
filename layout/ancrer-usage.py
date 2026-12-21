#!/usr/bin/env python3
"""
Épingle la bande Usage en bas de la colonne des spaces, dans une mise en page
Herdr.

Pourquoi un script plutôt qu'un fichier de mise en page versionné : voir
ancrer-pipelines.py. La mise en page `main` livrée avec l'app est remise à neuf
à chaque démarrage ; on greffe donc sur un clone, en repartant du `main` du
jour.

Usage :
    python3 layout/ancrer-usage.py pilotage

Idempotent : relancé sur une mise en page déjà ancrée, il ne fait rien.
"""

import json
import pathlib
import sys

# La carte de la maquette : titre, ligne du tour, deux jauges et leurs barres.
HAUTEUR_PX = 154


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
        sys.exit(f"mise en page introuvable : {chemin}\nla cloner d'abord (voir ancrer-pipelines.py)")
    if nom in {"main", "terminals", "win98"}:
        sys.exit(f"« {nom} » est livrée avec l'app : elle est remise à neuf à chaque démarrage. Cloner d'abord.")

    mise_en_page = json.loads(chemin.read_text())

    if trouve(mise_en_page, "usage"):
        print(f"{nom} : déjà ancrée, rien à faire")
        return

    # `sidebar-lists` tient l'arbre des spaces ; le pied de la colonne
    # (machine, réglages) vit en dessous, hors de cette colonne.
    listes = trouve(mise_en_page, "sidebar-lists")
    if not listes:
        sys.exit("colonne « sidebar-lists » introuvable : la structure de la mise en page a changé")

    # En dernier, donc tout en bas. `tree` porte weight 1 et prend le reste ;
    # la bande garde sa hauteur, et la cloison ne se tire pas.
    listes["children"].append({
        "id": "usage",
        "type": "block",
        "size": {"px": HAUTEUR_PX},
        "min": HAUTEUR_PX,
        "max": HAUTEUR_PX,
        "content": {"mod": "usage"},
    })
    listes["resizable"] = False

    chemin.write_text(json.dumps(mise_en_page, indent=2, ensure_ascii=False))
    print(f"{nom} : bande Usage ancrée ({HAUTEUR_PX} px, en bas de la colonne)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "pilotage")

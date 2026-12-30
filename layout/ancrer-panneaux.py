#!/usr/bin/env python3
"""
Ajoute le rail et les panneaux principaux CI / Comptoir à une mise en page Herdr.

La ligne racine devient `[rail, principal]` :
  - `rail` : bloc de 44 px (mod `rail`, `window_drag` pour la zone des feux de
    la fenêtre), quatre boutons Agents / CI / Comptoir / Tilt ;
  - `principal` : un `stack` (`active: "agents"`) dont le premier enfant,
    `agents`, est une ligne `[sidebar, work]` (la colonne des spaces et la
    zone de travail actuelles, inchangées), suivi de `ci-body` (mod `ci`) et
    `comptoir-body` (mod `comptoir`), `tilt-body` (mod `tilt`). La colonne des spaces ne se voit donc
    que sur le panneau Agents.

Une mise en page déjà passée par la première version de ce script (stack
`principal` qui tenait `work` seul, la colonne `sidebar` restée à la racine)
est migrée.

Usage (après ancrer-pipelines.py et ancrer-onglets.py) :
    python3 layout/ancrer-panneaux.py pilotage
    python3 layout/ancrer-panneaux.py partage/pilotage.json   # un fichier précis

Avec un nom, corrige le fichier de la mise en page et son état vivant
(`layouts/.state/<nom>.json`, clé `file`). Avec un chemin, ne touche que ce
fichier. Idempotent : relancé, il ne fait rien (et remet à jour le rail).
"""

import json
import pathlib
import sys

LARGEUR_RAIL_PX = 44

RAIL = {
    "id": "rail",
    "type": "block",
    "size": {"px": LARGEUR_RAIL_PX},
    "min": LARGEUR_RAIL_PX,
    "max": LARGEUR_RAIL_PX,
    "content": {"mod": "rail"},
    "window_drag": True,
}

CORPS = [
    {"id": "ci-body", "type": "block", "content": {"mod": "ci"}},
    {"id": "comptoir-body", "type": "block", "content": {"mod": "comptoir"}},
    {"id": "tilt-body", "type": "block", "content": {"mod": "tilt"}},
]


def trouve(noeud, identifiant):
    if isinstance(noeud, dict):
        if noeud.get("id") == identifiant:
            return noeud
        for enfant in noeud.get("children", []) or []:
            trouve_ = trouve(enfant, identifiant)
            if trouve_:
                return trouve_
    return None


def parent_de(noeud, identifiant):
    for enfant in noeud.get("children", []) or []:
        if enfant.get("id") == identifiant:
            return noeud
        trouve_ = parent_de(enfant, identifiant)
        if trouve_:
            return trouve_
    return None


def agents_de(sidebar, travail):
    """La ligne du panneau Agents : la colonne des spaces puis la zone de travail."""
    ligne = {"id": "agents", "type": "row"}
    for cle in ("size", "min", "max"):
        if cle in travail:
            ligne[cle] = travail.pop(cle)
    ligne["children"] = [sidebar, travail] if sidebar else [travail]
    return ligne


def sort_sidebar(mise_en_page):
    """Retire la colonne `sidebar` de la racine et la rend (None si elle n'y est pas)."""
    enfants = mise_en_page.get("children", []) or []
    for enfant in enfants:
        if enfant.get("id") == "sidebar":
            mise_en_page["children"] = [e for e in enfants if e is not enfant]
            return enfant
    return None


def greffe(mise_en_page):
    """Vrai si la mise en page a changé."""
    change = False
    racine_enfants = mise_en_page.setdefault("children", [])

    rail = trouve(mise_en_page, "rail")
    if rail:
        neuf = json.loads(json.dumps(RAIL))
        if not all(rail.get(k) == neuf[k] for k in neuf):
            rail.update(neuf)
            change = True
    else:
        racine_enfants.insert(0, json.loads(json.dumps(RAIL)))
        change = True

    pile = trouve(mise_en_page, "principal")
    if pile:
        enfants = pile.setdefault("children", [])
        if not any(e.get("id") == "agents" for e in enfants):
            # Migration : `work` seul dans le stack, `sidebar` à la racine.
            travail = next((e for e in enfants if e.get("id") == "work"), None)
            if not travail:
                sys.exit("stack « principal » sans « agents » ni « work » : la structure a changé")
            ligne = agents_de(sort_sidebar(mise_en_page), travail)
            pile["children"] = [ligne if e is travail else e for e in enfants]
            change = True
        if pile.get("active") in (None, "work"):
            pile["active"] = "agents"
            change = True
        presents = {enfant.get("id") for enfant in pile["children"]}
        for bloc in CORPS:
            if bloc["id"] not in presents:
                pile["children"].append(json.loads(json.dumps(bloc)))
                change = True
        return change

    travail = trouve(mise_en_page, "work")
    if not travail:
        sys.exit("colonne « work » introuvable : la structure de la mise en page a changé")
    parent = parent_de(mise_en_page, "work")
    if parent is not mise_en_page:
        sys.exit("« work » n'est pas à la racine : la structure de la mise en page a changé")
    sidebar = sort_sidebar(mise_en_page)
    # Le stack prend la place de la colonne work.
    pile = {"id": "principal", "type": "stack", "active": "agents"}
    pile["children"] = [agents_de(sidebar, travail), *(json.loads(json.dumps(bloc)) for bloc in CORPS)]
    mise_en_page["children"] = [pile if e is travail else e for e in mise_en_page["children"]]
    return True

def ecrit(chemin, contenu):
    chemin.write_text(json.dumps(contenu, indent=2, ensure_ascii=False))


def main(cible):
    if cible.endswith(".json") or "/" in cible:
        chemin = pathlib.Path(cible).expanduser()
        if not chemin.exists():
            sys.exit(f"fichier introuvable : {chemin}")
        mise_en_page = json.loads(chemin.read_text())
        if greffe(mise_en_page):
            ecrit(chemin, mise_en_page)
            print(f"{chemin} : rail et panneaux CI / Comptoir / Tilt à jour")
        else:
            print(f"{chemin} : déjà à jour")
        return

    nom = cible
    if nom in {"main", "terminals", "win98"}:
        sys.exit(f"« {nom} » est livrée avec l'app : elle est remise à neuf à chaque démarrage. Cloner d'abord.")
    dossier = pathlib.Path.home() / ".config/herdr-app/layouts"
    chemin = dossier / f"{nom}.json"
    if not chemin.exists():
        sys.exit(f"mise en page introuvable : {chemin}\nla cloner d'abord (voir ancrer-pipelines.py)")

    mise_en_page = json.loads(chemin.read_text())
    if greffe(mise_en_page):
        ecrit(chemin, mise_en_page)
        print(f"{nom} : rail et panneaux CI / Comptoir / Tilt à jour")
    else:
        print(f"{nom} : déjà à jour")

    etat = dossier / ".state" / f"{nom}.json"
    if etat.exists():
        vivant = json.loads(etat.read_text())
        if isinstance(vivant.get("file"), dict) and greffe(vivant["file"]):
            ecrit(etat, vivant)
            print(f"{nom} : état vivant corrigé aussi")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "pilotage")

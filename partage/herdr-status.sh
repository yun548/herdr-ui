#!/bin/sh
# Signale l'etat de cette session Claude Code a Herdr (herdr-core) via OSC 7501.
# Claude Code envoie aussi son propre rapport (app=claude-code, et un message
# « N shell(s) still running » quand un tour finit avec un shell de fond) ;
# herdr fusionne les deux. Les crochets restent la source sûre de l'état.
# Usage : herdr-status.sh working | done | notify   (notify lit le JSON du crochet sur stdin)

# Hors d'un terminal herdr-core, il n'y a rien a signaler.
[ -n "$HC_TERMINAL_ID" ] || exit 0

case "$1" in
  working) payload="state=working" ;;
  done)
    # Un shell encore en arrière-plan (surveillance de pipeline, tests…) : le tour
    # est fini mais pas le travail. Claude Code le rapporte lui-même à herdr
    # (state=working, « 1 shell still running ») ; ne pas l'écraser par done.
    # Ses shells sont des enfants du process claude lancés via shell-snapshots.
    p=$PPID
    i=0
    while [ "$i" -lt 4 ] && [ -n "$p" ] && [ "$p" != 1 ]; do
      comm=$(ps -o comm= -p "$p" 2>/dev/null)
      case "${comm##*/}" in
        claude) pgrep -P "$p" -f 'shell-snapshots/snapshot-' >/dev/null 2>&1 && exit 0; break ;;
      esac
      p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
      i=$((i + 1))
    done
    payload="state=done"
    ;;
  notify)
    # Le crochet Notification recoit son JSON sur stdin. Une demande de
    # permission et une question en attente ne se vivent pas pareil.
    # idle_prompt (« Claude attend ta saisie », 60 s apres la fin d'un tour)
    # et auth_success ne demandent rien : la session reste « done ».
    case "$(cat 2>/dev/null)" in
      *idle_prompt*|*auth_success*) exit 0 ;;
      *permission*|*Permission*)    payload="state=blocked:kind=permission" ;;
      *)                            payload="state=blocked:kind=question" ;;
    esac
    ;;
  *) exit 0 ;;
esac

# Un crochet n'a pas de terminal de controle : /dev/tty est inutilisable ici.
# On retrouve le pty en remontant l'arbre des processus jusqu'au programme claude.
p=$PPID
tty=
i=0
while [ "$i" -lt 6 ]; do
  t=$(ps -o tty= -p "$p" 2>/dev/null | tr -d ' ')
  if [ -n "$t" ] && [ "$t" != "??" ]; then tty="$t"; break; fi
  p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  [ -n "$p" ] || break
  i=$((i + 1))
done
[ -n "$tty" ] || exit 0

printf '\033]7501;%s\007' "$payload" > "/dev/$tty" 2>/dev/null
exit 0

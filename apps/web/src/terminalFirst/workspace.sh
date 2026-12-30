#!/bin/sh
# Written by the terminal-first T3 Code frontend, which writes it again if you delete it.
# One tmux session per thread: 2 logs, 3 nvim, 4 lazygit, 5 lazysql, 6 shell. All tmux changes
# are scoped to these sessions; your own sessions, tmux.conf and nvim config stay as they are.
F=$0
case $F in /*) ;; *) F=$PWD/$F ;; esac
do=$1 S=$2
title() { printf '\033]0;%s|%s\007' "$1" "$S"; }
has() { tmux list-windows -t "=$S" -F '#{window_index}' 2>/dev/null | grep -qx "$1"; }
# Socket paths have a length limit, so no session name in it.
sock="${TMPDIR:-/tmp}/t3-nvim-$(printf %s "$S" | cksum | cut -d " " -f 1).sock"

# Runs a tool and closes its window when it quits; says so when the tool is missing.
tool='command -v "$1" >/dev/null 2>&1 && exec "$@"; printf "\n  %s is not installed on this machine.\n\n  Press Enter to close this window.\n" "$1"; read -r _'

# C-h/j/k/l at the edge of nvim move on to tmux or the app. open() shows a file from the chat.
lua='for k,v in pairs({h={"left","L"},j={"bottom","D"},k={"top","U"},l={"right","R"}}) do vim.keymap.set("n","<C-"..k..">",function() local w=vim.fn.winnr() vim.cmd.wincmd(k) if w==vim.fn.winnr() then vim.fn.system({"tmux","if-shell","-F","-t",vim.env.TMUX_PANE,"#{pane_at_"..v[1].."}","set-option -F @t3_nav \"#{e|+:0#{s/[A-Z]//:@t3_nav},1}"..v[2].."\"","select-pane -"..v[2]}) end end,{desc="Go to "..v[1]}) end function _G.T3Open(p,l,c) vim.schedule(function() vim.cmd.stopinsert() if vim.bo.buftype~="" then for _,w in ipairs(vim.api.nvim_list_wins()) do if vim.bo[vim.api.nvim_win_get_buf(w)].buftype=="" then vim.api.nvim_set_current_win(w) break end end end if vim.fn.isdirectory(p)==1 then return end vim.cmd.edit(vim.fn.fnameescape(p)) if l>0 then pcall(vim.api.nvim_win_set_cursor,0,{l,math.max(c-1,0)}) vim.cmd("normal! zz") end end) return 1 end'

ensure() {
  if ! tmux has-session -t "=$S" 2>/dev/null; then
    tmux new-session -d -s "$S" -n shell -c "$PWD" 2>/dev/null && tmux move-window -s "=$S:^" -t "=$S:6"
    for v in T3CODE_PROJECT_ROOT T3CODE_WORKTREE_PATH; do
      eval "x=\${$v-}"
      [ -z "$x" ] || tmux set-environment -t "$S" "$v" "$x"
    done
  fi
  # tmux.conf can still be loading (plugins run first) when another client started the server.
  [ $(($(date +%s) - $(tmux display-message -p -t "=$S:" '#{start_time}'))) -gt 3 ] || sleep 1
  # Copies of your root and prefix tables, so your own bindings keep working here.
  for t in root prefix; do
    n=t3; [ $t = root ] || n=t3-prefix
    tmux list-keys -T $t | sed "s/^\(bind-key  *\(-r  *\)\{0,1\}\)-T $t /\1-T $n /" | tmux source-file -
  done
  for d in 'h L left' 'j D bottom' 'k U top' 'l R right'; do
    set -- $d
    # The app has sections to the left and right. Up and down at the edge reach the program.
    edge="send-keys C-$1"
    case $1 in h | l) edge="set-option -F @t3_nav '#{e|+:0#{s/[A-Z]//:@t3_nav},1}$2'" ;; esac
    tmux bind-key -T t3 "C-$1" if-shell -F '#{m/ri:^(g?(view|l?n?vim?x?|fzf)(diff)?)$,#{pane_current_command}}' \
      "send-keys C-$1" "if-shell -F '#{pane_at_$3}' \"$edge\" 'select-pane -$2'"
  done
  p=$(tmux show-options -gv prefix)
  tmux bind-key -T t3 "$p" switch-client -T t3-prefix
  tmux bind-key -T t3-prefix "$p" send-keys "$p"
  tmux bind-key -T t3-prefix 1 set-option -F @t3_nav '#{e|+:0#{s/[A-Z]//:@t3_nav},1}C'
  # Resize panes; with one pane on that axis, the app moves its own divider.
  sig() { echo "set-option -F @t3_nav '#{e|+:0#{s/[A-Z]//:@t3_nav},1}$1'"; }
  for d in 'H L left right H' 'L R left right M' 'K U top bottom K' 'J D top bottom J'; do
    set -- $d
    tmux bind-key -r -T t3-prefix "$1" if-shell -F "#{&&:#{pane_at_$3},#{pane_at_$4}}" "$(sig "$5")" "resize-pane -$2 5"
  done
  tmux bind-key -T t3-prefix = if-shell -F '#{==:#{window_panes},1}' "$(sig E)" 'select-layout -E'
  for n in 2 3 4 5 6 7 8 9; do
    tmux set-option -s "user-keys[52$n]" "$(printf '\033[552%s~' $n)"
    tmux bind-key -T t3 "User52$n" run-shell -b "sh '$F' win '#{session_name}' $n"
    tmux bind-key -T t3-prefix $n run-shell -b "sh '$F' win '#{session_name}' $n"
  done
  n=30
  for c in 'split-window -h -c "#{pane_current_path}"' 'split-window -v -c "#{pane_current_path}"' \
    'new-window' 'next-window' 'previous-window' 'send-keys C-l'; do
    tmux set-option -s "user-keys[5$n]" "$(printf '\033[55%s~' $n)"
    tmux bind-key -T t3 "User5$n" "$c"
    n=$((n + 1))
  done
  w='#{window_index}=#{s/[^A-Za-z0-9_.-]/-/:window_name}=#{pane_current_command}='
  tmux set-option -t "$S" key-table t3 \; set-option -t "$S" prefix None \; \
    set-option -t "$S" status off \; set-option -t "$S" base-index 7 \; set-option -t "$S" renumber-windows off \; \
    set-option -t "$S" set-titles on \; set-option -t "$S" set-titles-string \
    "t3on|#{session_name}|#{@t3_nav}|#{W:${w}0 ,${w}1 }"
}

open_window() {
  n=$1 name=$2; shift 2
  has "$n" && { tmux select-window -t "=$S:$n"; return; }
  d=$(tmux display-message -p -t "=$S:" '#{session_path}')
  tmux new-window -t "=$S:$n" -n "$name" -c "$d" "$@"
}

win() {
  case $1 in
    2) open_window 2 logs ;;
    3) has 3 || rm -f "$sock"; open_window 3 nvim sh -c "$tool" t3 nvim --listen "$sock" -c "lua $lua" ;;
    4) open_window 4 lazygit sh -c "$tool" t3 lazygit ;;
    5) open_window 5 lazysql sh -c "$tool" t3 lazysql ;;
    6) open_window 6 shell ;;
    *) tmux select-window -t "=$S:$1" ;;
  esac
}

# T3_ARGS holds a verb, then one value a line, so no value is ever parsed by a shell.
message() {
  arg() { printf '%s\n' "$T3_ARGS" | sed -n "$1p"; }
  if [ "$(arg 1)" = switch ]; then
    # The thread moved to another checkout: take the terminals looking at its old session along.
    ensure
    for c in $(tmux list-clients -t "=$(arg 2)" -F '#{client_name}' 2>/dev/null); do
      tmux switch-client -c "$c" -t "=$S"
    done
    win "$(arg 3)"
    return
  fi
  i=0
  until tmux has-session -t "=$S" 2>/dev/null; do
    i=$((i + 1)); [ $i -lt 100 ] || return 0; sleep .1
  done
  case $(arg 1) in
    win) win "$(arg 2)" ;;
    open)
      p=$(arg 2 | sed "s/'/''/g") l=$(arg 3) c=$(arg 4)
      win 3; i=0
      until nvim --server "$sock" --remote-expr "v:lua.T3Open('$p',${l:-0},${c:-0})" >/dev/null 2>&1; do
        i=$((i + 1)); [ $i -lt 100 ] || return 0; sleep .1
      done ;;
    logs)
      # One pane for each server, in a shell that is still there when the server stops.
      has 2 && { win 2; return; }
      win 2; i=2
      [ -n "$(arg 2)" ] || tmux display-message -d 8000 -t "=$S:" 'No dev script in this project yet. Add one in T3 Code, or start your servers here.'
      while cmd=$(arg $i) && [ -n "$cmd" ]; do
        [ $i -eq 2 ] || tmux split-window -t "=$S:2" -c "$(tmux display-message -p -t "=$S:" '#{session_path}')" \; select-layout -t "=$S:2" tiled
        tmux send-keys -t "=$S:2" -l "$cmd" \; send-keys -t "=$S:2" Enter
        i=$((i + 1))
      done ;;
  esac
}

case $do in
  attach) ensure; tmux attach-session -t "=$S"; title t3off ;;
  win) win "$3" ;;
  do) message ;;
esac

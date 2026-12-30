# Terminal-first frontend

An unofficial, personal frontend for the T3 Code desktop app. It is not affiliated with or endorsed
by T3 Tools, Inc. The app, its server, T3 Connect, the phone app and your other hosts stay the
official ones; only the window's interface is replaced.

## Turn it on

Do this on the Mac whose screen you use. The Macs it connects to need no frontend, only the tools
their windows run: tmux, Neovim, lazygit and lazysql.

1. Check that **About T3 Code** shows 0.1.18, the version this branch is built from.
2. Clone and build. This needs git and npm:

   ```sh
   git clone --filter=blob:none --single-branch --branch custom-ui \
     https://github.com/Kaushik-Shahare/t3code.git ~/t3-custom-ui
   ~/t3-custom-ui/scripts/custom-ui/install.sh
   ```

3. In T3 Code: **View → Use Custom Frontend…**, and paste the full path of `apps/web/dist`
   (the build prints it).

The window reloads after every build; `scripts/custom-ui/build.sh` rebuilds without reinstalling.
**View → Restore Bundled Frontend** always brings the
official interface back.

## Windows

Each thread has numbered windows. 1 is T3's chat with the agent. The rest are tmux windows in one
session per thread, all in that thread's worktree, started the first time you open them.

| Window    | Runs                                                                 |
| --------- | -------------------------------------------------------------------- |
| 1 claude  | The chat                                                             |
| 2 logs    | The project's dev scripts, one pane each, started on the first visit |
| 3 nvim    | Neovim with your config, until you quit it                           |
| 4 lazygit | lazygit                                                              |
| 5 lazysql | lazysql                                                              |
| 6 shell   | A shell. `C-a c` opens more, from 7 up                               |

`C-a 1`–`C-a 9` from anywhere in the app, also while typing a message; `C-a n` and `C-a p` for next
and previous; `Space 1`–`Space 6` in normal mode; or click the tab. `Cmd+1`–`Cmd+9` open threads in
the sidebar.

Window 2 runs project scripts that look like servers: they have a preview URL, a name such as "dev",
"backend" or "web", or a `dev`, `start` or `serve` command. Add them in T3's project scripts.

File links in the chat, the button at the top right and `Cmd+O` open in the thread's Neovim.

## More than one Claude

`C-a %` (or `C-a |`, `Space v`) opens another Claude beside the first, and again below that one.
Each is a T3 side chat: it starts with the conversation so far, works in the same worktree and then
goes its own way. It needs at least one message in the main chat. `Ctrl+h/j/k/l` moves between them,
`C-a z` zooms and `C-a x` closes. Closing one you never used deletes it.

## Status bar

On the right: `ctx` is how full the main Claude's context is, `5h` and `7d` how much of the plan is
used and when it resets. Yellow from 75%, red from 90%. A new 5-hour window starts with your next
message, so until then it has no reset time. If `5h` and `7d` show `–`, click them and
allow usage access.

## Keys

Each section lists its own keys on its bottom edge. `Space ?` hides or shows them.

| Key                    | Does                                                             |
| ---------------------- | ---------------------------------------------------------------- |
| `Esc`, `i`             | Leave or enter the message box                                   |
| `Cmd+;`                | Between the terminal and normal mode                             |
| `Ctrl+h/j/k/l`         | Between nvim splits, tmux panes, and the app's sidebar and panel |
| `Space e`, `Space o`   | Open or close the sidebar; move in or out of it                  |
| `j k h l`, `Enter`     | Move in the sidebar; open a thread                               |
| `gt gT`, `{ }`, `gg G` | Threads, prompts, top and bottom                                 |
| `Space` and wait       | Shows every other key: git, find, agent, hosts, tmux             |
| `C-a` and wait         | Shows the window and split keys                                  |

The panel on the right:

| Key                 | Does                                                    |
| ------------------- | ------------------------------------------------------- |
| `Ctrl+l`, `Ctrl+h`  | Open it or move into it; back to the chat               |
| `[`, `]`            | Previous and next tab, as in lazygit and lazysql        |
| `Cmd+Shift+[ ]`     | The same from anywhere, also while you type             |
| `i`, `Enter`        | Type in the terminal or web page of the open tab        |
| `q`                 | Close the panel                                         |
| `Space g d`         | Diff                                                    |
| `Space p`           | T3's browser, also the Browser button and `Cmd+Shift+J` |
| `Space i`           | Thread details                                          |
| `j`, `k`            | Next and previous line in the diff                      |
| `J`, `K`            | Scroll                                                  |
| `{`, `}`            | Previous and next change                                |
| `(`, `)`            | Previous and next file                                  |
| `o`, `Enter`, `h l` | Fold or unfold the file                                 |
| `zM`, `zR`          | Fold or unfold every file                               |
| `e`                 | Open the file in Neovim, with the cursor on that line   |

`Cmd+Shift+[ ]` switches threads while the panel is closed. `Cmd+1` to `Cmd+9` and `Ctrl+Tab` always do.

Subagents:

| Key                 | Does                                                        |
| ------------------- | ----------------------------------------------------------- |
| `Space a a`         | Their list                                                  |
| `j`, `k`, `gg`, `G` | Move in the list; `J` and `K` scroll                        |
| `Enter`             | Open one, to see what it is doing; `j` and `k` scroll there |
| `q`, `Backspace`    | Back to the list, on the same row                           |
| `h`, `l`            | Fold or unfold a workflow                                   |

Resizing works like tmux, on whatever has the focus. After the first press, repeat the letter alone:

| Key              | Does                                                        |
| ---------------- | ----------------------------------------------------------- |
| `C-a H`, `C-a L` | Move the divider left or right: sidebar, panel or tmux pane |
| `C-a J`, `C-a K` | Move it down or up: stacked Claudes or tmux panes           |
| `C-a =`          | Back to the normal sizes                                    |

You can also drag every divider with the mouse.

`Ctrl+h` opens a closed sidebar, and it closes again when you go back with `Ctrl+l`. In normal mode
`Esc` does not stop the agent; `Ctrl+c` does.

## The same session from iTerm2 or SSH

`tmux ls` lists the sessions as `t3-<project>-<thread>`. To look at one without moving the app's
window along: `tmux new-session -t <name> \; set-option destroy-unattached on`

Sessions keep running when you close a terminal or T3 Code. End one with `tmux kill-session -t <name>`.

## After T3 Code updates

On the Mac where you edit this branch, commit your changes, then:

```sh
gh repo sync Kaushik-Shahare/t3code   # or "Sync fork" on GitHub; without it the push is very slow
git fetch upstream main tag v<version from About T3 Code>
git rebase v<version>
git push --force-with-lease origin custom-ui v<version>
scripts/custom-ui/install.sh
```

On your other Macs:

```sh
git fetch origin --tags && git reset --hard origin/custom-ui && scripts/custom-ui/install.sh
```

## Where things are

- `apps/web/src/terminalFirst/` holds the feature. `vimKeymap.ts` has the keys,
  `terminalFirst.css` the colours, and `workspace.sh` the tmux side.
- `workspace.sh` is copied to `~/.cache/t3-workspace/` on each host you use. It changes only its own
  sessions, never your `tmux.conf` or Neovim config.
- `scripts/custom-ui/import-iterm-profile.py` reads the font from iTerm2 again.

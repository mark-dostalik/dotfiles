#!/bin/sh
# Claude Code status line:
# [vim mode · ]project (worktree|branch) · model [style] · ━━━─── NN% · $X.XX

# One jq call; fields are separated by the unit separator (\037) so values
# with spaces survive
IFS=$(printf '\037') read -r vim dir worktree model style pct cost <<EOF
$(jq -r '[
  .vim.mode // "",
  .workspace.current_dir // "",
  .workspace.git_worktree // "",
  .model.display_name // "",
  (.output_style.name // "" | if . == "default" then "" else . end),
  (.context_window.used_percentage // 0),
  (.cost.total_cost_usd // 0)
] | map(tostring) | join("\u001f")')
EOF

project=$(basename -- "$dir")
branch=$(git -C "$dir" branch --show-current 2>/dev/null)

filled=$(awk -v p="$pct" 'BEGIN { v = int(p / 10 + 0.5); if (v > 10) v = 10; if (v < 0) v = 0; print v }')
bar=""
i=0
while [ "$i" -lt 10 ]; do
  if [ "$i" -lt "$filled" ]; then bar="${bar}━"; else bar="${bar}─"; fi
  i=$((i + 1))
done

out=""
[ -n "$vim" ] && out="${vim} · "
out="${out}${project}"
if [ -n "$worktree" ]; then
  out="${out} (${worktree})"
elif [ -n "$branch" ]; then
  out="${out} (${branch})"
fi
out="${out} · ${model}"
[ -n "$style" ] && out="${out} [${style}]"
printf '%s · %s %.0f%% · $%.2f\n' "$out" "$bar" "$pct" "$cost"

# Release Process (`pigeon`)

Follow these steps and commands to release a new version of Pigeon (e.g. `2.1.8`).

## 1. Bump the Version

Update the version string (e.g. `2.1.7` -> `2.1.8`) in all five files:

1. `package.json` (`"version": "<VERSION>"`)
2. `src-tauri/tauri.conf.json` (`"version": "<VERSION>"`)
3. `src-tauri/Cargo.toml` (`version = "<VERSION>"`)
4. `src-tauri/Cargo.lock` (`[[package]] name = "pigeon"` -> `version = "<VERSION>"`)
5. `src/components/WhatsNewModal.tsx` (add release notes entry for `'<VERSION>'` and update `fallbackVersion` / fallback lookup)

## 2. Run Tests, Linter, and Build

```bash
npm test && npm run lint && npm run build
```

## 3. Commit, Tag, and Push

Pushing a `v*` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build macOS (universal), Windows, and Linux bundles + `latest.json` updater artifacts.

```bash
# Check modified files
git status -sb

# Stage all release changes
git add -A

# Commit
git commit -m "chore: release v<VERSION>"

# Create annotated or lightweight version tag
git tag v<VERSION>

# Push main branch and the new tag
git push origin main v<VERSION>
```

## 4. (Optional) Check GitHub Actions Release Status

```bash
# List recent Release workflow runs
curl -s "https://api.github.com/repos/kundanlcb/pigeon/actions/runs?per_page=5" | python3 -c "import sys, json; data = json.load(sys.stdin); print('\n'.join(f\"{r['id']} | {r['name']} | {r['head_branch']} | {r['status']} | {r['conclusion']} | {r['html_url']}\" for r in data.get('workflow_runs', [])))"

# Check uploaded assets on the GitHub Release
curl -s "https://api.github.com/repos/kundanlcb/pigeon/releases/tags/v<VERSION>" | python3 -c "import sys, json; r = json.load(sys.stdin); print('tag:', r.get('tag_name'), 'draft:', r.get('draft'), 'assets:', [a['name'] for a in r.get('assets', [])])"
```

# GitHub publishing guide

## 1. Create the GitHub repository

Create a new public repository, for example:

```text
homebridge-eos-sbm-app
```

Do not initialize it with a README if you will upload this prepared repository.

## 2. Replace placeholder URLs

In `package.json`, replace:

```text
P-Black
```

with your GitHub username or organization.

Example:

```json
"repository": {
  "type": "git",
  "url": "https://github.com/patrick/homebridge-eos-sbm-app.git"
}
```

## 3. Upload with Git on your Mac

Unzip the repository package, open Terminal in the folder, then run:

```bash
git init
git add .
git commit -m "Initial release v0.1.19"
git branch -M main
git remote add origin https://github.com/P-Black/homebridge-eos-sbm-app.git
git push -u origin main
```

## 4. Create a GitHub release

In GitHub:

```text
Releases → Draft a new release
```

Use:

```text
Tag: v0.1.19
Title: homebridge-eos-sbm-app v0.1.19
```

Suggested release text:

```markdown
## homebridge-eos-sbm-app v0.1.19

This release adds the final Apple Home layout structure:

- Sauna Finnisch, Bio Sauna, Lüftung, Licht and Sauna Alles Aus as separate switch accessories.
- Sauna Solltemperatur and Bio Sauna Luftfeuchte as separate regulator accessories.
- BIO humidity control with default target humidity of 40 %.
- Lüftung state indication during after-burner / Nachlauf mode.

Recommended config:

```json
"separateSwitchAccessories": true,
"separateRegulatorAccessories": true,
"forceHomeKitUpdates": true
```

After updating, remove old EOS/Sauna cached accessories in Homebridge and restart Homebridge.
```

Attach the generated `homebridge-eos-sbm-app-0.1.19.tgz` as a release asset if desired.

## 5. Optional npm publish

Login to npm:

```bash
npm login
```

Check the package:

```bash
npm pack --dry-run
```

Publish:

```bash
npm publish --access public
```

# Velt v1.2.1 — Biztonsági és stabilitási frissítés

## Változások fájlonként

- **`.github/workflows/build.yml`**
  - Eltávolítva az `UPDATE_TOKEN` beírása az `update-config.json`-ból (mostantól csak `{ "owner", "repo" }` kerül bele).
  - Hozzáadva a `dist/Velt-Setup.exe.sha256` generálása (`<hash>  Velt-Setup.exe`, kisbetűs hex) és feltöltése az artifactba és a GitHub Release-be.
  - Hozzáadva a `concurrency` csoport (`cancel-in-progress: false`) és a `gh release view` alapú release-ütközés ellenőrzés: ha a `v<version>` tag már létezik, `::warning::` figyelmeztetéssel átugorja a Publish lépést, miközben a build és az artifact feltöltés továbbra is lefut.
- **`updater-verify.js`** *(új modul)*
  - `verifyInstaller(setupPath, info, config, headers)`, `sha256File(filePath)`, `parseHash(text)`.
  - Lekéri a release-t a `/repos/{owner}/{repo}/releases/tags/{tag}` végpontról, megkeresi a `velt-setup.exe.sha256` assetet (kis-nagybetűtől függetlenül), letölti `Accept: application/octet-stream` fejléccel, és összeveti a letöltött telepítő SHA256-jával.
  - **Fail-closed:** hiányzó asset, hibás formátum, hálózati hiba vagy eltérő hash esetén hibát dob, a letöltött telepítő törlődik, és nem indul el.
- **`admin-helper.js`** *(új modul)*
  - `isAdmin()` (`net session` kilépési kód alapján) és `relaunchAsAdmin(app)` (PowerShell `Start-Process -Verb RunAs` UAC-emeléssel, csomagolt és fejlesztői módban is működik, 500 ms után bezárja a régi példányt).
- **`main.js`**
  - `loadUpdateConfig()` és `getGithubHeaders()` token nélkül működik (nyilvános repóhoz, nincs `Authorization` fejléc).
  - `downloadAndInstallUpdate()` a `shell.openPath(setupPath)` előtt meghívja a `verifyInstaller(...)` ellenőrzést (az MZ-fejléc és méretellenőrzés megmaradt).
  - Új IPC kezelők: `app-is-admin`, `app-relaunch-admin`.
  - `games-launch` és `games-open-folder` megerősítése: a renderer csak `id`-t küld, a main a saját `cachedGamesMap` / `custom-games.json` adataiból oldja fel a játékot, a `launchUri` pedig szigorú sémalistára (`steam:`, `com.epicgames.launcher:`, `uplay:`, `goggalaxy:`, `origin2:`, `battlenet:`) van szűrve.
- **`preload.js`**
  - Új bridge metódusok: `window.velt.isAdmin()`, `window.velt.relaunchAdmin()`.
  - `games.launch(id)` és `games.openFolder(id)` átírva azonosító-alapú hívásra.
- **`index.html`**
  - Hozzáadva a `Content-Security-Policy` meta tag közvetlenül a `charset` után.
  - Javítva a magyar elírás: `leállításhozáshoz` -> `leállításhoz`.
  - A kézzel beírt verziószövegek (`v1.1.1`, `v1.1.2`) semleges placeholderekre (`v--`, `--`) cserélve.
  - Nem admin futásnál megjelenő figyelmeztető sávok (`Újraindítás adminként` / `Restart as Admin`) a Quick Setup (Restore Point / SFC), Gaming & Privacy (Telemetria) és System & Temp (Prefetch) szekcióknál, EN/HU fordítással.
  - `games.launch(game.id)` és `games.openFolder(game.id)` frissítve.
- **`package.json`**
  - Verzió emelve `1.2.1`-re.
  - `build.files` kiegészítve az `updater-verify.js` és `admin-helper.js` fájlokkal.
  - Hozzáadva a `"patch": "node tools/patch-velt.js"` script.

## Telepítési lépések

1. Csomagold ki a `Velt_update_v1.2.1.zip` tartalmát a Velt repód gyökerébe, felülírva a meglévő fájlokat.
2. Lokális teszteléshez:
   ```bash
   npm install
   npm start
   ```
3. Commitold és pushold a `main` ágra — a GitHub Actions automatikusan lefordítja a `Velt-Setup.exe`-t és a `Velt-Setup.exe.sha256`-ot, majd publikálja a `v1.2.1` Release-t.

## Fontos biztonsági és működési megjegyzések

- **Korábbi token visszavonása (KRITIKUS):** A korábbi verziók (`<= 1.2.0`) az `UPDATE_TOKEN` secretet beleírták az `update-config.json`-ba és becsomagolták az `app.asar`-ba. A korábban kiadott GitHub tokent **azonnal vond vissza (Revoke)** a GitHub fiókod *Settings → Developer settings → Personal access tokens* menüjében, és töröld az `UPDATE_TOKEN` secretet a repó beállításaiból is!
- **Publikus repó szükséges:** Ez a tokenmentes frissítő csak **nyilvános (Public)** GitHub repóval működik; privát repóhoz nem használható.
- **Régi kliensek (`<= 1.2.0`):** A korábban telepített `<= 1.2.0` kliensek még nem végeznek SHA256 ellenőrzést, amikor a `v1.2.1`-re frissítenek; a fail-closed SHA256 védelem a `v1.2.1` telepítése után, minden további frissítésnél lép életbe.
- **Hiányzó `.sha256` asset:** Ha egy jövőbeli Release-ből hiányzik a `Velt-Setup.exe.sha256` fájl (vagy sérült/eltérő), az új frissítő szándékosan megszakítja a frissítést, törli a letöltött telepítőt, és hibaüzenetet jelenít meg.
- **Windows SmartScreen:** A telepítő nincs kódaláíró tanúsítvánnyal aláírva (`CSC_IDENTITY_AUTO_DISCOVERY: false`), ezért Windows-on az első indításkor SmartScreen-figyelmeztetés (*„A Windows megvédte a számítógépet” → További információ → Futtatás mindenképp*) jelenhet meg.

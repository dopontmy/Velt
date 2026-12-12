# Velt frissito csomag (v1.2.1)

## Mi van a zipben
- `.github/workflows/build.yml` - cserélendő. Nincs benne token; SHA256 fájlt készít; nem ír felül már kiadott verziót.
- `package.json` - cserélendő (v1.2.1, új fájlok a `files` listában, `npm run patch` script).
- `updater-verify.js`, `admin-helper.js` - új fájlok a gyökérbe.
- `tools/patch-velt.js` - a main.js / index.html / preload.js módosítása.

## Telepítés
1. Csomagold ki a zipet a projekt gyökerébe (felülírja a build.yml-t és a package.json-t).
2. `node tools/patch-velt.js` (vagy `npm run patch`) - minden módosított fájlról `.bak` mentés készül.
3. Nézd át a kiírt jelentést; ahol `[NEM TALALT]` van, ott az alábbi kézi javítás kell.
4. Tedd a GitHub repóban az `UPDATE_TOKEN` secretet törölhetővé: már nem használja semmi. Ha ez korábban kiadott buildben benne volt, a tokent **vond vissza / generálj újat**, mert a régi telepítők asar-jából kiolvasható.
5. Commit + push. Az új release-ben ott lesz a `Velt-Setup.exe.sha256` is.

## Fontos
- A repónak publikusnak kell lennie, vagy az appban a frissítés nem fog tudni token nélkül lekérdezni (privát repóhoz token kell, azt viszont nem szabad becsomagolni).
- A régi (1.2.0 és korábbi) telepítők nem ellenőriznek hash-t; az 1.2.1-től lesz védett a lánc.
- A SHA256 hiánya esetén a frissítés szándékosan megszakad (fail-closed).

## Kézi javítás, ha a patch nem talál mintát
main.js, a frissítés-telepítő függvényben, közvetlenül a `shell.openPath(setupPath)` előtt:

    await verifyInstaller(setupPath, requiredUpdateInfo, UPDATE_CONFIG, getGithubHeaders());

és a fájl elején:

    const { verifyInstaller } = require('./updater-verify');
    const { isAdmin, relaunchAsAdmin } = require('./admin-helper');

## Admin funkciók a felületen (opcionális)
A `window.velt.isAdmin()` és `window.velt.relaunchAdmin()` elérhető. A Prefetch/sfc/restore point
gombok előtt hívhatod: ha `!admin`, kínáld fel az "Újraindítás adminként" gombot.

## Amit nem módosítottam (a teljes main.js hiányában)
- `games-launch`: érdemes a main oldalon az ID alapján újra feloldani a játékot a renderer által küldött objektum helyett.

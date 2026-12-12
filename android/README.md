# Aplikacja na Androida (Google Play)

HEJ WISŁA GOOOL! w Google Play to **Trusted Web Activity (TWA)**: mała aplikacja, która otwiera
`https://gol.wislakrakow.com/` w Chrome na pełnym ekranie, bez paska adresu. Gra w aplikacji to ta sama
gra co na stronie: każdy push na `main` od razu zmienia ją też w aplikacji. Nowy plik `.aab` jest potrzebny
tylko przy zmianie samej nakładki (nazwa, ikona, kolory, orientacja, wersja Androida).

- Pakiet: `com.wislakrakow.gol` (nie da się zmienić)
- Konto: Google Play Console Klubu (Wisła Kraków)
- Projekt: wygenerowany przez [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) z `twa-manifest.json`
- Gra bez internetu: service worker gry (`src/pwa/`), paczka offline pobiera się przy pierwszym uruchomieniu

## Klucz do wgrywania (upload key)

`C:\Users\dariu\.hwg-android\upload.keystore` (alias `upload`) i hasło w
`C:\Users\dariu\.hwg-android\upload-keystore-password.txt`. **Poza repo.** Kopia obu plików powinna być
w bezpiecznym miejscu Klubu. Aplikację w sklepie podpisuje Google (Play App Signing), więc utracony klucz
do wgrywania da się wymienić przez Play Console, ale to trwa kilka dni.

## Digital Asset Links (bez paska adresu)

`public/assetlinks.json` → `https://gol.wislakrakow.com/.well-known/assetlinks.json` (nginx,
`deploy/vps/nginx-gol-wislakrakow.conf`). Muszą w nim być odciski SHA-256:

- klucza podpisywania aplikacji z Play Console (*Chronione przez Google Play → Podpisywanie aplikacji*, kolumna „Klucz klasyczny”; adres `…/app/<id>/keymanagement`): `BE:F6:A6:…:49:FE`,
- klucza do wgrywania (do testów `app-release-signed.apk` instalowanego poza sklepem).

## Nowa wersja aplikacji

Narzędzia: `C:\Users\dariu\.hwg-android\tools` (`npm i @bubblewrap/cli@1.28.1`), JDK 17 i Android SDK
w `C:\Users\dariu\AppData\Local\Android` (ścieżki w `~/.bubblewrap/config.json`).

```bash
cd android
# po zmianie twa-manifest.json: przebudowanie projektu (podbija appVersionCode / appVersionName)
/c/Users/dariu/.hwg-android/tools/node_modules/.bin/bubblewrap update
# budowanie: app-release-bundle.aab (do Google Play) i app-release-signed.apk (do testów)
export BUBBLEWRAP_KEYSTORE_PASSWORD="$(cat /c/Users/dariu/.hwg-android/upload-keystore-password.txt)"
export BUBBLEWRAP_KEY_PASSWORD="$BUBBLEWRAP_KEYSTORE_PASSWORD"
/c/Users/dariu/.hwg-android/tools/node_modules/.bin/bubblewrap build --skipPwaValidation
```

Każdy plik `.aab` wgrany do Google Play musi mieć wyższy `appVersionCode` niż poprzedni.

`enableSiteSettingsShortcut` w `twa-manifest.json` musi zostać `true`. Przy `false` (wersja 1.0.0)
aplikacja na Androidzie 17 zamyka się od razu po starcie: biblioteka androidbrowserhelper przy każdym
uruchomieniu włącza albo wyłącza ekran `ManageDataLauncherActivity`, a bez niego w manifeście system
rzuca `IllegalArgumentException: Component class … does not exist`.

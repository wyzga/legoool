# Aplikacja na iPhone'a i iPada (App Store)

HEJ WISŁA GOOOL! na iOS to **mała natywna aplikacja z WKWebView**, która otwiera `https://gol.wislakrakow.com/`
na pełnym ekranie, w poziomie, bez pasków Safari. Gra w aplikacji to ta sama gra co na stronie, jak na
Androidzie (`android/`) i Steam Decku (`steamdeck/`): każdy push na `main` od razu zmienia ją też w aplikacji,
a mecz online zawsze gra tą samą wersją co serwer. Nowy build jest potrzebny tylko przy zmianie samej nakładki
(ten katalog).

- Pakiet (Bundle ID): `com.wislakrakow.gol`, ten sam co na Androidzie
- Konto: Apple Developer Program Klubu (Wisła Kraków), App Store Connect
- Projekt: `project.yml` dla [XcodeGen](https://github.com/yonaskolb/XcodeGen). `sh ios/prepare.sh` robi z niego
  `ios/HejWislaGol.xcodeproj` (nie ma go w repo) i ikonę 1024 px
- Budowanie: [Codemagic](https://codemagic.io) (Mac w chmurze), `codemagic.yaml` w katalogu głównym repo.
  Na Windowsie nie da się zbudować aplikacji na iOS

## Co robi nakładka (`HejWislaGol/`)

- `GameViewController.swift`: WKWebView na całym ekranie, pasek stanu i pasek Home schowane, gesty od krawędzi
  ekranu najpierw trafiają do gry, dźwięk bez czekania na dotknięcie, ekran nie gaśnie, gdy aplikacja jest
  otwarta (`SceneDelegate.swift`)
- **Gra bez internetu:** domena jest w `WKAppBoundDomains` (Info.plist). Tylko wtedy WKWebView uruchamia
  service worker gry, więc paczka offline (`src/pwa/pwa.js`) działa jak w aplikacji na Androida. Pierwsze
  uruchomienie bez sieci pokazuje ekran „Brak internetu” (`OfflineView.swift`), który sam wchodzi do gry, gdy
  połączenie wróci
- **Gra rozpoznaje aplikację** po `HWGiOS/<wersja>` w user agencie (`isIosShell` w `src/pwa/pwa.js`):
  traktuje ją jak zainstalowaną (paczka offline, bez przycisku „Zainstaluj grę” i bez podpowiedzi „Dodaj do
  ekranu początkowego”), a w statystykach liczy jako Safari na iOS
- Linki poza grę (`target=_blank`, `mailto:`, inne strony) otwierają się w Safari lub w Poczcie
- `window.confirm` / `alert` / `prompt` gry pokazują się jako okna iOS (bez tego WKWebView je pomija,
  a `confirm` zawsze zwraca „nie”)
- Gdy iOS zamknie stronę z braku pamięci (ciężka scena WebGL w tle), aplikacja wczytuje grę od nowa

## Pierwsze wydanie: raz

1. **Identyfikator aplikacji**: developer.apple.com → Certificates, Identifiers & Profiles → Identifiers → `+`
   → App IDs → App, Bundle ID *Explicit* `com.wislakrakow.gol`, bez dodatkowych funkcji (Capabilities).
2. **Aplikacja w App Store Connect**: Aplikacje → `+` → Nowa aplikacja: iOS, nazwa „HEJ WISŁA GOOOL!”,
   język główny polski, Bundle ID `com.wislakrakow.gol`, SKU np. `hwg-ios`. Z *Informacje o aplikacji* przepisz
   **Apple ID** (liczbę) do `APP_STORE_APPLE_ID` w `codemagic.yaml`.
3. **Klucz API**: App Store Connect → Użytkownicy i dostęp → Integracje → App Store Connect API → klucz
   zespołu z rolą *App Manager*. Plik `.p8` da się pobrać tylko raz: zachowaj go razem z Key ID i Issuer ID
   w bezpiecznym miejscu Klubu, **poza repo**.
4. **Codemagic**: konto (zespół) Klubu, dodaj repozytorium z GitHuba. Team settings → Integrations →
   Developer Portal → dodaj klucz z punktu 3 pod nazwą **`HWG App Store Connect`** (tak jak w
   `codemagic.yaml`). Team settings → Code signing identities → iOS certificates → *Generate certificate*
   (Apple Distribution) i zapisz hasło. Potem na developer.apple.com → Profiles → `+` → Distribution →
   *App Store Connect* → App ID `com.wislakrakow.gol` → ten certyfikat → nazwa np. `HWG App Store`. Na koniec
   w Codemagic → Code signing identities → iOS provisioning profiles → *Fetch profiles* → wybierz go
   (Codemagic sam profilu nie tworzy).
5. **Build**: Codemagic → aplikacja → *Start new build* → workflow **iOS → TestFlight**, gałąź `main`.
   Trwa ok. 10 min. Build sam trafia do TestFlight (numer builda Codemagic ustawia sam, o 1 wyżej od
   ostatniego).
6. **Test**: App Store Connect → TestFlight → testerzy wewnętrzni (konta z zespołu Klubu) → aplikacja
   TestFlight na iPhonie. Sprawdź: pełny ekran bez pasków, dźwięk, mecz, mecz online, pobranie paczki
   offline i start w trybie samolotowym, link do licencji w zasadach (ma otworzyć Safari).
7. **Karta w App Store** (App Store Connect → wersja 1.0):
   - zrzuty ekranu: iPhone 6,9" **2868 × 1320** (poziomo) oraz iPad 13" **2752 × 2064**, bo aplikacja działa
     też na iPadzie; zrzuty z Google Play (`design/google-play/`) mają inny format, trzeba je zrobić od nowa
   - opis, słowa kluczowe, adres wsparcia; teksty PL/EN można wziąć z `design/google-play/karta-sklepu.md`
   - polityka prywatności: `https://gol.wislakrakow.com/prywatnosc`
   - *Prywatność aplikacji*: gra wysyła anonimowe statystyki (rodzaj urządzenia, system, język, rozpoczęte
     i skończone mecze, losowy identyfikator wizyty; `src/net/presence.js`), bez konta i bez śledzenia
     między aplikacjami. Zaznacza się to jako dane o użyciu, **niepowiązane z tożsamością**, bez śledzenia.
     Mecz online wysyła też wpisaną nazwę gracza
   - ocena wieku: ankieta (gra sportowa, bez przemocy, bez zakupów)
   - kategoria: Gry → Sportowe
   - uwagi dla recenzenta: gra 3D, mecz z komputerem działa bez konta i bez internetu po pierwszym
     uruchomieniu, tryb online bez logowania
8. Wyślij do przeglądu. Po wydaniu wstaw link do App Store w znaczku App Store na stronie `about.html`
   (`data-store="ios"`, teraz bez `href`).

## Ryzyko przy przeglądzie

Apple czasem odrzuca aplikacje, które są tylko stroną w ramce (zasada 4.2, *Minimum Functionality*). Tę
bronią: pełna gra 3D z dotykowym sterowaniem, gra bez internetu po pierwszym uruchomieniu, pełny ekran bez
żadnych elementów przeglądarki, brak linków do innych sklepów w grze. Jeśli mimo to przyjdzie odrzucenie,
w odpowiedzi warto to opisać. Drugie wyjście to wożenie plików gry w aplikacji, ale wtedy każda zmiana gry
wymaga nowego builda i przeglądu, a stara aplikacja nie zagra online z nowym serwerem.

## Nowa wersja nakładki

Tylko przy zmianie czegoś w `ios/` (kod Swift, Info.plist, ikona, nazwa): podbij `MARKETING_VERSION`
w `project.yml`, zbuduj w Codemagic, przetestuj w TestFlight i wyślij nową wersję do przeglądu. Zmiany samej
gry nie potrzebują nowego builda.

**Ikona:** bez pliku `ios/icon-1024.png` `prepare.sh` powiększa `public/assets/brand/icon-512.png` do 1024 px
(trochę miękka). Ostrzejsza ikona: wrzuć `ios/icon-1024.png` (1024 × 1024 PNG, **bez przezroczystości**).

## Na Macu, bez Codemagic

```bash
sh ios/prepare.sh                       # Xcode project + icon (installs XcodeGen with Homebrew if missing)
open ios/HejWislaGol.xcodeproj
```

W Xcode: target HejWislaGol → Signing & Capabilities → Team Klubu. Uruchomienie na podłączonym iPhonie:
▶︎. Wydanie: Product → Archive → Distribute App → App Store Connect. W buildzie *Debug* stronę gry można
podglądać z Safari na Macu (Programowanie → iPhone).

# Aplikacja na Steam Decka (i Linuksa)

HEJ WISŁA GOOOL! na Steam Decku to **mała aplikacja Electron** (`HejWislaGol.AppImage`), która otwiera
`https://gol.wislakrakow.com/` na pełnym ekranie, bez paska przeglądarki. Gra w aplikacji to ta sama gra co
na stronie, tak jak w aplikacji na Androida (`android/`).

- **Aktualizacje same:** każdy push na `main` po deployu trafia też na Decka. Przy starcie aplikacja sprawdza
  nową wersję. Jeśli ją znajdzie, zanim gracz minie białą gwiazdę i intro, wczytuje ją od razu, a jeśli
  później, to przy następnym wejściu do menu (nigdy w trakcie meczu). Robi to service worker gry
  (`src/pwa/pwa.js`, `isDesktopShell`), a ekran startowy (`src/ui/startScreen.js`) sam klika
  „Nowa wersja – odśwież”.
- **Bez internetu:** przy pierwszym uruchomieniu pobiera się paczka offline (ok. 40 MB). Potem gra
  startuje i działa bez sieci (poza grą online). Pierwsze uruchomienie bez internetu pokazuje ekran
  „Brak internetu” (`offline.html`), który sam wchodzi do gry, gdy pojawi się połączenie.
- **Nowy `.AppImage`** jest potrzebny tylko przy zmianie samej nakładki (`main.cjs`, `preload.cjs`,
  `offline.html`, ikona, wersja Electrona, np. raz na kilka miesięcy dla poprawek bezpieczeństwa).

Gra rozpoznaje aplikację po `HWGDesktop/<wersja>` w user agencie. Wtedy:

- traktuje ją jak zainstalowaną (paczka offline, bez przycisku „Zainstaluj grę”);
- dźwięk startuje bez kliknięcia, bo przycisk na padzie nie jest dla przeglądarki „gestem”;
- ekran nie gaśnie w trakcie gry;
- gra domyślnie mówi po polsku, nawet na Decku ustawionym po angielsku (`preload.cjs`; wybór PL / EN
  w menu jest zapamiętywany);
- linki spoza gry otwierają się w zwykłej przeglądarce.

## Budowanie

```bash
cd steamdeck
npm install
npm run build          # → steamdeck/dist/HejWislaGol.AppImage (x86_64, ok. 120 MB)
```

Nazwa pliku jest stała, bez numeru wersji, więc skrót w Steamie działa po podmianie pliku na nowszy.
Przy zmianie nakładki podbij `version` w `steamdeck/package.json`.

Test na komputerze, z lokalną wersją gry zamiast produkcji:

```bash
npm run build && npx vite preview --port 4173      # w katalogu głównym repo
cd steamdeck && HWG_URL=http://127.0.0.1:4173/ HWG_DEBUG=1 npm start
```

`HWG_DEBUG=1` włącza narzędzia deweloperskie (Ctrl+Shift+I). Klawisze: F11 przełącza pełny ekran,
F5 lub Ctrl+R przeładowuje grę. Na serwerze jako root Electron wymaga `--no-sandbox`. Na Decku nie,
bo działa tam jako użytkownik `deck`.

## Pobieranie

**https://gol.wislakrakow.com/steamdeck/HejWislaGol.AppImage**

Plik nie jest w repo ani w deployu gry. Wgrywa się go ręcznie na serwer (VPS z gol.wislakrakow.com) po
zbudowaniu nowej nakładki:

```bash
install -m 644 steamdeck/dist/HejWislaGol.AppImage /var/www/web.wyzga.com/steamdeck/HejWislaGol.AppImage
```

Reguła w nginx: `location = /steamdeck/HejWislaGol.AppImage` w `deploy/vps/nginx-gol-wislakrakow.conf`.

## Instalacja na Steam Decku

1. Przełącz Decka w **tryb pulpitu** (przytrzymaj zasilanie → *Przełącz na pulpit*).
2. Pobierz `HejWislaGol.AppImage` w przeglądarce na Decku (link wyżej) i przenieś go do
   `/home/deck/Applications/`. Kliknij plik prawym przyciskiem → *Właściwości → Uprawnienia → Wykonywalny*.
3. Otwórz Steam (na pulpicie) → *Dodaj grę → Dodaj grę spoza Steam → Przeglądaj…* → wybierz plik
   (typ pliku: *Wszystkie pliki*).
4. Prawy przycisk na nowej pozycji → *Właściwości*: nazwa **HEJ WISŁA GOOOL!**. W *Kontrolerze*
   ustaw układ **Gamepad**, żeby gra dostawała zwykłego pada, a nie emulację myszy.
5. Opcjonalnie dodaj ikonę, okładki, tło i logo w bibliotece. Paczka grafik:
   **https://gol.wislakrakow.com/hejwislagoool/steamdeck/HejWislaGol-grafiki-Steam.zip** (przycisk „Pobierz
   grafiki” w oknie Steam Decka na stronie „O grze”). W środku jest `CZYTAJ.txt` z opisem, który plik gdzie
   ustawić.
6. Wróć do **Trybu gry**. Gra jest w bibliotece pod *Spoza Steama*. Wyjście: przycisk Steam → *Zakończ grę*.

## Grafiki do biblioteki Steama

**Obecna paczka (23.12.2026) nie pochodzi z tego skryptu:** ma nowe grafiki z gwiazdą i trzema piłkarzami
(źródła w `design/promo/`, poza repo). `render.mjs` robi stary wygląd i nadpisałby zip.

`steamdeck/art/art.html` to kompozycje (okładka 600×900, szeroka okładka 920×430, tło 1920×620, logo
1280×727) z figurką Rodado z gry, a `steamdeck/art/render.mjs` robi z nich PNG i pakuje je razem z ikoną
(`build/icon.png`) i `CZYTAJ.txt` do `public/steamdeck/HejWislaGol-grafiki-Steam.zip`. Zip jest w repo
i idzie na serwer z deployem gry. Pliki PNG zostają w `steamdeck/art/out/` (poza repo).

```bash
npm run dev -- --port 5199                 # w katalogu głównym repo
node steamdeck/art/render.mjs              # Chrome + Node 22 lub nowszy, bez dodatkowych paczek
```

Jeśli aplikacja w ogóle się nie uruchamia (komunikat o „SUID sandbox”), dopisz w *Opcjach uruchamiania*
`--no-sandbox`. Gra działa wtedy bez dodatkowej izolacji procesu, ale wczytuje wyłącznie
`gol.wislakrakow.com`.

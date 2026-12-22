// The texts of "Prywatność, zasady i licencje" (src/ui/legalPanel.js): the privacy policy, the terms of
// service (regulamin, art. 8 of the Polish e-services act), licences and audio credits.
// Polish is the binding version; English is a translation (it says so). Static, trusted markup.
//
// Facts behind the policy (keep them in step with the code):
//   nginx access / error logs              deploy/vps/nginx-gol-wislakrakow.conf (logrotate on the VPS: 14 days)
//   hosting                                the VPS is in Poland
//   device id + quick-match record, 90 d   server/reputation.js (KEEP_MS), id in localStorage 'hwg-online-dev'
//   address + quit times, 24 h             server/reputation.js (noteQuit, _prune: DAY_MS)
//   connection limits per address          server/index.js (connPerIp, joinFails), memory only
//   nick, memory; quick match: with the    server/index.js (ws._name), src/ui/onlineScreen.js ('r22_online_nick');
//     device id (ranking list, records)    server/statsBook.js (players, pruned with reputation.js; rec.*.who)
//   presence beats, 90 s, memory only      server/presence.js; totals only in server/history.js, server/statsBook.js
//   page info / events / place, totals     src/net/presence.js, server/statsBook.js (DAYS_KEPT 60), server/geo.js
//     (the IP is looked up locally, never kept; localStorage 'hwg-last-visit' = the day only)
//   quick-match cooldowns                  server/reputation.js (STRIKE_COOLDOWN_MS, IP_STEPS)
//   forfeit after a dropped line           server/room.js (RECONNECT_GRACE_MS = 40 s)
//   nothing from third-party servers       the font is in public/assets/fonts (no Google Fonts)
import { LANG } from '../i18n.js';

/** The club's e-mail for privacy and complaints; empty = the postal address only. */
export const LEGAL_EMAIL = 'gol@wislakrakow.com';
export const LEGAL_VERSION_DATE = { pl: '10 grudnia 2026 r.', en: '10 December 2026' };

const ADMIN_PL = 'Wisła Kraków Spółka Akcyjna z siedzibą w Krakowie, ul. Reymonta 22, 30-059 Kraków';
const ADMIN_EN = 'Wisła Kraków Spółka Akcyjna (a joint-stock company), ul. Reymonta 22, 30-059 Kraków, Poland';

const mail = () => (LEGAL_EMAIL ? `<a href="mailto:${LEGAL_EMAIL}">${LEGAL_EMAIL}</a>` : '');
const contactPl = () =>
  LEGAL_EMAIL
    ? `pisemnie na adres siedziby Klubu albo e-mailem: ${mail()}`
    : 'pisemnie na adres siedziby Klubu (z dopiskiem „HEJ WISŁA GOOOL!”)';
const contactEn = () =>
  LEGAL_EMAIL
    ? `in writing to the Club's registered address or by e-mail: ${mail()}`
    : 'in writing to the Club\'s registered address (marked "HEJ WISŁA GOOOL!")';

// ---------------------------------------------------------------------------------------------------------
const PRIVACY_PL = () => `
  <p class="lg-lead">Gra nie ma kont, plików cookie, analityki ani reklam. Na serwer trafia tylko to, czego wymaga działanie strony i gry online.</p>

  <h3>1. Kto odpowiada za Twoje dane</h3>
  <p>Administratorem danych osobowych w grze HEJ WISŁA GOOOL! (dalej: Gra) jest ${ADMIN_PL} (dalej: Klub). W sprawach danych osobowych możesz kontaktować się z Klubem ${contactPl()}.</p>

  <h3>2. Jakie dane, po co i jak długo</h3>
  <h4>a) Otwarcie strony</h4>
  <p>Serwer zapisuje w dzienniku (logach): adres IP, datę i godzinę, adres pobranego pliku, informację o przeglądarce i systemie oraz adres strony, z której przychodzisz.</p>
  <ul>
    <li><b>Cel:</b> działanie i bezpieczeństwo serwera, wykrywanie awarii i ataków.</li>
    <li><b>Podstawa:</b> prawnie uzasadniony interes Klubu (art. 6 ust. 1 lit. f RODO).</li>
    <li><b>Jak długo:</b> do 14 dni, potem logi są usuwane.</li>
  </ul>

  <h4>b) Gra online</h4>
  <p><b>Nick</b> wpisujesz sam i widzi go rywal. Serwer trzyma go w pamięci na czas połączenia. Po szybkim meczu zapisuje go przy identyfikatorze urządzenia (pkt c), razem z bilansem i kilkoma wynikami szybkich meczów (wynik, nick rywala, data). Zakładka Ranking w grze online i publiczna strona stanu serwera mogą pokazać nick na liście najlepszych graczy razem z tymi wynikami (także jako nick rywala w wynikach innego gracza) i przy rekordach (np. najwyższa wygrana online). Nick przy rekordzie zostaje, dopóki ktoś rekordu nie pobije; zapisany przy identyfikatorze znika razem z nim. Nie wpisuj w nicku imienia i nazwiska ani innych swoich danych.</p>
  <p><b>Strefa lokalu</b> (gra otwarta linkiem z kodu QR w lokalu, np. R22): na czas wieczoru serwer zapisuje przy identyfikatorze urządzenia nick, wyniki meczów w Strefie, tabelę i puchar. Osoby w tej samej Strefie widzą Twój nick, czy grasz, wyniki i miejsce w tabeli; obsługa lokalu widzi też Twój czteroznakowy kod do odbioru nagrody. Nick, wyniki, tabela i puchar, a także mecze pucharowe na żywo mogą być pokazywane na dużym ekranie w lokalu (kod do nagrody nie). Dane wieczoru zastępuje następny wieczór w Strefie.</p>
  <p><b>Adres IP połączenia</b> serwer trzyma w pamięci na czas połączenia, żeby ograniczyć liczbę połączeń z jednego adresu i chronić Grę przed nadużyciami.</p>
  <ul>
    <li><b>Podstawa:</b> świadczenie usługi gry online według Regulaminu (art. 6 ust. 1 lit. b RODO) i bezpieczeństwo Gry (art. 6 ust. 1 lit. f RODO).</li>
  </ul>

  <h4>c) Uczciwa gra w szybkim meczu</h4>
  <p>Przy pierwszej grze online przeglądarka dostaje losowy identyfikator urządzenia, podpisany przez serwer. Serwer zapisuje przy nim liczbę dokończonych i porzuconych szybkich meczów, ostrzeżenia, blokady czasowe, ranking z szybkich meczów (punkty i liczbę meczów rankingowych) i datę ostatniej gry. Rodzaj kontrolera (klawiatura, pad, telefon) gra wysyła przy szukaniu rywala; serwer nie zapisuje go na stałe, a rywal widzi go w pokoju razem z Twoim rankingiem.</p>
  <p>Gdy wyjdziesz z szybkiego meczu przed końcem, serwer zapisuje też godzinę wyjścia przy adresie IP (w sieci IPv6 przy jego pierwszej połowie, tzw. prefiksie /64). Dzięki temu blokada działa także po wyczyszczeniu danych przeglądarki.</p>
  <ul>
    <li><b>Cel:</b> uczciwa gra. Kto porzuca mecze, czeka chwilę na kolejny szybki mecz (§4 Regulaminu), a szybki mecz dobiera rywala o podobnym poziomie i na podobnym kontrolerze.</li>
    <li><b>Podstawa:</b> prawnie uzasadniony interes Klubu (art. 6 ust. 1 lit. f RODO).</li>
    <li><b>Jak długo:</b> identyfikator i statystyki: 90 dni od ostatniej gry online; godziny wyjść przy adresie IP: 24 godziny.</li>
    <li>Mecze w pokojach prywatnych (na kod od znajomego) nie są liczone.</li>
  </ul>

  <h4>d) Licznik graczy i statystyki</h4>
  <p>Otwarta strona co 40 sekund wysyła na serwer losowy numer, tworzony od nowa przy każdym otwarciu strony, nazwę ekranu (np. menu, mecz) i rodzaj kontrolera, a w grze online także ping. Po otwarciu wysyła raz rodzaj urządzenia (telefon, tablet, komputer), system, przeglądarkę, język przeglądarki i to, czy to pierwsza wizyta dziś lub w ogóle (gra pamięta w przeglądarce tylko dzień ostatniej wizyty). Po meczu z komputerem, w Twierdzy lub we dwóch wysyła wynik, a po treningu liczbę punktów.</p>
  <p>Przy pierwszej wizycie danego dnia serwer sprawdza we własnej bazie (DB-IP, bez łączenia się z nikim), z jakiego kraju, województwa i miasta pochodzi Twój adres IP. Adresu nie zapisuje ani nigdzie nie wysyła; dodaje tylko jedną wizytę do licznika tego miejsca. Dla sieci komórkowych miasto bywa niedokładne.</p>
  <p>Losowy numer serwer trzyma w pamięci do 30 minut od ostatniego sygnału (żeby policzyć długość wizyty). Zapisuje wyłącznie łączne liczby z każdego dnia (przez 60 dni) i rekordy, które pokazuje publiczna strona stanu serwera. Tych danych nie łączymy z Tobą.</p>
  <ul>
    <li><b>Cel:</b> wiedzieć, ile osób gra, kiedy, skąd i na czym, żeby rozwijać Grę i dobrać serwer.</li>
    <li><b>Podstawa:</b> prawnie uzasadniony interes Klubu (art. 6 ust. 1 lit. f RODO).</li>
  </ul>

  <h4>e) Telefon jako pad</h4>
  <p>Serwer przekazuje ruchy z telefonu do gry na komputerze. Niczego z tego nie zapisuje.</p>

  <h3>3. Dane na Twoim urządzeniu</h3>
  <p>Gra zapisuje w pamięci przeglądarki (localStorage i sessionStorage, nie w plikach cookie): wybrany język, nick, ustawienia grafiki i pełnego ekranu, informację o pokazanych już podpowiedziach i pominiętym wstępie, postęp w Twierdzy Reymonta, zapisane powtórki, kod parowania telefonu i identyfikator urządzenia do gry online.</p>
  <p>Wszystko to służy tylko funkcjom, z których korzystasz, dlatego Gra nie prosi o zgodę (art. 399 ust. 3 ustawy Prawo komunikacji elektronicznej). Poza identyfikatorem urządzenia (pkt 2c) te dane nie opuszczają Twojego urządzenia.</p>
  <p>Możesz je usunąć w ustawieniach przeglądarki (wyczyść dane witryny). Stracisz wtedy m.in. postęp w Twierdzy i powtórki. Zainstalowana Gra przechowuje też pliki gry w pamięci podręcznej przeglądarki, żeby uruchamiała się szybciej.</p>

  <h3>4. Komu przekazujemy dane</h3>
  <p>Dane przechowuje firma hostingowa, na której serwerze działa Gra, wyłącznie na polecenie Klubu. Klub nie sprzedaje danych i nie przekazuje ich do celów marketingowych. Czcionki, grafiki i dźwięki Gra pobiera z własnego serwera, bez udziału innych firm. Serwer Gry znajduje się w Polsce; dane nie są przekazywane poza Europejski Obszar Gospodarczy.</p>

  <h3>5. Automatyczne blokady</h3>
  <p>Blokady szybkiego meczu (od 2 minut do 1 godziny po kolejnych porzuconych meczach) nakłada automatycznie serwer. Dotyczą tylko szybkiego meczu i nie wywołują skutków prawnych ani innych istotnych skutków: zawsze możesz grać z komputerem i w pokojach prywatnych. Gra nie profiluje Cię w żadnym innym celu.</p>

  <h3>6. Twoje prawa</h3>
  <p>Masz prawo do dostępu do swoich danych, ich sprostowania, usunięcia, ograniczenia przetwarzania i przeniesienia, a także prawo sprzeciwu wobec przetwarzania opartego na prawnie uzasadnionym interesie Klubu. Ponieważ Gra nie ma kont, do odnalezienia Twoich danych Klub może potrzebować identyfikatora urządzenia albo adresu IP.</p>
  <p>Możesz też złożyć skargę do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa).</p>
  <p>Podanie danych jest dobrowolne, ale bez połączenia z serwerem nie da się otworzyć Gry ani grać online.</p>

  <h3>7. Zmiany</h3>
  <p>Aktualna wersja polityki jest zawsze w menu Gry (Prywatność, zasady i licencje). Wersja z ${LEGAL_VERSION_DATE.pl}</p>`;

const PRIVACY_EN = () => `
  <p class="lg-note">This is a translation; the Polish version is binding.</p>
  <p class="lg-lead">The game has no accounts, cookies, analytics or ads. The server receives only what the site and online play need to work.</p>

  <h3>1. Who is responsible for your data</h3>
  <p>The controller of personal data in HEJ WISŁA GOOOL! (the Game) is ${ADMIN_EN} (the Club). You can contact the Club about personal data ${contactEn()}.</p>

  <h3>2. What data, why and for how long</h3>
  <h4>a) Opening the site</h4>
  <p>The server keeps a log of: your IP address, the date and time, the file requested, your browser and system, and the page you came from.</p>
  <ul>
    <li><b>Purpose:</b> running and securing the server, finding faults and attacks.</li>
    <li><b>Legal basis:</b> the Club's legitimate interest (Art. 6(1)(f) GDPR).</li>
    <li><b>How long:</b> up to 14 days, then the logs are deleted.</li>
  </ul>

  <h4>b) Online play</h4>
  <p>You type your <b>nickname</b> yourself and your opponent sees it. The server keeps it in memory while you are connected. After a quick match it is stored with your device ID (point c), together with your record and a few quick-match results (score, opponent's nickname, date). The Ranking tab in online play and the public server status page may show the nickname on the list of top-rated players with those results (also as the opponent in another player's results) and next to records (e.g. the biggest online win). A nickname next to a record stays until someone beats the record; the one stored with the device ID goes with it. Do not put your name or other personal details in it.</p>
  <p><b>A venue's Zone</b> (the game opened from a QR code link at a venue, e.g. R22): for the evening the server stores, with the device ID, your nickname, your Zone match results, the table and the cup. People in the same Zone see your nickname, whether you are playing, your results and your place in the table; the venue's staff also see your four-character prize code. Your nickname, results, the table and the cup, as well as the cup matches live, may be shown on a big screen at the venue (the prize code is not). The next evening in the Zone replaces the evening's data.</p>
  <p>The server keeps the <b>IP address of the connection</b> in memory while you are connected, to limit connections per address and protect the Game from abuse.</p>
  <ul>
    <li><b>Legal basis:</b> providing online play under the Terms (Art. 6(1)(b) GDPR) and the Game's security (Art. 6(1)(f) GDPR).</li>
  </ul>

  <h4>c) Fair play in quick matches</h4>
  <p>When you first play online, your browser gets a random device ID signed by the server. With it the server stores how many quick matches you finished and left, warnings, time-outs, your quick-match rating (points and the number of rated matches) and the date you last played. The game sends the kind of controller (keyboard, pad, phone) when looking for a rival; the server does not keep it, and the rival sees it in the room together with your rating.</p>
  <p>If you leave a quick match before the end, the server also stores the time you left against your IP address (on IPv6, against its first half, the /64 prefix), so a time-out still applies after you clear your browser data.</p>
  <ul>
    <li><b>Purpose:</b> fair play: players who leave matches wait a little before the next quick match (§4 of the Terms), and a quick match pairs you with a rival of a similar level on a similar controller.</li>
    <li><b>Legal basis:</b> the Club's legitimate interest (Art. 6(1)(f) GDPR).</li>
    <li><b>How long:</b> the device ID and its record: 90 days after you last played online; leave times against an IP address: 24 hours.</li>
    <li>Matches in private rooms (a code from a friend) are not counted.</li>
  </ul>

  <h4>d) Player count and statistics</h4>
  <p>Every 40 seconds an open page sends the server a random number, made anew each time the page opens, the name of the screen (e.g. menu, match) and the kind of controller, and online also the ping. Once after opening it sends the kind of device (phone, tablet, computer), the system, the browser, the browser's language and whether this is the first visit today or ever (the Game remembers only the day of the last visit in your browser). After a match against the computer, in Twierdza or for two players it sends the score, and after training the points.</p>
  <p>On the first visit of a day the server looks up in its own database (DB-IP, without contacting anyone) which country, voivodeship and town your IP address belongs to. It does not store the address or send it anywhere; it only adds one visit to that place's counter. On mobile networks the town is often inaccurate.</p>
  <p>The server keeps the random number in memory for up to 30 minutes after the last signal (to measure how long a visit lasts). It stores nothing but daily totals (for 60 days) and the records shown on the public server status page. This data is never linked to you.</p>
  <ul>
    <li><b>Purpose:</b> knowing how many people play, when, where from and on what, to develop the Game and size the server.</li>
    <li><b>Legal basis:</b> the Club's legitimate interest (Art. 6(1)(f) GDPR).</li>
  </ul>

  <h4>e) Phone as a controller</h4>
  <p>The server passes your phone's input on to the game on your computer and stores none of it.</p>

  <h3>3. Data on your device</h3>
  <p>The Game saves in your browser's storage (localStorage and sessionStorage, not cookies): your language, nickname, graphics and full-screen settings, which tips you have seen and whether you skipped the intro, your Twierdza Reymonta progress, saved replays, the phone pairing code and the device ID for online play.</p>
  <p>All of it serves only features you use, so the Game does not ask for consent (Art. 399(3) of the Polish Electronic Communications Law). Apart from the device ID (2c), none of it leaves your device.</p>
  <p>You can delete it in your browser settings (clear site data); you will lose your Twierdza progress and replays. An installed Game also keeps the game files in the browser cache so it starts faster.</p>

  <h3>4. Who receives data</h3>
  <p>The data is stored by the hosting company whose server runs the Game, only on the Club's instructions. The Club does not sell data or share it for marketing. Fonts, graphics and sounds come from the Game's own server, not from other companies. The Game's server is in Poland; data is not transferred outside the European Economic Area.</p>

  <h3>5. Automatic time-outs</h3>
  <p>Quick-match time-outs (from 2 minutes to 1 hour after repeated left matches) are applied automatically by the server. They affect quick matches only and have no legal or similarly significant effect: you can always play the computer or in private rooms. The Game does not profile you for any other purpose.</p>

  <h3>6. Your rights</h3>
  <p>You have the right to access, correct, delete and port your data, to restrict its processing, and to object to processing based on the Club's legitimate interest. As the Game has no accounts, the Club may need your device ID or IP address to find your data.</p>
  <p>You can also lodge a complaint with the Polish data protection authority, Prezes Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa).</p>
  <p>Providing data is voluntary, but the Game cannot open or be played online without a connection to the server.</p>

  <h3>7. Changes</h3>
  <p>The current version of this policy is always in the Game's menu (Privacy, terms and licences). Version of ${LEGAL_VERSION_DATE.en}.</p>`;

// ---------------------------------------------------------------------------------------------------------
const TERMS_PL = () => `
  <h3>§1. Postanowienia ogólne</h3>
  <ol>
    <li>Regulamin określa zasady korzystania z gry HEJ WISŁA GOOOL! (dalej: Gra), dostępnej w przeglądarce internetowej pod adresem gol.wislakrakow.com i pod innymi adresami, pod którymi Klub ją udostępnia.</li>
    <li>Usługodawcą jest ${ADMIN_PL} (dalej: Klub).</li>
    <li>To regulamin w rozumieniu art. 8 ustawy z 18 lipca 2002 r. o świadczeniu usług drogą elektroniczną. Jest dostępny bezpłatnie w menu Gry, gdzie można go przeczytać, wydrukować i zapisać.</li>
  </ol>

  <h3>§2. Usługi</h3>
  <ol>
    <li>Klub udostępnia bezpłatnie: grę z komputerem (Wiślacki mecz, Twierdza Reymonta), grę online 1 na 1 z innym graczem (szybki mecz i pokoje prywatne na kod) oraz sterowanie telefonem jak padem.</li>
    <li>Gra nie ma kont, płatności, zakupów w grze ani reklam.</li>
    <li>Umowa o korzystanie z Gry zostaje zawarta, gdy uruchamiasz Grę, i rozwiązuje się, gdy przestajesz z niej korzystać. Możesz przestać w każdej chwili, bez żadnych kosztów.</li>
  </ol>

  <h3>§3. Wymagania techniczne</h3>
  <ol>
    <li>Do gry potrzebujesz urządzenia z dostępem do internetu i aktualnej przeglądarki z włączonym JavaScriptem i obsługą WebGL (np. Chrome, Edge, Firefox, Safari).</li>
    <li>Gra online wymaga stabilnego połączenia z internetem. Pad (Xbox, PlayStation) albo telefon jako pad są opcjonalne.</li>
    <li>Na słabszych urządzeniach Gra może działać wolniej albo z uproszczoną grafiką.</li>
  </ol>

  <h3>§4. Zasady gry online</h3>
  <ol>
    <li>Nick nie może być obraźliwy ani wulgarny, nawoływać do nienawiści, podszywać się pod inne osoby ani zawierać danych osobowych (np. imienia i nazwiska, numeru telefonu). Nick z wulgaryzmem albo mową nienawiści serwer zastępuje domyślnym („Kibic R22”), także w rankingu i przy rekordach.</li>
    <li>Zakazane jest dostarczanie treści o charakterze bezprawnym, ingerowanie w działanie Gry lub serwera, używanie programów, które grają za Ciebie lub zmieniają działanie Gry, oraz celowe przeciążanie serwera.</li>
    <li>Wyjście z trwającego szybkiego meczu albo zerwane połączenie bez powrotu w ciągu 40 sekund to porzucenie meczu; mecz kończy się walkowerem dla rywala. Tak samo kończy się mecz online, w którym gracz przez około 35 sekund gry nie rusza się ani nie wciska żadnego przycisku mimo ostrzeżenia na ekranie (przy ukrytej karcie albo wygaszonym ekranie ostrzeżenie pojawia się od razu).</li>
    <li>Za porzucenia w ciągu doby: pierwsze to ostrzeżenie, drugie to 2 minuty bez szybkiego meczu, trzecie to 15 minut, każde kolejne to 1 godzina. Doba bez porzucenia zeruje licznik.</li>
    <li>Nowe urządzenie z adresu, z którego w ciągu doby porzucono co najmniej 3 mecze, czeka na szybki mecz 2 minuty, a przy co najmniej 5 porzuceniach 15 minut.</li>
    <li>Mecze w pokojach prywatnych nie są liczone. Blokady nie dotyczą gry z komputerem ani pokojów prywatnych.</li>
    <li>Za rażące lub uporczywe naruszanie Regulaminu Klub może zablokować dostęp do gry online z danego urządzenia lub adresu.</li>
  </ol>

  <h3>§5. Dostępność Gry</h3>
  <ol>
    <li>Klub dba o działanie Gry, ale nie gwarantuje, że będzie dostępna bez przerw. Gra może być aktualizowana, zmieniana lub czasowo wyłączana, np. na czas prac technicznych.</li>
    <li>Postęp, ustawienia i powtórki są zapisane tylko w Twojej przeglądarce i znikną po wyczyszczeniu jej danych.</li>
  </ol>

  <h3>§6. Reklamacje</h3>
  <ol>
    <li>Reklamacje dotyczące Gry możesz składać ${contactPl()}.</li>
    <li>Opisz problem, podaj datę i, jeśli możesz, wersję Gry (widać ją w menu, w rogu ekranu).</li>
    <li>Klub odpowiada na reklamację w ciągu 14 dni od jej otrzymania.</li>
    <li>Konsument może też skorzystać z bezpłatnej pomocy miejskiego lub powiatowego rzecznika konsumentów.</li>
  </ol>

  <h3>§7. Prawa autorskie</h3>
  <ol>
    <li>Gra, jej grafika, modele, dźwięki i kod są chronione prawem autorskim. Nazwa, barwy i herb Wisły Kraków są oznaczeniami Klubu.</li>
    <li>Bez zgody Klubu nie wolno kopiować ani rozpowszechniać Gry ani jej elementów, poza dozwolonym użytkiem.</li>
    <li>Gra korzysta z bibliotek i czcionki na licencjach open source; ich lista jest w zakładce Licencje.</li>
  </ol>

  <h3>§8. Dane osobowe</h3>
  <p>Zasady przetwarzania danych osobowych opisuje Polityka prywatności (zakładka obok).</p>

  <h3>§9. Postanowienia końcowe</h3>
  <ol>
    <li>Klub może zmienić Regulamin z ważnych przyczyn, np. zmiany przepisów albo funkcji Gry. Nowa wersja obowiązuje od opublikowania w Grze; jeśli się z nią nie zgadzasz, możesz przestać korzystać z Gry.</li>
    <li>Do Regulaminu stosuje się prawo polskie. Regulamin nie ogranicza praw, które konsumentowi przysługują z mocy prawa.</li>
    <li>Regulamin obowiązuje od ${LEGAL_VERSION_DATE.pl}</li>
  </ol>`;

const TERMS_EN = () => `
  <p class="lg-note">This is a translation; the Polish version is binding.</p>
  <h3>§1. General</h3>
  <ol>
    <li>These Terms set out how to use HEJ WISŁA GOOOL! (the Game), available in a web browser at gol.wislakrakow.com and at other addresses where the Club makes it available.</li>
    <li>The service provider is ${ADMIN_EN} (the Club).</li>
    <li>These are terms of service under Art. 8 of the Polish Act of 18 July 2002 on providing services by electronic means. They are free to read, print and save in the Game's menu.</li>
  </ol>

  <h3>§2. Services</h3>
  <ol>
    <li>The Club provides free of charge: play against the computer (Wiślacki mecz, Twierdza Reymonta), online 1-on-1 play against another player (quick match and private rooms with a code) and using a phone as a controller.</li>
    <li>The Game has no accounts, payments, in-game purchases or ads.</li>
    <li>The agreement to use the Game starts when you open the Game and ends when you stop using it. You can stop at any time at no cost.</li>
  </ol>

  <h3>§3. Technical requirements</h3>
  <ol>
    <li>You need a device with internet access and an up-to-date browser with JavaScript and WebGL (e.g. Chrome, Edge, Firefox, Safari).</li>
    <li>Online play needs a stable internet connection. A controller (Xbox, PlayStation) or a phone as a controller is optional.</li>
    <li>On less powerful devices the Game may run slower or with simpler graphics.</li>
  </ol>

  <h3>§4. Online play</h3>
  <ol>
    <li>Nicknames must not be offensive or vulgar, incite hatred, impersonate others or contain personal details (such as a full name or phone number). The server replaces a nickname with vulgarity or hate speech with the default one, also in the ranking and next to records.</li>
    <li>You must not supply unlawful content, interfere with the Game or the server, use programs that play for you or change how the Game works, or deliberately overload the server.</li>
    <li>Leaving a quick match in progress, or a dropped connection not restored within 40 seconds, counts as leaving the match; the opponent wins by forfeit. An online match also ends this way when a player makes no move and presses no button for about 35 seconds of play despite an on-screen warning (with the tab hidden or the screen off, the warning comes at once).</li>
    <li>Matches left within a day: the first brings a warning, the second 2 minutes without quick matches, the third 15 minutes, each further one 1 hour. A day without leaving a match resets the count.</li>
    <li>A new device on an address from which at least 3 matches were left within a day waits 2 minutes for a quick match; with at least 5, 15 minutes.</li>
    <li>Matches in private rooms are not counted. Time-outs do not affect play against the computer or private rooms.</li>
    <li>For serious or repeated breaches of these Terms the Club may block online play from a device or address.</li>
  </ol>

  <h3>§5. Availability</h3>
  <ol>
    <li>The Club takes care that the Game works but does not guarantee uninterrupted availability. The Game may be updated, changed or switched off for a time, e.g. for maintenance.</li>
    <li>Progress, settings and replays are saved only in your browser and disappear when you clear its data.</li>
  </ol>

  <h3>§6. Complaints</h3>
  <ol>
    <li>You can send complaints about the Game ${contactEn()}.</li>
    <li>Describe the problem, give the date and, if you can, the Game's version (shown in a corner of the menu).</li>
    <li>The Club replies within 14 days of receiving a complaint.</li>
    <li>Consumers can also get free help from a municipal or district consumer ombudsman (rzecznik konsumentów).</li>
  </ol>

  <h3>§7. Copyright</h3>
  <ol>
    <li>The Game, its graphics, models, sounds and code are protected by copyright. The name, colours and crest of Wisła Kraków are the Club's marks.</li>
    <li>You may not copy or distribute the Game or its parts without the Club's consent, except as permitted by law.</li>
    <li>The Game uses libraries and a font under open-source licences, listed on the Licences tab.</li>
  </ol>

  <h3>§8. Personal data</h3>
  <p>How personal data is processed is described in the Privacy policy (the tab next to this one).</p>

  <h3>§9. Final provisions</h3>
  <ol>
    <li>The Club may change these Terms for important reasons, such as changes in the law or in the Game's features. A new version applies once published in the Game; if you do not accept it, you can stop using the Game.</li>
    <li>These Terms are governed by Polish law. They do not limit any rights consumers have by law.</li>
    <li>These Terms apply from ${LEGAL_VERSION_DATE.en}.</li>
  </ol>`;

// ---------------------------------------------------------------------------------------------------------
const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const LIBS = [
  { name: 'three.js', what: { pl: 'grafika 3D', en: '3D graphics' }, lic: 'MIT', copy: 'Copyright © 2010-2024 three.js authors', url: 'https://threejs.org' },
  {
    name: 'meshoptimizer',
    what: { pl: 'dekoder modeli 3D', en: '3D model decoder' },
    lic: 'MIT',
    copy: 'Copyright (C) 2016-2022, by Arseny Kapoulkine',
    url: 'https://github.com/zeux/meshoptimizer',
  },
  {
    name: 'qrcode-generator',
    what: { pl: 'kod QR do parowania telefonu', en: 'QR code for pairing a phone' },
    lic: 'MIT',
    copy: 'Copyright (c) 2009 Kazuhiko Arase',
    url: 'https://github.com/kazuhikoarase/qrcode-generator',
  },
  {
    name: 'ws',
    what: { pl: 'serwer gry online', en: 'online game server' },
    lic: 'MIT',
    copy: 'Copyright (c) 2011 Einar Otto Stangvik; Copyright (c) 2013 Arnout Kazemier and contributors; Copyright (c) 2016 Luigi Pinca and contributors',
    url: 'https://github.com/websockets/ws',
  },
];

const LICENSES = (lang) => {
  const pl = lang === 'pl';
  const rows = LIBS.map(
    (l) => `
      <li class="lg-lib">
        <div class="lg-lib-name"><b>${l.name}</b><span class="lg-lib-what">${l.what[lang] || l.what.pl}</span></div>
        <span class="lg-lic">${l.lic}</span>
        <span class="lg-lib-copy">${l.copy}</span>
        <a class="lg-lib-link" href="${l.url}" target="_blank" rel="noopener noreferrer">${l.url.replace(/^https:\/\//, '')}</a>
      </li>`
  ).join('');
  const ofl = `${import.meta.env.BASE_URL}assets/fonts/OFL.txt`;
  return `
    <p class="lg-lead">${
      pl
        ? 'Gra korzysta z bibliotek i czcionki open source. Dziękujemy ich autorom.'
        : 'The Game uses open-source libraries and a font. Thanks to their authors.'
    }</p>
    <h3>${pl ? 'Biblioteki' : 'Libraries'}</h3>
    <ul class="lg-libs">${rows}</ul>

    <h3>${pl ? 'Czcionka' : 'Font'}</h3>
    <ul class="lg-libs">
      <li class="lg-lib">
        <div class="lg-lib-name"><b>Archivo</b><span class="lg-lib-what">${pl ? 'czcionka całej gry' : 'the typeface of the whole game'}</span></div>
        <span class="lg-lic">SIL OFL 1.1</span>
        <span class="lg-lib-copy">Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo)</span>
        <a class="lg-lib-link" href="${ofl}" target="_blank" rel="noopener">${pl ? 'Pełny tekst licencji SIL Open Font License 1.1' : 'Full text of the SIL Open Font License 1.1'}</a>
      </li>
    </ul>

    <h3>${pl ? 'Muzyka i nagrania' : 'Music and recordings'}</h3>
    <p>${pl ? 'W grze wykorzystano fragmenty dwóch utworów.' : 'The game features excerpts from two songs.'}</p>
    <ul>
      <li><b>Lady Pank – ${pl ? '„Zawsze tam, gdzie Ty”' : '“Zawsze tam, gdzie Ty”'}</b><br>
        ${pl ? 'Muzykę skomponował Jan Borysewicz, a tekst napisał Jacek Skubikowski.' : 'Music by Jan Borysewicz. Lyrics by Jacek Skubikowski.'}</li>
      <li><b>Gala – ${pl ? '„Freed from Desire”' : '“Freed from Desire”'}</b><br>
        ${pl ? 'Muzykę skomponowali Maurizio Molella i Filippo Andrea Carmeni, a tekst napisała Gala Rizzatto.' : 'Music by Maurizio Molella and Filippo Andrea Carmeni. Lyrics by Gala Rizzatto.'}</li>
    </ul>
    <p>${pl ? 'W scenie na Rynku Głównym w Krakowie wykorzystano ścieżkę dźwiękową z nagrania' : 'The scene in Kraków’s Main Market Square uses audio from the recording'}
      <a href="https://www.youtube.com/watch?v=uvAdw80ekcI" target="_blank" rel="noopener noreferrer">${pl ? '„Zawsze tam gdzie Ty!”' : '“Zawsze tam gdzie Ty!”'}</a>
      ${pl ? 'z kanału' : 'by'} <b>@ewciakrk</b>.</p>

    <h3>${pl ? 'Efekty dźwiękowe' : 'Sound effects'}</h3>
    <p>${
      pl
        ? 'Część efektów dźwiękowych (karta startowa gry; burza, piorun i ogień smoczycy w trybie Rozwałka; okrzyki „voy” i przewodnika w blind futbolu) powstała w ElevenLabs (elevenlabs.io). Komentarz w blind futbolu: Marcin Ryszka.'
        : 'Some sound effects (the start card; the storm, the thunder and the dragon fire in Mayhem; the “voy” and guide calls in blind football) were made with ElevenLabs (elevenlabs.io). Blind football commentary (in Polish): Marcin Ryszka.'
    }</p>

    <h3>${pl ? 'Licencja MIT' : 'The MIT License'}</h3>
    <p>${pl ? 'Tekst licencji MIT dla bibliotek wymienionych wyżej:' : 'The MIT licence text for the libraries above:'}</p>
    <pre class="lg-pre">${MIT_TEXT}</pre>`;
};

export const LEGAL_TABS = [
  { id: 'privacy', icon: 'shield', label: { pl: 'Prywatność', en: 'Privacy' }, title: { pl: 'Polityka prywatności', en: 'Privacy policy' } },
  { id: 'terms', icon: 'book', label: { pl: 'Regulamin', en: 'Terms' }, title: { pl: 'Regulamin', en: 'Terms of service' } },
  { id: 'licenses', icon: 'check', label: { pl: 'Licencje', en: 'Licences' }, title: { pl: 'Licencje', en: 'Licences' } },
];

/** The current language's markup of one tab. */
export function legalTabHtml(id) {
  const en = LANG === 'en';
  if (id === 'terms') return en ? TERMS_EN() : TERMS_PL();
  if (id === 'licenses') return LICENSES(en ? 'en' : 'pl');
  return en ? PRIVACY_EN() : PRIVACY_PL();
}

export const legalLang = () => (LANG === 'en' ? 'en' : 'pl');

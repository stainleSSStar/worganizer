# WOrganizer

Aplikacja webowa do wspólnego kalendarza zespołu: wydarzenia z kategoriami, widok miesiąca i dnia, konta z rolami, zgłoszenia do administratora i panel zadań na wybrany dzień.

Całość działa na **Node.js** z wbudowaną bazą **SQLite** i **nie ma żadnych zależności npm** — poza samym Node.js nie trzeba nic instalować.

---

## Wymagania

| Element | Wymaganie |
|---|---|
| **Node.js** | **22.13 lub nowszy** (zalecane 24 LTS albo 25+). Wersje 22.5–22.12 wymagają uruchomienia z flagą `--experimental-sqlite`. |
| npm | 10 lub nowszy — tylko do wygodnego uruchamiania skryptów; `npm install` **nie jest potrzebne** |
| System operacyjny | Linux, macOS lub Windows (x64 albo arm64) |
| Dysk | ok. 50 MB na kod; baza rośnie wraz z danymi |
| Baza danych | wbudowany SQLite — plik `data/worganizer.db`, nic zewnętrznego |
| Przeglądarka | aktualna wersja Chrome, Edge, Firefox lub Safari |
| Opcjonalnie | nginx lub Caddy (HTTPS), `sqlite3` (kopie zapasowe), `git` |

Sprawdzenie wersji:

```bash
node --version
```

---

## Szybki start (lokalnie)

```bash
git clone https://github.com/stainleSSStar/worganizer.git
cd worganizer
node server.js
```

Aplikacja działa pod adresem <http://127.0.0.1:3010>. Przy pierwszym uruchomieniu (pusta baza) w logu pojawia się login i hasło administratora:

```
------------------------------------------------------------
Utworzono pierwsze konto administratora:
  login: admin
  hasło: <losowe hasło>
Zmień je po pierwszym logowaniu w zakładce „Konto”.
------------------------------------------------------------
```

---

## Instalacja na nowym serwerze produkcyjnym — krok po kroku

Poniższe kroki zakładają Debiana lub Ubuntu. Na innych systemach różni się tylko sposób instalacji Node.js (krok 1).

### 1. Zainstaluj Node.js

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs git
node --version    # musi wypisać v22.13 lub nowszą
```

Na innych systemach zainstaluj Node.js 22.13+ z <https://nodejs.org/en/download> albo przez `nvm`.

### 2. Utwórz konto i katalog aplikacji

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin worganizer
sudo mkdir -p /opt/worganizer
sudo chown worganizer:worganizer /opt/worganizer
```

### 3. Pobierz kod

```bash
sudo -u worganizer git clone https://github.com/stainleSSStar/worganizer.git /opt/worganizer
cd /opt/worganizer
```

> Jeśli repozytorium jest prywatne, użyj klucza wdrożeniowego (deploy key) albo tokenu z dostępem do odczytu.

### 4. Przygotuj katalog na dane

```bash
sudo -u worganizer mkdir -p /opt/worganizer/data
```

Katalog `data/` powstaje też automatycznie przy pierwszym uruchomieniu.

### 5. Pierwsze uruchomienie i konto administratora

```bash
cd /opt/worganizer
sudo -u worganizer node server.js
```

W logu pojawi się login i hasło pierwszego administratora (losowe, chyba że podasz `WO_ADMIN_PASSWORD`). Zaloguj się pod adresem <http://127.0.0.1:3010/login.html> i od razu zmień hasło w zakładce **Konto**. Zatrzymaj serwer klawiszami `Ctrl+C`.

### 6. Skonfiguruj zmienne środowiskowe

```bash
sudo tee /etc/worganizer.env >/dev/null <<'EOF'
PORT=3010
HOST=127.0.0.1
WO_ADMIN_LOGIN=admin
EOF
sudo chmod 600 /etc/worganizer.env
```

### 7. Uruchom jako usługę

```bash
cd /opt/worganizer
sudo cp deploy/worganizer.service /etc/systemd/system/worganizer.service
sudo systemctl daemon-reload
sudo systemctl enable --now worganizer
sudo systemctl status worganizer
```

Jeśli hasło administratora nie zostało jeszcze zmienione, odczytasz je z dziennika usługi:

```bash
sudo journalctl -u worganizer | grep -A3 "konto administratora"
```

### 8. Sprawdź, czy działa

```bash
curl -I http://127.0.0.1:3010/login.html
```

Odpowiedź `HTTP/1.1 200 OK` oznacza, że aplikacja jest gotowa.

### 9. (Zalecane) reverse proxy i HTTPS

Aplikacja nie obsługuje HTTPS samodzielnie. Postaw przed nią nginx albo Caddy:

```nginx
server {
    listen 443 ssl http2;
    server_name kalendarz.twojadomena.pl;

    ssl_certificate     /etc/letsencrypt/live/kalendarz.twojadomena.pl/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kalendarz.twojadomena.pl/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3010;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Nagłówek `X-Forwarded-Proto: https` jest potrzebny, żeby ciasteczko sesji dostało flagę `Secure`. Przy takiej konfiguracji zostaw `HOST=127.0.0.1`, żeby aplikacja nie była dostępna z zewnątrz bezpośrednio.

---

## Konfiguracja

| Zmienna | Domyślnie | Opis |
|---|---|---|
| `PORT` | `3010` | port HTTP |
| `HOST` | `127.0.0.1` | adres nasłuchiwania; `0.0.0.0` oznacza całą sieć (używaj tylko za firewallem) |
| `WO_DATA_DIR` | `./data` | katalog z bazą danych |
| `WO_DB_PATH` | `<WO_DATA_DIR>/worganizer.db` | pełna ścieżka pliku bazy; ma pierwszeństwo nad `WO_DATA_DIR` |
| `WO_ADMIN_LOGIN` | `admin` | login pierwszego administratora — używany tylko przy pustej bazie |
| `WO_ADMIN_PASSWORD` | losowe | hasło pierwszego administratora — używane tylko przy pustej bazie |

Zmienne `WO_ADMIN_*` można usunąć z pliku środowiskowego po pierwszym uruchomieniu — przy kolejnych startach nie są używane.

---

## Kopia zapasowa

Baza to jeden plik `data/worganizer.db` (podczas pracy powstają obok niego pliki `-wal` i `-shm`).

**Kopia na żywo** — aplikacja może działać, wymaga narzędzia `sqlite3`:

```bash
sudo -u worganizer sqlite3 /opt/worganizer/data/worganizer.db ".backup '/var/backups/worganizer-$(date +%F).db'"
```

**Kopia przez zatrzymanie usługi** — samo `cp` pliku `.db` przy działającej aplikacji może pominąć dane zapisane w pliku WAL:

```bash
sudo systemctl stop worganizer
sudo cp /opt/worganizer/data/worganizer.db /var/backups/worganizer-$(date +%F).db
sudo systemctl start worganizer
```

Odtworzenie: zatrzymaj usługę, wgraj plik bazy do `data/worganizer.db`, uruchom usługę.

---

## Aktualizacja

```bash
cd /opt/worganizer
sudo -u worganizer git pull
sudo systemctl restart worganizer
```

Tabele bazy tworzą się przy starcie poleceniami `CREATE TABLE IF NOT EXISTS`, więc nie ma osobnego kroku migracji.

---

## Utrata hasła administratora

```bash
cd /opt/worganizer
sudo -u worganizer node scripts/reset-password.js admin 'nowe-hasło'
```

Skrypt zmienia hasło i zamyka wszystkie aktywne sesje tego konta. Jeśli zmieniasz `WO_DB_PATH` albo `WO_DATA_DIR`, podaj te same zmienne również tutaj. Hasło musi mieć co najmniej 8 znaków.

---

## Role i uprawnienia

| Rola | Może |
|---|---|
| **Tylko odczyt** | oglądać kalendarz i widok dnia, sprawdzać własne zadania, wysyłać i wycofywać zgłoszenia |
| **Użytkownik** | to co „tylko odczyt" + tworzyć, edytować i usuwać **własne** wydarzenia, zmieniać własne hasło |
| **Administrator** | to co „użytkownik" + zakładać konta i ustawiać hasła, zarządzać kategoriami (słownikami), edytować wszystkie wydarzenia, obsługiwać zgłoszenia |

Słowniki, zakładanie kont i zmiana haseł innych użytkowników są dostępne wyłącznie dla administratora. Listę kategorii i listę osób widzi każdy zalogowany — są potrzebne przy tworzeniu wydarzenia.

---

## Funkcje

- **Kalendarz miesiąca** i **widok dnia** z blokami godzinowymi; wydarzenia mogą przechodzić przez północ i trwać do 31 dni.
- **Kategorie wydarzeń** z kolorami; przy usuwaniu kategorii wybierasz, czy usunąć razem z nią jej wydarzenia.
- **Moje zadania** — wydarzenia na wybrany dzień, w których bierzesz udział (jako uczestnik albo organizator), z godzinami. Administrator może podejrzeć zadania dowolnej osoby.
- **Formularz wydarzenia** z kalendarzem i zegarem (tarcza analogowa, minuty co 5) oraz czerwonym ostrzeżeniem o kolizji terminów uczestnika.
- **Zgłoszenia** — użytkownik zgłasza sprawę do administratora i może ją wycofać; administrator zmienia status, dopisuje notatkę albo usuwa zgłoszenie. Statusy: Otwarte, Przyjęte, Rozpoczęte, W trakcie, Zakończone, Wycofane.
- **Konta i sesje** — hasła haszowane `scrypt`, sesje w bazie, ciasteczko `HttpOnly` + `SameSite=Lax`, limit prób logowania.

---

## Struktura projektu

```
worganizer/
├── server.js                 # punkt wejścia: port, nasłuchiwanie, pierwszy administrator
├── package.json              # skrypty start / reset-password, wymagana wersja Node
├── src/
│   ├── app.js                # router, autoryzacja ról, strony statyczne
│   ├── auth.js               # hasła (scrypt), sesje, ciasteczka, limit prób logowania
│   ├── db.js                 # schemat bazy SQLite (tworzony przy starcie)
│   ├── http.js               # pomocnicze: JSON, ciasteczka, pliki statyczne
│   ├── seed.js               # konto pierwszego administratora
│   ├── validators.js         # walidacja danych wejściowych
│   └── routes/               # endpointy: auth, users, categories, events, tickets
├── public/                   # interfejs: strony HTML, arkusz CSS, moduły JS
├── scripts/reset-password.js # awaryjna zmiana hasła z linii poleceń
└── deploy/worganizer.service # przykładowa usługa systemd
```

Katalog `data/` (baza) powstaje przy pierwszym uruchomieniu i **nie jest częścią repozytorium**. Logi idą na standardowe wyjście — w usłudze systemd trafiają do `journalctl`.

---

## API (skrót)

| Metoda | Ścieżka | Kto |
|---|---|---|
| `POST` | `/api/auth/login`, `/api/auth/logout` | wszyscy |
| `POST` | `/api/auth/password` | zalogowani (własne hasło) |
| `GET` | `/api/auth/me` | zalogowani |
| `GET` | `/api/users` | zalogowani |
| `POST` `PATCH` `DELETE` | `/api/users`, `/api/users/:id` | administrator |
| `GET` | `/api/categories` | zalogowani |
| `POST` `DELETE` | `/api/categories`, `/api/categories/:id?deleteEvents=1\|0` | administrator |
| `GET` | `/api/events?from=RRRR-MM-DD&to=RRRR-MM-DD` | zalogowani |
| `GET` | `/api/events/conflicts?startAt=&endAt=&excludeId=` | zalogowani |
| `POST` `PATCH` `DELETE` | `/api/events`, `/api/events/:id` | użytkownik (własne) lub administrator |
| `GET` `POST` | `/api/tickets` | zalogowani (własne) lub administrator (wszystkie) |
| `PATCH` `DELETE` | `/api/tickets/:id` | administrator |
| `POST` | `/api/tickets/:id/withdraw` | autor zgłoszenia lub administrator |
| `GET` | `/api/tickets/count` | administrator |

---

## Bezpieczeństwo

- Hasła: `scrypt` z losową solą, porównanie odporne na pomiar czasu.
- Sesje: losowy token w bazie, ważny 7 dni; ciasteczko `HttpOnly`, `SameSite=Lax`, `Secure` przy połączeniu HTTPS.
- Limit logowania: 5 nieudanych prób na 10 minut dla pary adres + login. Za reverse proxy wszystkie połączenia pochodzą z jednego adresu, więc limit działa wtedy dla samego loginu.
- Żądania zmieniające dane sprawdzają nagłówek `Origin` względem hosta.
- Nagłówki odpowiedzi: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.
- Pliki statyczne są serwowane wyłącznie z katalogu `public/`.

---

## Rozwiązywanie problemów

| Objaw | Przyczyna i rozwiązanie |
|---|---|
| `Cannot find module 'node:sqlite'` albo `ERR_UNKNOWN_BUILTIN_MODULE` | Node starszy niż 22.13 — zaktualizuj Node albo uruchom z flagą `--experimental-sqlite`. |
| `Port 3010 jest zajęty` | Inny proces używa portu — ustaw inne `PORT`. |
| `EACCES: permission denied` przy zapisie bazy | Katalog `data/` nie należy do użytkownika uruchamiającego aplikację — popraw właściciela (`chown`). |
| Logowanie zwraca 429 | Przekroczono 5 nieudanych prób — odczekaj 10 minut. |
| Po zmianie hasła użytkownik jest wylogowany | Zamierzone — zmiana hasła zamyka sesje tego konta. |
| Pusta strona pod adresem proxy | Brak nagłówka `Host` albo `X-Forwarded-Proto` w konfiguracji proxy. |

---

## Baza testowa (gałąź `test-data`)

Ta gałąź zawiera gotowy plik bazy `test-data/worganizer.db` z danymi do sprawdzania funkcji:

- **716 wydarzeń** od 2025-10-29 do 2027-01-17, 5 kategorii, 4 konta i 857 powiązań uczestników,
- konto administratora `admin` z hasłem `test1234` — konta `anna`, `piotr` i `gosia` mają to samo hasło,
- trzy wydarzenia z tytułem „Granica: …" pokazują zachowanie masowego usuwania na granicy dat.

Uruchomienie na tej bazie:

```bash
WO_DB_PATH=./test-data/worganizer.db node server.js
```

Odtworzenie danych od zera:

```bash
WO_DB_PATH=./test-data/worganizer.db node scripts/seed-test-data.js
```

W gałęzi `main` żadna baza nie trafia do repozytorium — tam powstaje pusta przy pierwszym uruchomieniu.

---

## Licencja

Projekt jest objęty licencją własną — plik [LICENSE](LICENSE).

Prawo do użycia projektu mają tylko osoby z wyraźną zgodą dewelopera stainleSSStar.

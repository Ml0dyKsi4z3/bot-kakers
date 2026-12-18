<div align="center">

# Kakers — Discord Bot

**Rozbudowany bot społecznościowy Discord z systemem skrzynek, giveawayami i panelem administracyjnym.**  
**A community Discord bot featuring crate rewards, giveaways and a web administration panel.**

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?style=for-the-badge&logo=discord)](https://discord.js.org/)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

[🇵🇱 Polski](#-polski) • [🇬🇧 English](#-english)

</div>

---

## 🇵🇱 Polski

### O projekcie

**Kakers** to bot Discord dla społeczności, którego głównym elementem jest system skrzynek dla nowych członków. Projekt łączy automatyzację serwera, moderację, statystyki aktywności, konkursy oraz panel WWW, z którego administratorzy mogą zarządzać wieloma funkcjami bez edytowania kodu.

### Funkcje

#### 🎁 Skrzynki i nagrody
- Losowanie skrzynek przez publiczny embed z przyciskiem.
- Konfigurowalna szansa na wygraną, okres kwalifikacji nowych członków i limit prób.
- Opcjonalna, ograniczona pula nagród oraz podgląd pozostałych skrzynek.
- Ekwipunek, historia wygranych i statystyki użytkowników.
- Prośba o Steam Trade URL po wygranej oraz zapisywanie linków do przekazania nagrody.

#### 🎉 Giveaway i giftcardy
- Tworzenie konkursów z poziomu panelu WWW.
- Planowanie konkursów na późniejszy termin oraz obsługa serii wydarzeń.
- Kody giftcardów w nominałach 5, 10, 20, 50 i 100 zł.
- Losowanie zwycięzców, opcjonalna wymagana rola i wysyłka nagród w wiadomości prywatnej.
- Zarządzanie dostępnymi kodami i historią konkursów.

#### 🔗 Invite Tracker i ochrona zaproszeń
- Śledzenie zaproszeń i przypisywanie dołączeń do zapraszających.
- Obsługa linku vanity serwera.
- Statystyki zaproszeń, dołączeń i odejść.
- Wykrywanie tzw. pustych zaproszeń, gdy nowa osoba szybko opuszcza serwer.
- Flagi i powiadomienia o podejrzanej aktywności zapraszających.

#### 📈 System leveli i aktywności
- Przyznawanie XP za wiadomości tekstowe i aktywność na kanałach głosowych.
- Rankingi użytkowników i karty poziomu.
- Konfigurowalne progi XP oraz role przyznawane za poziomy.
- Statystyki aktywności użytkowników.

#### 🛡️ Moderacja i logi
- Ostrzeżenia, bany, bany czasowe, odbanowania, wyrzucanie i timeouty.
- Notatki i historia spraw moderacyjnych.
- Czyszczenie wiadomości, slowmode oraz blokowanie i odblokowywanie kanałów.
- Logi zdarzeń serwera: wiadomości, członkowie, role, kanały, wątki, bany i aktywność głosowa.

#### 👋 Narzędzia społecznościowe
- Powitania i pożegnania.
- Automatyczne role oraz role samodzielnie wybierane przez przyciski.
- Ankiety i podstawowe komendy informacyjne.
- Narzędzia do zarządzania zaproszeniami i użytkownikami.

#### 🖥️ Panel administracyjny WWW
- Dashboard z podsumowaniem najważniejszych danych.
- Zarządzanie skrzynkami, ustawieniami losowania i nagrodami.
- Zarządzanie giveawayami, giftcardami, zwycięzcami i linkami Steam.
- Podstrony moderacji, leveli, logów, zaproszeń i użytkowników.
- Tworzenie, podgląd, edycja i wysyłanie embedów.
- Konta administratorów i personalizacja wyglądu panelu.
- Skrzynka DM: podgląd wiadomości wysyłanych botowi prywatnie i możliwość odpowiadania w imieniu bota.
- Motywy sezonowe, własne tło i ikona panelu.

### Technologie

- **Node.js 20+**
- **discord.js 14**
- Wbudowany moduł HTTP Node.js do obsługi panelu WWW.
- Plikowy magazyn danych JSON.
- Docker i Docker Compose.

### Struktura projektu

```text
src/
  core/          Wspólne moduły i baza danych
  discord/       Integracja Discord, zaproszenia i funkcje serwera
  economy/       Skrzynki, giveaway i nagrody
  levels/        XP, poziomy i rankingi
  moderation/    Moderacja i sprawy użytkowników
  panel/         Panel WWW i moduły administracyjne
  themes/        Motywy i personalizacja
  index.js       Główna logika bota
scripts/         Narzędzia diagnostyczne i administracyjne
patches/         Archiwalne skrypty patchujące
index.js         Punkt wejścia aplikacji
```

### Wymagania

- Node.js 20 lub nowszy.
- Aplikacja bota utworzona w [Discord Developer Portal](https://discord.com/developers/applications).
- Token bota i ID serwera Discord.
- Uprawnienia Discord odpowiednie do włączonych modułów.
- Dla Invite Trackera: Server Members Intent, Guild Invites Intent i uprawnienie Manage Server.
- Dla komend prefiksowych oraz odczytu treści wiadomości DM: Message Content Intent.

### Instalacja i uruchomienie

1. Sklonuj repozytorium i zainstaluj zależności:

~~~bash
git clone https://github.com/Ml0dyKsi4z3/bot-kakers.git
cd bot-kakers
npm install
~~~

2. Utwórz plik konfiguracyjny:

~~~bash
cp .env.example .env
~~~

W PowerShell zamiast ostatniej komendy możesz użyć:

~~~powershell
Copy-Item .env.example .env
~~~

3. Uzupełnij w pliku `.env` wymagane wartości:

| Zmienna | Znaczenie |
|---|---|
| `DISCORD_TOKEN` | Token bota Discord |
| `GUILD_ID` | ID obsługiwanego serwera |
| `ADMIN_PASSWORD` | Hasło administratora panelu |

Pozostałe ustawienia, takie jak port, host, strefa czasowa, adres publiczny panelu i dane OAuth Discord, zależą od konfiguracji wdrożenia. Dostępne nazwy zmiennych znajdują się w `.env.example`.

4. Uruchom bota:

~~~bash
npm start
~~~

### Docker

Projekt zawiera Dockerfile i konfigurację Docker Compose. Po przygotowaniu pliku `.env` uruchom:

~~~bash
docker compose up -d --build
~~~

Dane runtime są przechowywane w katalogu danych / wolumenie, a nie w kodzie źródłowym.

### Przydatne skrypty

~~~bash
npm run check:dm
npm run recover:boxes
~~~

`check:dm` sprawdza elementy integracji skrzynki DM. `recover:boxes` domyślnie przygotowuje raport odzyskiwania danych; tryb zapisu wymaga jawnego użycia opcji `--apply`. Przed operacjami odzyskiwania wykonaj kopię zapasową danych.

### Bezpieczeństwo

- Nie dodawaj prawdziwego pliku `.env` do repozytorium.
- Nie umieszczaj tokenów, haseł ani kluczy API w kodzie.
- Po przypadkowym ujawnieniu tokena unieważnij go i wygeneruj nowy w Discord Developer Portal.
- Katalog `patches/` zawiera archiwalne skrypty pomocnicze. Nie są wymagane do normalnego startu bota i nie należy ich uruchamiać bez wcześniejszego sprawdzenia.

### Licencja

Projekt jest udostępniany na licencji MIT. Szczegóły znajdują się w pliku [LICENSE](LICENSE).

---

## 🇬🇧 English

### About

**Kakers** is a community Discord bot centered around a crate-reward system for new members. It combines server automation, moderation, activity statistics, giveaways and a web panel that lets administrators manage features without editing source code.

### Features

#### 🎁 Crates and rewards
- Crate draws through a public Discord embed with an interactive button.
- Configurable win chance, new-member eligibility period and attempt limit.
- Optional limited reward pool with remaining-stock display.
- User inventory, win history and statistics.
- Steam Trade URL collection after a win to help deliver rewards.

#### 🎉 Giveaways and gift cards
- Create giveaways from the web panel.
- Schedule giveaways for a future date and manage event series.
- Gift-card codes in PLN 5, 10, 20, 50 and 100 tiers.
- Winner selection, optional required role and delivery through Discord DMs.
- Manage code inventory and giveaway history.

#### 🔗 Invite tracking and protection
- Track invite usage and attribute joins to inviters.
- Support for the server vanity invite link.
- Invite, join and leave statistics.
- Detect so-called fake joins when a new member leaves shortly after joining.
- Flags and alerts for suspicious inviter activity.

#### 📈 Leveling and activity
- XP for text messages and time spent in voice channels.
- User rankings and rank cards.
- Configurable XP thresholds and level-based role rewards.
- User activity statistics.

#### 🛡️ Moderation and logs
- Warnings, bans, temporary bans, unbans, kicks and timeouts.
- Moderation notes and case history.
- Message cleanup, slowmode, channel locking and unlocking.
- Server event logs for messages, members, roles, channels, threads, bans and voice activity.

#### 👋 Community tools
- Welcome and farewell messages.
- Automatic roles and button-based self-assignable roles.
- Polls and basic information commands.
- Invite and user management tools.

#### 🖥️ Web administration panel
- Dashboard with an overview of key data.
- Crate settings, draw configuration and reward management.
- Giveaway, gift-card, winner and Steam-link management.
- Moderation, leveling, logs, invites and user pages.
- Create, preview, edit and send Discord embeds.
- Administrator accounts and panel appearance settings.
- DM inbox: view messages sent to the bot privately and reply as the bot.
- Seasonal themes, custom background and panel icon.

### Technology

- **Node.js 20+**
- **discord.js 14**
- Node.js built-in HTTP module for the web panel.
- JSON file-based data storage.
- Docker and Docker Compose.

### Project structure

```text
src/
  core/          Shared modules and data storage
  discord/       Discord integration, invites and server features
  economy/       Crates, giveaways and rewards
  levels/        XP, levels and leaderboards
  moderation/    Moderation and user cases
  panel/         Web panel and administration modules
  themes/        Themes and appearance customization
  index.js       Main bot logic
scripts/         Diagnostic and administrative tools
patches/         Archived patch scripts
index.js         Application entry point
```

### Requirements

- Node.js 20 or newer.
- A Discord application created in the [Discord Developer Portal](https://discord.com/developers/applications).
- A bot token and Discord server ID.
- Discord permissions required by the enabled modules.
- For Invite Tracker: Server Members Intent, Guild Invites Intent and the Manage Server permission.
- For prefix commands and reading DM contents: Message Content Intent.

### Installation and startup

1. Clone the repository and install dependencies:

~~~bash
git clone https://github.com/Ml0dyKsi4z3/bot-kakers.git
cd bot-kakers
npm install
~~~

2. Create the environment file:

~~~bash
cp .env.example .env
~~~

On Windows PowerShell, use:

~~~powershell
Copy-Item .env.example .env
~~~

3. Set the required values in `.env`:

| Variable | Purpose |
|---|---|
| `DISCORD_TOKEN` | Discord bot token |
| `GUILD_ID` | Target Discord server ID |
| `ADMIN_PASSWORD` | Web panel administrator password |

Other settings, such as the port, host, time zone, public panel URL and Discord OAuth credentials, depend on the deployment. The complete variable list is in `.env.example`.

4. Start the bot:

~~~bash
npm start
~~~

### Docker

A Dockerfile and Docker Compose configuration are included. After creating `.env`, run:

~~~bash
docker compose up -d --build
~~~

Runtime data is stored in the data directory / Docker volume, separately from the source code.

### Useful scripts

~~~bash
npm run check:dm
npm run recover:boxes
~~~

`check:dm` checks the DM inbox integration. `recover:boxes` runs in report-only mode by default; writing recovered data requires the explicit `--apply` option. Back up your data before performing a recovery.

### Security

- Never commit the real `.env` file.
- Never put tokens, passwords or API keys in source code.
- If a token is exposed, revoke it and generate a new one in the Discord Developer Portal.
- The `patches/` directory contains archived helper scripts. They are not required for normal startup and should not be run without reviewing them first.

### License

This project is released under the MIT License. See the [LICENSE](LICENSE) file for details.

---

<div align="center">

Made for the HERBATNIKI community.

</div>

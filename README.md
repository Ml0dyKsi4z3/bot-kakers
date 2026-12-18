<div align="center">

# Kakers — Discord Bot

**Projekt bota Discord dla społeczności Kakers / A Discord bot project for the Kakers community.**

[![GitHub](https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github)](https://github.com/Ml0dyKsi4z3/bot-kakers)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

[Polski](#-polski) • [English](#-english)

</div>

---

## 🇵🇱 Polski

### O projekcie

**bot-kakers** to projekt bota Discord powiązany ze społecznością **Kakers**.

Repozytorium jest obecnie punktem wyjścia dla dokumentacji projektu. Na ten moment zawiera plik README oraz licencję MIT. Szczegóły dotyczące działania bota, jego funkcji, komend i integracji nie są jeszcze opisane w repozytorium.

### Status projektu

Dokumentacja będzie uzupełniana wraz z udostępnieniem informacji o implementacji. Nie podajemy niepotwierdzonych funkcji ani instrukcji uruchomienia.

### Współtworzenie

Propozycje zmian i zgłoszenia problemów są mile widziane. Opisz dokładnie problem oraz proponowane rozwiązanie.

### Licencja

Projekt jest udostępniany na licencji MIT. Szczegóły znajdują się w pliku [LICENSE](LICENSE).

---

## 🇬🇧 English

### About

**bot-kakers** is a Discord bot project associated with the **Kakers** community.

This repository currently serves as a starting point for the project's documentation. At the moment, it contains a README file and an MIT license. Details about the bot's behavior, features, commands, and integrations have not yet been documented in the repository.

### Project status

The documentation will be expanded when implementation details are available. No unverified features or setup instructions are listed.

### Contributing

Suggestions and bug reports are welcome. Please provide a clear description of the issue and the proposed solution.

### License

This project is released under the MIT License. See the [LICENSE](LICENSE) file for details.

---

<div align="center">

Made for the Kakers community.

</div>


---

## Struktura projektu / Project structure

```text
src/
  core/          # Baza danych i wspólne narzędzia
  discord/       # Integracja Discord, zaproszenia i obsługa serwera
  economy/       # Skrzynki, losowania i nagrody
  levels/        # System poziomów i karty XP
  moderation/    # Moderacja i panel moderacyjny
  panel/         # Panel WWW, logowanie i moduły administracyjne
  themes/        # Motywy i personalizacja wyglądu
  index.js       # Główna logika uruchomieniowa
scripts/         # Narzędzia administracyjne i diagnostyczne
patches/         # Archiwalne skrypty patchujące (nie uruchamiać przy starcie)
index.js         # Stabilny punkt wejścia dla Node.js i Dockera
```

### Przydatne polecenia / Useful commands

- `npm start` — uruchamia bota / starts the bot.
- `npm run check:dm` — sprawdza integrację skrzynki DM / checks the DM inbox integration.
- `npm run recover:boxes` — uruchamia narzędzie odzyskiwania danych skrzynek w trybie raportu / runs the crate recovery tool in report-only mode.


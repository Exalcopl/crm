# Exalco Obróbka — aplikacja na tablet (Android)

Aplikacja tylko do odczytu, **bez logowania**. Pokazuje wyłącznie zamówienia na obróbkę o statusie
**Zamówiono** / **Do odbioru**: Zlecenie → Pozycja → dwa widoki CAD obok siebie
(**Wymiary** i **Strona koloru**) → Opis pozycji.

Aplikacja to powłoka WebView ładująca stronę `/tablet` z CRM (ten sam kod rysowania CAD).
Dostęp zabezpiecza **klucz zaszyty w APK** (nie logowanie użytkownika) — przekazywany we fragmencie
URL (`#token=`), więc nie trafia do logów serwera.

## Konfiguracja (jednorazowo)

1. Wygeneruj długi losowy klucz (min. 16 znaków), np. `openssl rand -hex 24`.
2. **Convex** (deployment produkcyjny): ustaw zmienną środowiskową
   `npx convex env set TABLET_ACCESS_TOKEN <klucz>` (dla prod dodaj `--prod`).
3. **GitHub** → Settings → Secrets and variables → Actions:
   - Secret `TABLET_ACCESS_TOKEN` = ten sam klucz,
   - Variable `CRM_BASE_URL` = adres CRM (domyślnie `https://crm-exalco.vercel.app`).
4. Aby zmienić/unieważnić dostęp: zmień klucz w Convex i w GitHub, zbuduj APK ponownie.

## Budowanie

Workflow **Build Exalco Tablet APK** (`.github/workflows/build-android-tablet.yml`) uruchamia się
po zmianach w `android-tablet/**` lub ręcznie (*Actions → Run workflow*).
Gotowy plik `app-debug.apk` znajdziesz w artefakcie `exalco-tablet-obrobka`.
Instalacja: skopiuj APK na tablet i zainstaluj (włącz „instalowanie z nieznanych źródeł”).

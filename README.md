# Maksymalne ceny paliw

Bot, który codziennie publikuje na Facebooku, Instagramie i X urzędowe ceny maksymalne benzyny 95, benzyny 98 i oleju napędowego. Ceny bierze z obwieszczeń Ministra Energii w Monitorze Polskim, robi z nich grafikę i wrzuca post z opisem. Działa sam, bez komputera włączonego w domu.

Profil: @MaksymalneCenyPaliw

## Jak to działa

Minister Energii ogłasza cenę maksymalną w Monitorze Polskim w dni robocze, zwykle między 11:00 a 13:00. Obwieszczenie obowiązuje od następnego dnia, a piątkowe także przez weekend.

1. Worker na Cloudflare co 30 minut w dni robocze (zimą 9:00–16:30, latem 10:00–17:30) uruchamia workflow w GitHub Actions.
2. Bot pobiera listę aktów z monitorpolski.gov.pl, znajduje dwa ostatnie obwieszczenia o cenach paliw i czyta z PDF-ów ceny z VAT.
3. Jeśli ministerstwo opublikowało obwieszczenie „zmieniające”, bot nakłada poprawkę na właściwe obwieszczenie. Gdy stara cena w poprawce nie zgadza się z oryginałem albo format jest nieznany, post nie wychodzi.
4. Gdy ceny na jutro są nowe, bot generuje grafikę (1080×1350), publikuje ją z opisem i zapisuje datę w `db.json`. Workflow commituje ten plik, więc kolejne przebiegi wiedzą, że post już poszedł.

Post wychodzi zwykle około 12:00, kwadrans albo pół godziny po ukazaniu się obwieszczenia.

### Dlaczego Cloudflare

Harmonogram GitHub Actions okazał się zawodny: zamiast co 15 minut workflow ruszał raz na dobę, o przypadkowej godzinie. Kilka razy trafił na poranek, kiedy ceny z poprzedniego obwieszczenia już obowiązywały, i post przepadł. Cron Triggers w Cloudflare odpalają się punktualnie, więc to Worker wywołuje workflow przez API GitHuba. Harmonogram w `bot.yml` został jako zapas.

Ten sam Worker służy też za pośrednika do Monitora Polskiego. Serwer RCL czasem nie przyjmuje połączeń z serwerów GitHuba w USA, a Worker jest przypięty do Warszawy. Gdy obie drogi zawiodą, bot sięga do API Sejmu, które ma te same akty, ale z około dobowym opóźnieniem. Ceny, które już obowiązują, nie są publikowane jako ceny „na jutro”.

### Kiedy coś pójdzie nie tak

W ciągu dnia błąd tylko trafia do logu, a bot próbuje znowu za pół godziny. Jeśli po ostatnim przebiegu dnia roboczego (15:30 UTC) cen na jutro nadal nie ma, workflow kończy się błędem i GitHub wysyła maila.

Ręczne uruchomienie z zakładki Actions zawsze sprawdza Monitor Polski i błąd zgłasza od razu.

## Pliki

- `scraper.js` – pobieranie i odczyt obwieszczeń, obsługa korekt, pośrednik i API Sejmu
- `pdfText.js` – wyciąganie tekstu z PDF-ów Monitora Polskiego, bez zewnętrznych bibliotek
- `imageGenerator.js` – grafika z cenami i grafika własnego posta (SVG zamieniane na PNG przez `sharp`)
- `publisher.js` – opisy postów i publikacja na X, Facebooku i Instagramie
- `scheduler.js` – logika jednego przebiegu, używana przez GitHub Actions i panel
- `runActionsBot.js` – wejście dla GitHub Actions: pomijanie zbędnych przebiegów i zgłaszanie awarii
- `server.js`, `public/` – lokalny panel WWW
- `cloudflare/` – Worker: wyzwalanie workflow i pośrednik
- `db.json` – data ostatnio opublikowanych cen

## Uruchomienie

### GitHub Actions

Workflow `.github/workflows/bot.yml` potrzebuje sekretów repozytorium:

- `X_API_KEY`, `X_API_KEY_SECRET`, `X_API_ACCESS_TOKEN`, `X_API_ACCESS_TOKEN_SECRET`
- `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, `META_INSTAGRAM_BUSINESS_ID`
- `IMGBB_API_KEY` – Instagram przyjmuje tylko grafiki z publicznym adresem, więc bot najpierw wysyła je do ImgBB
- `MP_PROXY_URL`, `MP_PROXY_KEY` – adres Workera i klucz do pośrednika (opcjonalne)

Workflow instaluje font Inter z repozytorium Ubuntu. Bez niego grafika też powstanie, tylko z fontem zastępczym.

### Worker na Cloudflare

Z folderu `cloudflare`:

```bash
npx wrangler login
npx wrangler secret put PROXY_KEY
npx wrangler secret put GITHUB_TOKEN
npx wrangler deploy
```

`GITHUB_TOKEN` to token fine-grained z dostępem tylko do tego repozytorium i uprawnieniem „Actions: Read and write”. Jeśli ma datę ważności, po niej bot przestanie się sam uruchamiać. Co robi Worker, widać na żywo po `npx wrangler tail`.

### Panel lokalny

```bash
npm install
npm start
```

Panel działa pod `http://localhost:3000`. Pokazuje ceny z ostatniego obwieszczenia, podgląd grafiki i logi. Można z niego ręcznie wysłać post z cenami albo własne ogłoszenie z grafiką. Klucze zapisuje do `.env` na tym komputerze.

Domyślnie panel działa w trybie symulacji: grafiki i opisy lądują w folderze `history`, a do sieci nic nie trafia. Prawdziwe posty wychodzą dopiero po ustawieniu `MOCK_MODE=false` w `.env`.

## Ograniczenia

- Korekta obwieszczenia ogłoszona już po publikacji posta nie zostanie wychwycona. Bot nie wysyła poprawek.
- Prognoz cen nie ma. Bot korzystał kiedyś z e-petrol.pl, ale strona blokuje serwery GitHuba, więc ta część została usunięta.

## Licencja

MIT, szczegóły w pliku `LICENSE`.

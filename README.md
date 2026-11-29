# Pizza Kalkulator PRO

Mobile-first PWA dla pizzaiolo. Wersja statyczna bez backendu i płatnych API, gotowa do GitHub Pages.

## Funkcje
- Liczenie od liczby kulek i ich masy albo od całkowitej ilości mąki.
- Procenty piekarskie: hydracja, sól, oliwa, drożdże.
- Profile stylów: neapolitańska, klasyczna, rzymska tonda, teglia.
- Biblioteka mąk przeniesiona z Kuchnik 1.5.29; W pozostaje nieznane, gdy brak wiarygodnych danych.
- Mieszanka automatyczna lub ręczna, dokładne gramatury i limity udziałów.
- Aktywny zakwas 1:1:2 z rozdzieleniem zakwasu macierzystego, mąki i wody do dokarmienia oraz pełnym bilansem mąki/wody.
- Fermentacja jednoetapowa i dzielona; orientacyjna dawka drożdży oraz plan cofany od godziny wypieku.
- Profile zapisane w IndexedDB, kopiowanie receptury, eksport CSV.
- Offline-first Service Worker, instalacja PWA, bez zewnętrznych bibliotek.

## Publikacja na GitHub Pages
1. Ustaw repozytorium na branch `main`.
2. Settings → Pages → Deploy from a branch → `main` → `/(root)`.
3. Otwórz adres Pages przez HTTPS i dodaj do ekranu początkowego.

## Dane i metodologia
Parametry biblioteki mąk pochodzą z kalkulatora pizzy Kuchnik 1.5.29. Wartości W nie są estymowane z zawartości białka. Zakresy hydracji to robocze punkty startowe, nie gwarancje producenta. Model drożdży jest wskazówką technologiczną i wymaga korekty po obserwacji temperatury ciasta oraz aktywności fermentacji.

## Testy
- `node --check app.js` (po pobraniu plików lokalnie).
- Test bilansu zakwasu: dla seed 103 g, feed flour 103 g, feed water 206 g, gotowy aktywny zakwas 412 g.
- Testy UI i wydajności wykonaj na docelowym iPhonie w Safari po publikacji.

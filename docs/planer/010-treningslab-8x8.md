# Plan 010: 8×8-trening med hjerne utvidet fra 5×5

**Status:** Bygget og committet 17.11.2026 (`44c14b9`). **Kilden (5×5-bot) er feil og erstattes av plan 013 (6M-bot).** Utvidelsen, målingene av varianter, startboten og utgangspunkt-listen i denne planen gjøres om i plan 013. Treneren, 842-hjernen, spill i Turnering/Duell og botlistene beholdes
**Dato:** 17. november 2026
**Gjelder:**
- Hjernen: ny fil `eightByEightBrain.ts` (etter mønster fra `sixBySixBrain.ts`)
- Trening: ny `trainerCore8x8.ts`
- Fanen: 8×8-knappen i Treningslab (`SixBySixTrainingLabView.tsx`, variant `design8x8`) blir en ekte lab
- Treningsbotter: `labTournamentBots.ts`, `LabBotsManagerView.tsx`
- Spill på 8×8: `matchRunner.ts`, Turnering og Duell (bot mot bot)

## Problem

8×8-knappen i Treningslab er bare et design (plan 009). Botter på 8×8 bruker i dag en 5×5-hjerne som ser brettet gjennom tre 5×5-utsnitt (rundt målruten, i sentrum og rundt motstanderens konge). Hjernen ser aldri hele brettet og lærer aldri av partier på 8×8.

## Svar: ja, samme konsept

Vi gjør det samme som i plan 008:

1. Lag en **ekte 8×8-hjerne** som ser alle 64 ruter samtidig.
2. Start den med kunnskapen fra en 5×5-bot du velger. Vektene kopieres inn, og brettet utvides med **tre rader og tre linjer**.
3. Tren den videre bare på 8×8, i 8×8-knappen i Treningslab. Botten får eget navn. 5×5-bottene røres ikke.

## Tre forskjeller fra 6×6

| | 6×6 | 8×8 |
|---|---|---|
| Hvor langt vi utvider | 1 rad og 1 linje | **3 rader og 3 linjer.** Dette er et større sprang, og kunnskapen overføres dårligere |
| Regelmotor | Egen liten motor, rask | **chess.js** (ekte sjakk med rokade, en passant og tre like stillinger). Tregere. Samme motor som 8×8-partiene bruker i dag |
| Hva 5×5 aldri har sett | Nesten alt kjent | 8 bønder, to løpere på hver sin farge, rokade, en passant og 16 brikker per side mot 10 |

Derfor forventer jeg at en utvidet 8×8-hjerne starter svakere i forhold til kilden enn 6×6-hjernen gjorde, og at treningen trengs mer. Målingen under viser hvor mye.

## 1. Slik utvides hjernen fra 5×5 til 8×8

Hjernen har tre deler: **øyet** (vektene fra inntakene inn til første lag), **tankene** (to lag à 128 nevroner) og **svaret** (én verdi fra −1 til +1). Bare øyet endres. Tankene og svaret kopieres uendret. Nettverket er rent tett, uten konvolusjon, og har ikke noe policy-hode.

Inntak: 12 brikketyper × 64 ruter = 768, pluss 5 tellere, 64 gjentakelsesmerker og 5 gjentakelsessummer = **842 inntak**. Nettverket blir 842 → 128 → 128 → 1 med 124 545 vekter (6×6 har 77 953).

### Kart fra 8×8 til 5×5

**Rader** (hvit nederst, rad 1 til 8):

| 8×8-rad | 1 | 2 | 3–6 | 7 | 8 |
|---|---|---|---|---|---|
| Henter fra 5×5-rad | 1 | 2 | 3 (midtraden, kopiert til alle fire) | 4 | 5 |

Bøndene forvandles dermed på siste rad, og en bonde på rad 7 ser ut som en bonde på 5×5-ens nest siste rad.

**Linjer** har to varianter som prøves:

| Variant | a | b | c | d | e | f | g | h |
|---|---|---|---|---|---|---|---|---|
| **Kantkopi** | a | b | c | d | e | e | e | e |
| **Speil** | a | b | c | d | e | c | b | a |

Speil passer startstillingen: på 8×8 står tårn, springer og løper på a, b, c og speilet på h, g, f. Linje a–e gjør nøyaktig det 5×5-botten kjenner (T, S, L, D, K).

### Justeringer som prøves før vi velger

| # | Justering | Hva den gjør |
|---|---|---|
| 1 | **Fyll lite trente ruter** | Samme regel som i plan 008: en vekt som har flyttet seg mindre enn halvparten av det som er vanlig for brikken (sammenlignet med M0), erstattes av snittet av naborutene som er trent. Gjøres på 5×5-hjernen før utvidelsen. Dette ga best snitt på 6×6 |
| 2 | **Glidende midt** | De fire midtradene får en glidende overgang mellom raden under og raden over, så hjernen ser at et steg fremover er et steg fremover. Uten dette ser rad 3, 4, 5 og 6 helt like ut |
| 3 | **Dempede brikkesignaler** | Brikkevektene ganges med 10/16, forholdet mellom antall brikker per side. Prøves bare hvis målingen viser at vurderingene blir mer bastante enn på 5×5 |

### Hvilke varianter som måles

| Nr | Variant |
|---|---|
| 0 | Hjerne uten vekter (nullpunkt) |
| 1 | Kantkopi, ren kopi |
| 2 | Speil, ren kopi |
| 3 | Kantkopi + fylling |
| 4 | Speil + fylling |
| 5 | Speil + fylling + glidende midt |
| 6 | Speil + fylling + glidende midt + demping |

### Slik velger vi

- Hver variant spiller mot kildebotten på 8×8 (som spiller med 5×5-utsnitt). Først 200 partier per variant og kilde som sil, deretter 400 partier for de tre beste. Usikkerheten er omtrent ±5 prosentpoeng ved 400 partier.
- Kildene er de to 5×5-bottene med høyest 8×8-rating, slik at vi ikke velger ut fra én bot.
- Jeg måler i tillegg:
  - hvor bastante vurderingene er i de ti første trekkene, sammenlignet med originalen
  - hvor ofte partiene ender remis, og hvor lange de er
  - hvor mye tid et parti tar
- Varianten med best snitt velges. Er forskjellene mindre enn usikkerheten, velges den enkleste av de beste (færrest justeringer).
- Tallene for alle variantene står i rapporten før du ser fanen. Valget kan endres senere ved å bytte én innstilling i koden, som på 6×6.

## 2. 8×8-knappen blir en ekte lab

- Samme utseende og samme blokker som 5×5 og 6×6 (Konfigurer treningen, måling, tabell, stopp).
- Den gule meldingen «8×8 er bare et design» og låsingen fjernes. Knappen for andre brett er fortsatt grå mens en trening kjører (plan 009).
- **Utgangspunkt:** standard er 5×5-boten med høyest 8×8-rating, eller siste 8×8-bot du har trent. Du kan velge en annen.
- **Motstander:** som på 6×6, en frosset bot som du velger.
- **Slik lærer botten:** som på 6×6. Den spiller mot motstanderen med noen tilfeldige trekk, lærer av hvert parti, og lager en ny bot når den slår motstanderen i en måleblokk på 100 partier.
- **Sikkerhetsstopp** og tidsgrenser: samme som 6×6. Partiene stopper etter 200 halvtrekk, som i dag på 8×8.

## 3. Navn og plass i Treningsbotter

- Botter fra 8×8-laben heter **8M0, 8M1, 8M2 …** (nummereringen er felles for 8×8-bottene).
- De vises i Treningsbotter med merket «8×8-hjerne» og kilden de ble utvidet fra, og sorteres etter 6×6-bottene.
- **Startrating:** den første ratingen på 8×8 er kildebottens 8×8-rating, merket «Utvidet fra M35 (…)». Ekte rating måles i Turnering 8×8.
- Alle vektene og rutinene som laster bottene bruker bottens egen nettstørrelse. Det unngår at en 8×8-hjerne leses som en 5×5-hjerne.

## 4. Hvor 8×8-bottene kan spille

| Sted | Regel |
|---|---|
| Turnering 8×8 | Kan være med, spiller med sin egen hjerne |
| Duell (bot mot bot og Meg mot bot) på 8×8 | Kan velges |
| Alt på 5×5 og 6×6 | Skjult, kan ikke velges |
| Dybde | Bare D0. D1 for 8×8-hjerner kan tas i en egen plan |

## 5. Eksport

8×8-hjerner kan ikke eksporteres til AvaChess i denne planen. Eksportformatet må få 842 inntak og egen brettkoding, og det avtales med AvaChess først. Spørsmålet legges i `docs/avachess-hjerneeksport.md` sammen med 478 fra 6×6.

## Hastighet og risiko

- **Regelmotoren er den største risikoen.** chess.js er tregere enn 6×6-motoren. En 8×8-botten prøver hvert av omtrent 30–35 lovlige trekk i hvert halvtrekk, og et parti kan ha 200 halvtrekk. Anslag: 1–3 sekunder per treningsparti. Jeg måler det **før** fanen bygges.
- Blir det for tregt, stopper jeg etter oppdrag A og viser deg tallene. Da kan neste steg bli en egen raskere 8×8-motor, som er en større jobb og får egen plan.
- **Gjentakelsesmerkene** (64 ruter + 5 summer) krever stillingsnøkler. Jeg måler hva de koster. Blir det dyrt, beholdes de 842 inntakene, men merkene settes til null i treningen, og vi tar det som avvik i rapporten.
- **Mange remis.** Nesten like gode botter spiller ofte remis i lange partier. Kravet «60 av 100 poeng» teller remis som en halv, så det kan bli vanskelig å nå. Fremdriften viser derfor remisandel og snittlengde. Endring av kravet tas i en egen plan, slik avtalt for 6×6.
- Tilfeldige trekk slår hardere ut i lange partier (se plan 008, avklaring 4).
- Hjernen er 60 % større enn på 6×6. Hver bot tar omtrent 0,5 MB i nettleserens lager.

## Det som ikke endres

- 5×5 Treningslab, 5×5-bottene og ratingene deres.
- 6×6-laben og 6×6-bottene.
- Hvordan 5×5-botter spiller på 8×8 med utsnitt, og alle eksisterende 8×8-ratinger.
- Eksportformatet.
- Treningstilstanden (Adam og minne) lagres ikke mellom økter, som på 6×6.

## Slik bygges og kontrolleres det

Jeg planlegger og går gjennom, Haiku-agenter koder, i to oppdrag med et stopp imellom.

1. **Oppdrag A:** 8×8-hjernen, utvidelsen med variantene, og spill med 8×8-hjernen i `matchRunner`. Typesjekk.
2. **Min måling:** varianttabellen, fart per parti og kostnaden for gjentakelsesmerker. Utvidelsen testes først for identitet, slik at en 5×5-hjerne og dens utvidelse gir samme verdi på en stilling der de ekstra rutene er tomme. **Stopp her, jeg viser deg tallene.** Er farten uakseptabel, går vi ikke videre uten ny plan.
3. **Oppdrag B:** trening (`trainerCore8x8.ts`), 8×8-labben, navn og plass i Treningsbotter, Turnering og Duell. Typesjekk.
4. Kontroll i nettleseren, med sikkerhetskopi av bottene og Firestore sperret:
   - en kort trening, med lavere krav bare under prøven, lager en ny 8×8-bot med riktig navn og merke
   - 5×5-bottene og 6×6-bottene og ratingene deres er uendret etterpå
   - 8×8-bottene vises bare på 8×8
   - Duell 8×8 mellom en 8M-bot og kilden går gjennom hele partiet
   - stopp underveis beholder bottene som er laget
   - bytte av brett er grått mens treningen går
5. Jeg viser deg fanen på localhost:3100.
6. Commit og push etter ditt ja.

## Resultat av oppdrag A og målingene (17.11.2026)

Oppdrag A er ferdig og typesjekk går rent. Ikke committet.

**Utvidelsen bevarer kunnskapen.** Ren kopi (kantkopi, uten fylling og demping) gir nøyaktig samme verdi som 5×5-hjernen (avvik 0) på stillinger der de nye rutene er tomme.

**Avvik fra planen**
- **Ingen bot har 8×8-rating ennå.** Kildene ble derfor valgt etter 6×6-rating: M29 (524) og M35 (480). Standard startbot i fanen blir bot med høyest 8×8-rating, ellers høyest 6×6-rating, ellers høyest 5×5-rating.
- **Skanning av gjentakelsestrekk er slått av** (`SCAN_REPETITION_MOVES_8X8 = false`). Med skanning tok et halvtrekk 70–150 ms, fordi hver kandidat må lage alle sine svar med chess.js. Uten tar det omtrent 8 ms. Inntakene 773–836 og 837/838 er derfor 0. Gjentakelsesstatus (771, 772) og summene 840/841 er med, og 839 er alltid 0.
- **Kildebotten er et dårlig sammenligningsgrunnlag.** Hjernen uten vekter vinner 61–65 % mot 5×5-bottene som spiller med utsnitt på 8×8. Utsnittsmetoden er altså svak. Jeg målte derfor også mot en hjerne uten vekter, for å se hva overføringen faktisk gir.

**Fart.** Omtrent 8 ms per halvtrekk for 8×8-hjernen (omtrent 5 ms regelmotor, 5 ms vurderinger). Et parti på 120 halvtrekk tar omtrent 1 sekund. Målt parti mot en 5×5-bot tar 2,5–4 sekunder (14 prosesser samtidig). Treningen kommer i tillegg med læring, så jeg regner med 2–4 sekunder per treningsparti.

**Varianter.** Poengandel (hele partiet, remis = ½) for 200 partier hver, ±3–4 poeng:

| Nr | Variant | mot M35 | mot M29 | mot hjerne uten vekter |
|---|---|---|---|---|
| 0 | Hjerne uten vekter | 64,5 | 61,5 | (50) |
| 1 | Kantkopi, ren kopi | 65,3 | 65,8 | |
| 2 | Speil, ren kopi | 64,3 | 53,8 | |
| 3 | Kantkopi + fylling | 64,8 | 68,0 | |
| 4 | Speil + fylling | 67,5 | 71,0 / 73,0 | 70,0 |
| 5 | Speil + fylling + glidende midt | 64,8 | 54,5 | |
| 6 | Speil + fylling + glidende midt + demping ×0,625 | 77,8 | 74,0 / 74,8 | 84,3 |
| 8 | Speil + fylling + demping ×0,625 | | 78,0 | 78,3 |
| 9 | Speil + fylling + glidende midt + demping ×0,4 | | 75,5 | 79,3 |
| 10 | Speil + fylling + demping ×0,4 | | 82,0 | 82,3 |

- Dempingen er det som løfter resultatet. Uten demping er alle varianter omtrent som hjerne uten vekter. Det passer med at 8×8 har 16 brikker per side mot 10, så signalene inn blir for sterke.
- **Valgt: variant 10** (speil, fylling, demping ×0,4). Den har best sum og færrest justeringer blant de beste. Glidende midt ga ingen sikker gevinst. Valget ligger i `EIGHT_EXPANSION_OPTIONS` og kan endres.
- Dempingsfaktoren er ikke finjustert (0,625 og 0,4 er målt). En enda sterkere demping kan være bedre.
- Remisandelen sank fra omtrent 50 % uten demping til 15 % med demping. Kravet om 60 av 100 poeng bør derfor ikke bli like vanskelig å nå som fryktet, men det er ikke målt i trening.

## Resultat av oppdrag B (17.11.2026)

Bygget og prøvd i nettleseren på localhost:3100 (Firestore sperret, bottene sikkerhetskopiert og gjenopprettet etterpå). Ikke committet.

- **Fanen:** 8×8-knappen i Treningslab er en ekte lab, samme design som 6×6. Design-meldingen og låsingen er fjernet. Startbot er siste 8M-bot, ellers 5×5-boten med høyest 8×8-, 6×6- eller 5×5-rating (i den rekkefølgen).
- **Trening:** en kort prøve (krav 10 %, blokk på 6 avgjorte partier) laget 8M0 (31 lite trente ruter fylt) og 8M1 i 28 sekunder. Omtrent 2 sekunder per parti, snittlengde 173 halvtrekk, og omtrent halvparten av partiene endte remis. Begge botene ble lagret i Treningsbotter med merket «8×8-hjerne · fra M29» og «Ikke aktuell» på 5×5 og 6×6.
- **Duell 8×8:** 8M1 mot 8M0, 20 partier uten feil (13 matt, 5 tre like stillinger). 5×5-listene viser ingen 6M- eller 8M-botter, og 8×8-listen viser bare 8M-botter (ikke 6M).
- **Turnering:** 8×8-botter vises og er merket «Spiller bare på 8×8». Et fullt turneringsløp med 8M-botter er ikke kjørt. «Se partiene» er slått av på 8×8.
- **Meg mot bot** er utvidet til 8×8-hjerner (842 inntak bruker egen trekkvelger), men er ikke prøvd i nettleseren.
- **Typesjekk og bygg** går rent.

**Ikke gjort / ikke prøvd:** treningstilstand mellom økter, D1 for 8×8-hjerner, eksport, bytte brett mens treningen kjører, turneringsløp og Meg mot bot på 8×8 med 8M-botter. «Se partiene» i Turnering bruker 5×5-motoren uansett brett og ser ut til å være feil også for 6×6 (fantes fra før).

## Valg jeg har tatt (si fra hvis du vil annerledes)

- Kilden er en **5×5-bot**, ikke en 6×6-bot. 6×6-bottene dine er trent lite og er ikke målt ennå. Å utvide fra 6×6 kan tas senere.
- **D0 bare** for 8×8-hjerner i denne planen.
- **Ingen eksport** ennå.

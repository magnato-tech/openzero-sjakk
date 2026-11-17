# Plan 008: Egen fane «6×6 Treningslab» med utvidet 6×6-hjerne

**Status:** Committet 17.11.2026. Fanen står som egen fane til plan 009 er godkjent
**Dato:** 17. november 2026
**Gjelder:**
- Hjernen: `mlpNetwork.ts` (inntaksstørrelse som valg) og en ny fil for 6×6-hjernen
- Ny fane: `SixBySixTrainingLabView.tsx` og `trainerCore6x6.ts`
- `App.tsx`
- Treningsbotter: `labTournamentBots.ts` og `LabBotsManagerView.tsx`
- Spill på 6×6: `matchRunner.ts`, Turnering og Duell (bot mot bot)

## Problem

All trening skjer på 5×5. På 6×6 bruker bottene en 5×5-hjerne som ser brettet gjennom fire overlappende 5×5-utsnitt. Hjernen ser derfor aldri hele brettet og lærer aldri av partier på 6×6.

## Løsning i korte trekk

1. Vi lager en **ekte 6×6-hjerne** som ser alle 36 rutene samtidig.
2. 6×6-hjernen starter med kunnskapen fra en 5×5-bot du velger. Vektene kopieres inn, og brettet utvides med **en rad og en linje**.
3. 6×6-hjernen trenes videre bare på 6×6, i en ny fane. Botten får eget navn, og 5×5-bottene røres ikke.

## 1. Slik utvides hjernen fra 5×5 til 6×6

Hjernen har tre deler:

- **Øyet:** vektene fra inntakene inn til det første laget. Ser hver rute og hver brikke.
- **Tankene:** to lag med 128 + 128 nevroner.
- **Svaret:** én verdi fra −1 til +1.

Bare øyet endres. Tankene og svaret kopieres uendret.

Startstillingene viser hvilken rad og hvilken linje som er ny:

| | 5×5 | 6×6 |
|---|---|---|
| Linjer | a–e (T, S, L, D, K) | a–f (T, S, L, D, K, **L**) |
| Rader | 1 offiserer, 2 bønder, **3 tom**, 4 bønder, 5 offiserer | 1 offiserer, 2 bønder, **3 og 4 tomme**, 5 bønder, 6 offiserer |

### Grunnregelen: ren kopi

- **Ny linje f** får en kopi av det øyet vet om linje **e**, som er nabokanten.
- **Den tomme midtraden dobles.** Både rad 3 og rad 4 på 6×6 får en kopi av 5×5-ens midtrad. Rad 1 og 6 er fortsatt baklinjer, og bøndene forvandles på siste rad slik de er vant til.
- Det øyet vet om hvem som er i trekket, 50-trekksregelen og gjentakelse, kopieres uendret.

### Fire justeringer som prøves før vi velger

Ren kopi har tre kjente svakheter:

- Hjernen ser ingen forskjell på rad 3 og 4, eller på linje e og f.
- 6×6 har 24 brikker mot 20 på 5×5, så signalene inn til hjernen blir sterkere.
- Noen brikke-rute-vekter er nesten ikke trent på 5×5. Det gjelder mest løperen: begge løperne på 5×5 står på samme feltfarge, så løperen har nesten aldri stått på den andre fargen. På 6×6 har hver side en løper på hver farge. Se avklaring 7.

Derfor bygges utvidelsen med fire innstillinger, og målingen avgjør hvilke som brukes:

| # | Justering | Hva den gjør |
|---|---|---|
| 1 | **Myk overgang i midten** | Rad 3 får 85 % fra 5×5-ens midtrad og 15 % fra rad 2. Rad 4 får 85 % fra midtraden og 15 % fra 5×5-ens rad 4. Hjernen ser da at et trekk fra rad 3 til 4 er et steg fremover. Hvit og svart behandles likt |
| 2 | **Myk overgang på linje e** | Linje e får 85 % fra 5×5-ens linje e og 15 % fra linje d. Linje f er ren kopi av e. Da er f kanten, og e ligger litt lenger inn |
| 3 | **Dempede brikkesignaler** | Alle brikkevektene ganges med 10/12, som er forholdet mellom antall brikker per side. Prøves bare hvis målingen viser at vurderingene er mer bastante enn på 5×5 |
| 4 | **Fyll lite trente ruter** | Gjøres på 5×5-hjernen før den utvides. Hver brikke-rute-vekt sammenlignes med M0, som er hjernen før trening. Har vekten flyttet seg mindre enn halvparten så mye som det som er vanlig for brikken, erstattes den med snittet av samme brikke på naborutene som er trent. Finnes ikke M0, brukes regelen bare på løperen på «feil» feltfarge |

Slik velger vi:

- Hver variant spiller 400 partier på 6×6 mot 5×5-originalen (som spiller med utsnitt). Med 400 partier er usikkerheten omtrent ±5 prosentpoeng.
- Jeg måler fire ting i tillegg til resultatet:
  - hvor bastante vurderingene er i de ti første trekkene, sammenlignet med originalen på 5×5
  - hvor ofte botten flytter mellom «tvillingruter» (rad 3 og 4, linje e og f)
  - hvor mange partier som ender med remis ved gjentakelse
  - hvor ofte botten bruker løperen på den feltfargen den ikke kjenner fra 5×5
- Varianten med best resultat velges. Er forskjellene mindre enn usikkerheten, velges myk overgang og fylling (1, 2 og 4), så lenge målingen ikke har vist noen ulempe med dem.
- Tallene for alle variantene står i rapporten før du ser fanen.

## 2. Ny hovedfane «6×6 Treningslab»

Fanen ligger i menyen rett etter «5×5 Treningslab». 5×5-laben endres ikke.

### Blokken «Konfigurer treningen» (samme mal som plan 003)

| # | Valg | Innhold |
|---|---|---|
| 1 | Utgangspunkt | **Ny rekke:** velg en 5×5-bot som utvides til 6×6. Standard er botten med høyest rating på 6×6, og i dag er det M35 (529 på 6×6, målt i 50 partier). M35 er også best på 5×5 (foreløpig 679). Hver bot i listen viser 6×6-ratingen og antall 6×6-partier den har spilt. **Fortsett rekke:** velg den nyeste 6×6-botten |
| 2 | Første motstander | Samme bot som utgangspunktet. Etter hver ny bot blir den nye versjonen neste motstander |
| 3 | Dybde D | D0. D1 vises grått med «Kommer i egen plan» |
| 4 | Antall nye botter | 1, 3, 5 eller 10 (standard 1) |
| 5 | Krav for ny bot | 60 % seier av 100 avgjorte partier, med samme advarsel som på 5×5 hvis du endrer 60 % |
| 6 | Sikkerhetsstopp | Stopp hvis ingen ny bot er laget etter 20 000 partier |
| 7 | Hastighet og visning | «Bare resultat (raskt)» (standard) eller «Se partiene» med 6×6-brett |
| 8 | Oppsummering | For eksempel «Ny 6×6-rekke utvidet fra M26 · D0 · lager 5 nye botter · ny bot ved ≥ 60 % av 100 avgjorte partier» |
| 9 | **Start** | Stor gul knapp, som blir rød «Stopp» mens treningen går |

### Slik lærer botten

- Samme læringsmetode som på 5×5. Kandidaten spiller mot den frosne versjonen og lærer av hvert trekk og av utfallet: vant, remis eller tapte.
- Reglene er som ellers på 6×6: 150 halvtrekk, remis ved for lite materiell, gjentakelse og 50-trekksregelen.
- Når kandidaten vinner minst 60 % i en måleblokk, lagres en ny bot.
- **Tilfeldige trekk:** Kandidaten gjør noen tilfeldige trekk mens den trener, som på 5×5. En 6×6-bot arver treningsmengden fra 5×5-botten den ble utvidet fra. For en godt trent bot betyr det 3 % tilfeldige trekk fra start, ikke 20 %.

### Fremdrift, tabell og stopp

Disse virker som i plan 003:

- Nye botter lagres automatisk.
- Stopp beholder bottene som allerede er laget.
- Treningstilstanden lagres for seg selv, så 5×5-laben ikke påvirkes.

I tillegg viser fremdriften **snittlengden på partiene** og **andelen remis** i måleblokken. Se avklaring 4 nedenfor.

## 3. Navn og plass i Treningsbotter

- Den første botten i en rekke heter for eksempel **«6M0 (fra M26)»**. Det er den utvidede hjernen før trening. Deretter kommer 6M1, 6M2 og så videre.
- Numrene er felles for alle 6×6-botter. Starter du senere en ny rekke fra en annen 5×5-bot, får den neste ledige nummer, for eksempel «6M3 (fra M33)».
- Bottene vises i Treningsbotter med merket **«6×6-hjerne»** og D0.
- **Rating:**
  - Bottene står som «Ikke målt» til de er målt i en 6×6-turnering. 5×5-ratingen arves ikke.
  - Foreløpig startrating (plan 004) brukes for 6×6-rekken når den har målte 6×6-botter.
  - Før det er utgangspunktet 6×6-ratingen til 5×5-botten den ble utvidet fra, hvis den finnes. For «6M0 (fra M35)» er det 529 (foreløpig).
  - **Sammenligningen:** 5×5-bottene har allerede 6×6-rating fra partier med utsnitt (de fleste har 96 partier, M35 og M36 har 50). Ratingen til 6M0 målt i turnering sammenlignes med ratingen til botten den ble utvidet fra. Det viser direkte hva den ekte 6×6-hjernen gir.
- Barnebottene er fortsatt alltid 100.

## 4. Hvor 6×6-bottene kan spille

| Sted | 6×6-botter |
|---|---|
| Turnering 6×6 og Duell 6×6 (bot mot bot) | Ja. Spiller med den ekte 6×6-hjernen |
| Duell «Meg mot bot» | Nei. Den modusen har bare 5×5 og 8×8 i dag |
| Dybde | Nei. Fanen sammenligner D0 med D1, og 6×6-bottene har bare D0 |
| 5×5 og 8×8 | Nei. De skjules der, slik D1 ble skjult der den ikke virket |
| 5×5-botter på 6×6 | Uendret. De spiller med fire utsnitt som i dag, så de kan møte 6×6-bottene i samme turnering |

## 5. Eksport

En 6×6-hjerne har et annet format enn 5×5-hjernen, så den kan ikke eksporteres til AvaChess ennå. Fanen Eksport viser fortsatt «6×6 kommer senere».

Jeg legger til et nytt spørsmål i kontrakten (`docs/avachess-hjerneeksport.md`): «Kan AvaChess ta imot en 6×6-hjerne? Den har 478 inntak i stedet for 335.»

## Tekniske avklaringer

Disse kom fram i en ekstern gjennomgang av planen 17.11.2026.

1. **Nettverket er rent tett, uten konvolusjon og pooling:** 335 inntak → 128 → 128 → 1 på 5×5, og 478 → 128 → 128 → 1 på 6×6. Utvidelsen gjør bare den første vektmatrisen bredere. Det finnes ikke noe grensesnitt mellom «øyet» og de tette lagene som må justeres.
2. **Det finnes ikke noe policy-hode.** Nettverket gir én verdi for en stilling. Botten velger trekk ved å prøve hvert lovlige trekk og vurdere stillingen etterpå. Nye trekk på 6×6 trenger derfor ingen egne vekter.
3. **478 er antall inntak, ikke antall trekk:** 12 brikketyper × 36 ruter = 432, pluss 5 tellere, 36 gjentakelsesmerker (ett per rute) og 5 gjentakelsessummer. Planen sa først 467. Det var feil, fordi gjentakelsesmerkene følger antall ruter (25 på 5×5, 36 på 6×6).
4. **Tilfeldige trekk slår hardere ut i lange partier.** Måleblokken er de samme partiene som treningen, så kandidaten spiller med tilfeldige trekk mens den frosne motstanderen spiller uten.
   - Med 3 % tilfeldige trekk og 25 egne trekk er 47 % av partiene uten et eneste tilfeldig trekk. Med 50 egne trekk er det 22 %.
   - Kravet på 60 % er derfor strengere på 6×6 enn på 5×5 hvis partiene blir lengre. Snittlengden på partiene vises i fremdriften, så vi ser hvor mye dette betyr.
   - Kravet på 60 % av 100 beholdes i denne planen. Når en kandidat aldri når kravet, tar vi det i en egen plan.
5. **En like god kandidat når 60 av 100 i omtrent 3 % av måleblokkene.** Det er likt på 5×5 i dag. Ratingen settes ikke av treningen, men måles i turnering etterpå.
6. **Utgangen bruker tanh.** Sterkere signaler kan derfor gi vurderinger nær −1 og +1, der hjernen lærer saktere. Det er grunnen til justering 3 og målingen av hvor bastante vurderingene er.
7. **Løperen er lite trent på den ene feltfargen.** På 5×5 starter begge løperne på samme farge (c1 og c5). Jeg målte 17.11.2026 hvor langt vektene har flyttet seg fra startverdiene i M0:

   | Bot | Løper på startfargen (hvit / svart) | Løper på den andre fargen (hvit / svart) | Ruter på den andre fargen som aldri er trent (av 12) |
   |---|---|---|---|
   | M26 | 0,60 / 0,52 | 0,15 / 0,10 | 8 / 8 |
   | M33-Kand | 1,08 / 0,99 | 0,52 / 0,25 | 3 / 6 |

   - Vektene er ikke helt døde. En bonde kan forvandles til løper, og det skjer av og til når kandidaten gjør tilfeldige trekk.
   - En vekt som aldri er trent, er ikke null. Den har en tilfeldig startverdi som er omtrent like stor som en trent vekt. Botten ser altså «noe tilfeldig» på ruten, ikke en løper.
   - Andre brikker har også ruter som aldri er trent. M26 har 9 slike for hvit springer, mens M33-Kand nesten ikke har noen. Derfor gjelder justering 4 alle brikker, ikke bare løperen.
   - Bønder på første og siste rad er aldri trent. Det er riktig, for der kan en bonde ikke stå, heller ikke på 6×6.
   - Samme svakhet gjelder trolig når 5×5-botter spiller på 6×6 og 8×8 med utsnitt i dag. Det er ikke målt.

## Hastighet

En 6×6-hjerne gjør én vurdering per stilling, mens utsnittene gjør fire. Partiene er likevel lengre og har flere trekk enn på 5×5. Jeg regner med at treningen går omtrent 1,5–2 ganger tregere enn på 5×5, og jeg måler den faktiske farten før commit.

## Det som ikke endres

- 5×5 Treningslab, 5×5-bottene og ratingene deres.
- 5×5-hjernen og eksportformatet for 5×5.
- Hvordan 5×5-botter spiller på 6×6 og 8×8.

## Slik bygges og kontrolleres det

1. Bygges i to oppdrag til Haiku-agenter:
   - **A:** 6×6-hjernen, utvidelsen fra 5×5 med de fire innstillingene, og spill med 6×6-hjernen i Turnering og Duell.
   - **B:** fanen 6×6 Treningslab.
2. Typesjekk etter hvert oppdrag.
3. Kontroller, med sikkerhetskopi av bottene og Firestore sperret:
   - **Utvidelsen bevarer kunnskapen:** variantene prøves som beskrevet under «Fire justeringer som prøves før vi velger». Den valgte varianten skal spille omtrent jevnt med 5×5-originalen på 6×6, og klart bedre enn en hjerne uten vekter.
   - En kort trening, med lavere krav bare under prøven, lager en ny 6×6-bot med riktig navn og merke.
   - 5×5-bottene og ratingene deres er uendret etter treningen.
   - 6×6-bottene vises på 6×6 og er skjult på 5×5 og 8×8.
   - Stopp underveis beholder bottene som er laget.
   - Måling av fart.
4. Jeg viser deg fanen på localhost:3100.
5. Commit og push etter ditt ja.

## Resultat av prøvene (17.11.2026)

**Utvidelsen:** hver variant spilte 400 partier på 6×6 mot 5×5-originalen (som spiller med utsnitt). Tallene er poengandel:

| Variant | M35 | M26 | Snitt |
|---|---|---|---|
| Hjerne uten vekter | 10,6 | 9,6 | 10,1 |
| Ren kopi | 41,5 | 70,3 | 55,9 |
| Myk midt | 49,6 | 43,1 | 46,4 |
| Myk midt og linje e | 54,8 | 60,9 | 57,9 |
| Bare fylling | 77,1 | 45,4 | 61,3 |
| Fylling og myk midt/e | 59,4 | 50,5 | 55,0 |
| Fylling, myk midt/e og demping | 58,9 | 51,7 | 55,3 |

- Ingen variant er best for begge botter. Forskjellene mellom botene er større enn forskjellene mellom variantene.
- **Valgt: bare fylling** (best snitt). Den er et høyvarians-valg: 77 % for M35 og 45 % for M26. Valget står i `SIX_EXPANSION_OPTIONS` i `sixBySixBrain.ts` og kan endres uten å røre resten.
- Alle utvidede hjerner er klart bedre enn en hjerne uten vekter (10 %). Kunnskapen fra 5×5 følger altså med.

**Treningen:** en kort prøvetrening i fanen (M35 som utgangspunkt, krav satt ned for prøven) laget 6M0 (fra M35) og 6M1. 6M0 vant 80 % mot M35 i Duell på 6×6 (82 partier). Alle 46 5×5-botter og ratingene deres var uendret etter prøven. Testbottene er fjernet igjen.

**Fart:** omtrent 0,5 sekund per treningsparti i en nettleserprøve uten visning (5×5 er raskere). 5×5-hjernen regner like raskt og bit for bit som før.

**Avvik fra planen:**
- Treningstilstanden (Adam og erfaringsbuffer) lagres ikke mellom økter ennå. Neste Start fortsetter fra siste lagrede bot.
- Kontrakten med AvaChess (`docs/avachess-hjerneeksport.md`) er ikke oppdatert med spørsmålet om 478 inntak ennå.
- Turnering på 6×6 med 6M-botter og «Se partiene» i Turnering på 6×6 er ikke prøvd i nettleseren. Trinn-for-trinn-visningen i Turnering ser ut til å være bygget bare for 5×5.

# Plan 039: Utviklingsplan for OpenZero v0.3 (sjakkfakta som inntak)

**Status:** Utkast 19.11.2026, ikke bygget. Venter på ditt ja.
**Grunnlag:** Produktdokument v0.3 (Claude Docs, «OpenZero – Produktdokument v0.3»). Erstatter plan 038 (pilot), som er utdatert.
**Gjelder:** ny faktamodul, nye inntakssett og nett, treningskjører, måling og til slutt integrasjon i appen. Dagens botter, trening og ratinger røres ikke.

## Navn og avgrensning: design V1M (19.11.2026)
Det nye designet heter **V1M**. Ingen av de eksisterende botene (5M, 6M, 8M) og ingen av deres ratinger berøres. All ny oppførsel ligger bak et valg som bare V1M-nett har slått på (egenskaper på nettet: inntakssett og mattregel). Eksisterende kode oppfører seg uendret når egenskapene mangler, og det kontrolleres med en identitetstest.

**Mattregel i V1M (regel, ikke verdi):** finnes et trekk som gir matt, velges det før nettet og støyen er med. D0-velgeren i dag kan overse matt i ett trekk (målt 11–17 % for trente 5×5-botter, 0 % for tilfeldig bot), fordi nettverdier nær 1,0 pluss støy slår matt (1,0). V1M bruker mattregelen i trening, spill og måling. Sjakk-fakta (siden i trekket i sjakk, antall sjakkgivere, antall lovlige svar) legges til grunnstrukturen som regelfakta. Faktisk matt gir alltid maksimal verdi (±100) og identifiseres alltid korrekt, og sjakk gis ikke samme verdi som matt.

**Dominansbalanse og dynamisk profylakse er alltid tilgjengelige (presisert 19.11.2026):** de er en del av grunnmodellen, ikke moduler. Balansen videreføres fra forrige stilling og oppdateres når motstanderen gjør et trekk (inkrementelt), og gir et kontinuerlig bilde av motstanderens angrep, dominans og trusler mot våre brikker og kongen. For hvert kandidattrekk regnes bare endringen i trusselbildet ut. **Trusselbildet** er hva motparten kunne gjort hvis det fortsatt var hans tur (hvilke av våre brikker og felter han angriper, hvilke slag han lovlig kunne tatt, antall lovlige trekk per brikke). Det regnes fra de samme objektive faktaene (angrep og lovlige trekk for siden som ikke er i trekket, som faktamodulen allerede gir) uten å undersøke mottrekk, og oppdateres før noe av våre trekk analyseres. Dette er ikke søk: søk (å undersøke motstanderens mottrekk etter hvert av våre kandidattrekk, D1) finnes ikke i grunnmodellen. Modellen lærer betydningen av informasjonen, ikke om den skal beregnes. Det finnes ingen læring av når analyse skal aktiveres og ingen egen nettverksutgang eller beregningsbudsjett for dette.

**Konsekvens for forsøket:** kontrollløpene som kjører nå (dagens design, uten mattregel) er referansen «dagens design». V1M-K (dagens inntak, men V1M-regler) er en egen kontroll. Sett A–E sammenlignes mot V1M-K, og panelet er de uendrede eksisterende botene.

## All trening skjer i appen (19.11.2026)
Magnar trener selv, og all trening skjer i appen, ikke i skript utenfor nettleseren. Jeg designer og bygger, men starter ingen treningsløp. Skriptene i `C:OpenZero-treningskript` (run5, eval5) brukes ikke til trening. Konsekvensen er at V1M må inn i appen før det kan trenes:
- **Bot og nett:** `LabTournamentBot` får `featureSet` og designmerket 5MV2 (designet heter V1M i dokumentene, botene heter 5MV2-<n>, med 5MV2-0 som startbot); `createNetForBot` og `createNetForBotOnBoard` bygger nettet etter settet. Lagring av vekter per bot har egen lengde og fungerer allerede for andre størrelser.
- **Treningslab:** samme lab og samme skjerm (ingen ny lab og ingen egen treningslinje). Valg av design ved ny trening (Dagens, V2 sett A–D, senere E). En ny V2-trening starter fra tilfeldige vekter, eller fra en lagret V2-bot (som i dag kan man fortsette fra valgt bot). Vanlige 5M-botter kan ikke være start for V2 (ulik nettstørrelse, ingen overføring av vekter). Treneren og sjekkpunktene støtter allerede settet (bit-identisk for Dagens).
- **Turnering, Duell, Monrad og Treningsbotter:** V1M-botene vises og kan velges (egen kategori, navn 5MV2-<n>: 5MV2-0 er startboten, deretter 5MV2-1, 5MV2-2 og så videre), og spiller med riktig koder (trekkvelgerne bruker nettets eget sett).
- **Måling** skjer i appen med Monrad og Turnering mot de uendrede botene.
- Eksisterende 5M/6M/8M-trening og -botter berøres ikke (identitetstest).

**Byggetrinn for appintegrasjon (etter kartlegging 19.11.2026, tilpasset: samme lab, ingen egen linje):**
1. **Motor:** refId-prefiks i `trainerCore.ts` (intern id `MV2-<n>`, vist som 5MV2-<n>) slik at startboten 5MV2-0 ikke kolliderer med M0; prefikset lagres i sjekkpunktet. Dagens oppførsel bit-identisk.
2. **Lab leser sjekkpunktets sett:** ved oppstart opprettes laben med samme `featureSet` som det lagrede sjekkpunktet (restore kaster ellers). Vektlengdesjekk i stedet for stille tilfeldige vekter.
3. **Bot:** `featureSet` på `LabTournamentBot`; `createNetForBot`, `frozenRefToTournamentBot`, `extractBotsFromLabCheckpoint` (også kandidat-id), `getBotTags`, `canBotPlayOnBoard` (V2 kun 5×5 først), probe-suiten med `encodeStateForNet`; botlisten beholder V2-botene ved oppstart og terskelen på 23 botter justeres.
4. **Filter og visning:** merke 5MV2 i botlistefilter, turneringstabell, Monrad, Treningsbotter og Duell; barnebotter lages alltid fra en K-bot; fargevalg og bufferstørrelser (`INPUT_DIM` til største inntak) rettes.
5. **Treningslab-UI:** valg av design (sett) ved ny trening, startbotlisten filtrert på sett, `encodeStateToTensor` i live-visning byttes til `encodeStateForNet`; Firestore-synk hoppes over for V2. V2-botene utelates fra dagens AvaChess-eksport (det gamle formatet forutsetter 59 649 vekter). Lykkes V2, skal de kunne eksporteres til AvaChess i et nytt format, som lages senere.
Standardvalg (kan endres): sett A–D velges ved ny trening, én V2-linje om gangen (settet lagres i sjekkpunktet), 5×5 med D0 og D1, rating «ikke målt» til Monrad/Turnering har målt den, alt lagres lokalt i IndexedDB, ingen A/B og ingen turneringstrente varianter for V2, seed kan velges.

## Hva som bygges (fra produktdokumentet)
- **Grunnstruktur = bare fakta som alltid er riktige**, regnet fra reglene alene: angrep per felt og side (med blokkerte linjer), hver brikkes lovlige trekk og faktiske angrep, romlig potensial fra egen rute på tomt brett, latent angrep (egne brikker som gjennomsiktige, røntgen), kongens og bøndenes geometri (nabofelter, vei mot forvandling), dominansklasse 1–4 (følger av antall angripere).
- **MVP 1.0 = grunnmodellen:** dominansbalanse med kongesikkerhet og trusselbilde (dynamisk profylakse), alltid tilgjengelig, uten søk.
- **Valgfri senere utvidelse (ikke i MVP 1.0), som valgfrie tillegg på samme måte som D1, D2 osv.:** to opsjoner: (1) materialkalkulasjon på ett avgrenset felt (lokal avbytteanalyse), (2) materialkalkulasjon på flere steder samtidig der sjakk og mattrusler inngår. Opsjon 2 er den taktiske analysen av tvungne sekvenser. Sjakk og mattrusler (også om motstanderen har matt i ett trekk), tvungne svar på sjakk, slag og gjenslag med materiellkalkulasjon (inkluderer lokal avbytteanalyse og minoritetsdominans, klasse 5, vurdert med botens egen verdimodell), og kombinasjoner av sjakk, slag og andre tvungne trekk. Bygger på dominansbalansen og trusselbildet og er ikke en generell søkemotor. Kostnaden må måles siden også tvungne sekvenser kan ha mange forgreninger.
- Ingen brikkeverdier, ingen påstand om verdi, ingen overføring av vekter. Botten lærer verdier selv.
- Inkrementell evaluering: bare endringen regnes ut, med full utregning som fasit.

## Det vi bygger på i koden (finnes allerede)
- `fiveByFiveEngine.ts`: stilling, lovlige trekk, `encodeStateToTensor` (335 inntak).
- `mlpNetwork.ts`: `SizedMlpValueNetwork` og `AdamOptimizer` med valgfri inntaksstørrelse (brukt av 6×6).
- `trainerCore6x6.ts`: mønster for en trener med egen inntaksstørrelse. `trainerCore.ts` er 5×5-treneren.
- `C:\OpenZero-trening\skript` (`run6.mts`, `eval6.mts`, `orkestrator.mjs`): trening og måling utenfor nettleseren, lagring på lokal disk.
- `monradRunner.ts` og kalibrerte botter (5M0 = 100, barnebotter som anker): måling av rating.

## Faser

### Fase 0: Kontroll og målestokk (ca. 0,5 dag)
- Fast referansepanel for 5×5 fra Monrad-målingene (5M0 = 100 og 3–4 botter med kjent rating), 150 partier per referanse, varierte åpninger, 200 halvtrekk.
- Headless måleskript for 5×5 (etter `eval6.mts`) som gir rating ± standardfeil.
- Kontrollløp K (dagens 335 inntak, fra tilfeldige vekter, 90 min, 2 frø) som viser hvor raskt en bot fra null stiger og hvor den flater ut.
- **Ferdig når:** kurve for K finnes med feilmargin, og skriptet gir samme rating to ganger på samme bot.

### Fase 1: Faktamodul (ca. 1 dag) — `chessFacts5x5.ts`
Rene funksjoner, ingen avhengighet til nett eller trening:
- `attackMaps(state)`: antall egne og motstanderens angripere per felt (glidere stoppes av brikker).
- `pieceFacts(state)`: per brikke i brikkens felt: romlig potensial, faktisk angrep, latent angrep, antall lovlige trekk.
- `geometryMaps(state)`: kongens nabofelter og bondens vei mot forvandlingsfeltet, per side.
- `dominanceClasses(state)`: klasse 1–4 per felt og side (avledet av attackMaps).
- `attackerTypeCount`: per felt og side, antall angripere av hver brikketype (bonde, springer, løper, tårn, dronning, konge), også på felt med egne og motpartens brikker. Angrepsrelasjonene mellom brikkene (hvem angriper og forsvarer hvem).
- **Tester (kreves før noe annet):** (a) ca. 20 håndregnede stillinger, (b) uavhengig fasit: for hvert felt, sett en dummy-brikke og tell slag med motorens egen trekkgenerator, sammenlignet mot det raske resultatet på 10 000 stillinger fra selvspill, (c) symmetri (speilet stilling gir speilet kart).
- **Ferdig når:** alle tester gir 0 avvik.

### Fase 2: Inntakssett og nett (ca. 0,5 dag)
- `FeatureSet`-register: K (335), A (+ angrepskart), B (A + brikkefakta), C (B + geometri), D (C + dominansklasser), E (D + angrepsrelasjoner: 300 angrepertyper per felt og side, pluss 300 dominansklasser delt på hvem som står på feltet; totalt 1435 inntak). Hvert sett har en id, en inntaksstørrelse og en koder.
- Normalisering (min beslutning): antall angripere deles på en fast maksverdi og klippes til 0–1; potensial og bevegelse deles på største mulige verdi på brettet.
- Nett: `SizedMlpValueNetwork` med inntaksstørrelsen til settet (to skjulte lag på 128, som i dag).
- **Test:** K er bit-identisk med dagens koder og nett (samme verdi på 1 000 stillinger).
- **Ferdig når:** alle sett koder uten feil og K matcher dagens.

### Fase 3: Treningskjører (ca. 0,5–1 dag)
- Generaliser treneren med innsprøytet koder og inntaksstørrelse (etter `trainerCore6x6.ts`). Samme læring (TD(0), Huber) og samme 60 %-regel for alle sett.
- Headless kjører i `C:\OpenZero-trening\skript` med: sett og frø som parametre, tidsgrense, lagring av alle generasjoner som f32 på lokal disk, logg (partier, steg, stillinger per sekund), automatisk gjenopptak.
- **Ferdig når:** et testløp på 2 minutter går for hvert sett uten feil og lagrer riktig.

### Fase 4: Inkrementell evaluering (ca. 1–1,5 dag, parallelt med fase 5)
- Brett: oppdater bare kart som endres (brikkens fra- og til-felt, åpnede og blokkerte linjer, kongens og bondens geometri).
- Nett: lagre første-lags-verdier (sum av inntak ganger vekter) for utgangsstillingen, legg til forskjellen per trekk. De to siste lagene regnes om.
- Kandidattrekk starter alltid fra lagrede verdier for utgangsstillingen (ingen kjede, ingen drift). Treningsstillinger regnes helt på nytt hvert N-te trekk.
- **Tester:** full og inkrementell gir samme svar innenfor 1e-5 på minst 10 000 stillinger og for alle sett.
- **Måling:** stillinger per sekund full mot inkrementell, per sett.
- Treningsløp bruker inkrementell bare hvis den er lik. Ellers brukes full utregning, og klokketiden justeres for hastigheten.

### Fase 5: Pilot trinn 1 (ca. 0,5 dag klokketid)
- Settene K, A, B, C, D, to frø hver, 90 minutter, tidsgenerasjon av (60 %-regelen som i dag), ti løp parallelt (minnet er stramt, så startes i to omganger hvis det trengs).
- Rating mot panelet hver 15. minutt. Kurve per sett.
- **Beslutningsregel (settes før start):** et sett er bedre enn K bare hvis snittet av de to siste målingene ligger minst to standardfeil over K i begge frø.
- Resultatet legges i en resultatfil i `docs/`.

### Fase 6: Vurdering og neste skritt (ca. 0,5 dag)
- Hvis ingen sett slår K: stopp og rapporter. Da er flaskehalsen ikke inntaket, og vi ser på treningsmetoden.
- Hvis noe hjelper: lengre løp (5 timer, 3 frø) på de beste, så 6×6.

### Fase 7: Moduler og appen (etter pilot, planlegges separat)
- Taktisk analyse av tvungne sekvenser (inkludert lokal avbytteanalyse) som valgfri senere utvidelse, med eget forsøk og kostnadsmåling mot den beste grunnvarianten. Ikke implementert i MVP 1.0. Dybdesøk (D1) hører ikke til i grunnmodellen.
- Integrasjon: botfelt `featureSet` på `LabTournamentBot`, nettbygging etter sett (`createNetForBot`), visning i Turnering, Duell og Monrad, og senere eksport til AvaChess i et nytt format hvis V2 lykkes.

## Slik jobber vi
- Jeg planlegger og gjennomgår. Koding gjøres av Haiku-agenter med presise oppdrag, én fase om gangen. Tester skrives før eller sammen med koden.
- Ingenting committes før du sier «commit og push». Ingenting skrives til nettleserdatabasen i faser 0–6, siden alt trenes og måles utenfor nettleseren på lokal disk.
- Du får et kort resultat etter hver fase før neste starter.

## Tid
Til pilotresultat: ca. 4–5 arbeidsdager (fase 0–3 først, fase 4 parallelt med pilotkjøringen). Klokketid for deg er mindre, siden treningsløp og måling går av seg selv.

## Risiko
- **Feil i faktamodulen** gir støy i hele forsøket. Dempes av uavhengig fasit og 10 000 stillingers sammenligning.
- **Minne:** ti parallelle løp brukte ca. 1,9 GB sist, og maskinen har lite ledig. Starter i omganger ved behov.
- **Større inntak kan kreve annen læringsrate.** Samme verdi brukes først, og vi ser på stabiliteten i loggen. Endres den, endres den likt for alle.
- **Støy i målingen:** ±30–50 Elo per bot. Derfor beslutningsregelen over og to frø.

## Beslutninger jeg tar hvis du ikke sier noe annet
- Normalisering som over, 90 minutter per løp, to frø, 60 %-regelen, 5×5 først.
- Sentrumskart, områdetellinger og stillingstype tas ikke med (det er ikke fakta i grunnstrukturen, eller nettet kan lære det selv).

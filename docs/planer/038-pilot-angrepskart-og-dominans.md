# Plan 038: Pilot for angrepskart og dominans som inntak (5×5)

**Status:** Erstattet av plan 039 (19.11.2026). Beholdt som historikk.
**Dato:** 19. november 2026
**Gjelder:** ny inntakskoding og nytt nett (egen klasse ved siden av dagens), egen treningskjører (som `abRun.ts`), måling med Monrad mot kalibrerte botter. Dagens botter, trening og lagrede ratinger røres ikke.

## Spørsmålet
Lærer en bot raskere eller blir den sterkere hvis nettet i tillegg til «hvilken brikke står hvor» får objektive fakta om angrep og dominans? Nettet skal fortsatt lære alle verdier selv: ingen brikkeverdier, ingen fast dominanspoengsum bygget inn.

## Prinsipper (fra deg 19.11.2026)
- Fakta inn, mening lært. Vi gir kart og tall, nettet finner ut hva de er verdt, også hvordan det avhenger av stillingstype (åpning mot sluttspill).
- Ingen brikkeverdier (bonde = 1 osv.).
- Brikkens verdi er egenverdi (hva den kan få i best mulig fall, regnet fra feltene den kan angripe) og situasjonsverdi (hva den faktisk har nå). Begge regnes fra angrepsfelt.
- Sentrum teller mer enn kanten, feltene rundt motpartens konge er viktigere, og bondens vei mot forvandling skal vurderes. Alt dette gis som informasjon, ikke som vekter.
- Hvor mye hvert felt er verdt å dominere (sentrum, feltene rundt kongen, bondeoppløpet) bestemmer botten selv. Vi setter ingen vekter. Nettet har egne vekter per felt, så sentrumsvekt kan læres uten sentrumskart. Sentrumskartet (3) er derfor trolig overflødig og tas med som en liten test (variant C mot C uten sentrumskart) og kuttes hvis det ikke tilfører noe. Kongesonen og bondeoppløpet flytter seg med brikkene, og trenger kartene for at nettet skal se hvilke felter som er viktige akkurat nå.

## Nye inntak (ekstra tall til de 335 dagens nett får)
1. **Angrepskart (50 tall):** for hvert felt, antall egne og antall motstanderens brikker som angriper det. Glidere stoppes av brikker i veien.
2. **Brikkens to verdikomponenter (per brikke, i feltets plass), aldri slått sammen:**
   - **Posisjonell verdi nå:** antall felter brikken faktisk angriper fra der den står, og hvor mange av dem som er omstridte eller ligger i motpartens kongesone.
   - **Generell verdi (egenverdi):** flest felter brikketypen kan angripe fra en best mulig rute på et tomt brett av denne størrelsen. Regnet av koden fra geometri, ingen gjettet brikkeverdi. Den bærer framtidig mulighet (for eksempel en innestengt dronning).
   - Dessuten bruksgrad = faktisk fra egen rute / potensial fra egen rute.
   Settes inn i brikkens felt for egen og motstander.
3. **Sentrumskart (25 tall):** fast tall per felt for avstand til sentrum.
4. **Kongesone (50 tall):** felter rundt hver konge, flyttet med kongen.
5. **Bondeoppløp (50 tall):** feltene foran hver bonde mot forvandlingsfeltet, med merking av blokkert og angrepet av motstanderen.
6. **Stillingstype (3–4 tall):** antall brikker igjen per side, spilte halvtrekk, og antall bønder igjen. Slik kan nettet lære at dominans betyr ulikt i åpning og sluttspill.
7. **Dominansklasser (seks kart, 25 tall hver, fra hver sides perspektiv):** nøytral (ingen angriper), én side alene, like mange angripere fra begge, begge har innflytelse men én har flertall, og minoritetsdominans (flertall, men motparten forsvarer med en minoritetsbrikke som koster mer å innta enn den gir). De fire første følger av antall angripere. Minoritetsdominans avgjøres av avbytteregnestykket (8).
8. **Avbyttekart (variant E):** for hver omstridte rute, et statisk avbytteregnestykke (SEE-lignende) der den svakeste angriperen går først (rangert etter generell verdi) og begge sider kan stoppe. Svaret er tellinger, ikke en sum i bondeverdier: hvem som sitter igjen med feltet, antall brikker hver side mister, hvilken brikketype som går først, og tapet av posisjonell verdi nå og av generell verdi, hver for seg. Konger regnes ikke som tapt. Binding og røntgenlinjer (brikke bak en annen) tas med i første versjon så langt det er enkelt, og ellers loggføres det som kjent unøyaktighet. Kjøres ett kart per stilling og for destinasjonsfeltet til et trekk som går inn i motpartens innflytelse, via stillingen etter trekket som botten allerede vurderer.

9. **Områdetellinger (variant F):** hvor mange felter i hvert område (motpartens kongesone, egen kongesone, sentrum, bondeoppløp, motpartens halvdel) som hver side dominerer, deler og taper. Kombinerer dominansbalansen med feltenes situasjonsbestemte verdi. Hva områdene er verdt, læres.
10. **Trusselkart (variant F), statisk profylakse:** for hver av mine brikker om den taper et avbytte hvis motparten går løs på den, og hvilke felter motparten kan innta og vinne dominans på neste trekk. Regnes for stillingen etter hvert kandidattrekk, slik at et trekk som fjerner trusselen ser bedre ut for nettet uten søk.

Alle disse regnes ut for hver stilling nettet vurderer, etter hvert kandidattrekk og i treningsstillingene før og etter trekket. De regnes fra brettet og lovlige trekk, ikke fra noen tidligere bot.

## Varianter (alle trent fra tilfeldige vekter, ingen overføring)
| Variant | Inntak |
|---|---|
| K (kontroll) | Dagens 335 tall |
| A | K + angrepskart (1) |
| B | A + brikkens potensial/bruk (2) + stillingstype (6) |
| C | B + sentrum (3) + kongesone (4) + bondeoppløp (5) |
| D | C + dominansklassene (7) |
| E | D + avbyttekartet (8) |
| F | E + områdetellinger (9) + trusselkart (10) |

Kjøres i to trinn: først K, A, B, C (hva hjelper?), så D, E og F oppå den beste av dem. D1 (motpartens beste svar, dynamisk profylakse) sammenlignes i en egen runde etterpå, med og uten utløsing bare når trusselkartet viser fare.

Samme skjulte lag (128 + 128), samme læringsmetode (TD(0), Huber, 60 %-regelen eller tidsgenerasjon: samme for alle), samme hyperparametre. Bare første lag blir større.

## Inkrementell evaluering (fra deg 19.11.2026: bare endringen regnes ut)
- **Brettet:** etter et trekk oppdateres bare det som endres: feltene brikken forlot og kom til, felter på linjer som åpnes eller blokkeres, og kongesone og bondeoppløp som berøres. Resten av kartene (angrep, klasser, avbytte) gjenbrukes.
- **Nettet:** første lag er en sum av inntak ganger vekter, så endrede inntak gir en forskjell som legges til lagrede første-lags-verdier (som NNUE). De to siste lagene (128 → 128 → 1) regnes om hver gang.
- **Ingen drift:** vurdering av kandidattrekk starter alltid fra lagrede verdier for utgangsstillingen, med én endring per trekk. I trening regnes alt på nytt hvert N-te trekk.
- **Fasit:** en full utregning (bygges først) er referansen. Den inkrementelle veien må gi samme svar innenfor 1e-5 i tester på tusenvis av stillinger, ellers brukes den ikke.
- **Måling:** stillinger per sekund full mot inkrementell, per variant. Trekk som åpner lange linjer endrer mange felter, så gevinsten varierer og måles i stedet for å antas.
- **Rekkefølge:** (1) full utregning og tester, (2) inkrementell versjon og tester, (3) måling av hastighet, (4) forsøket. Treningsløpene bruker inkrementell hvis den er lik, og klokketiden i sammenligningen justeres for hastigheten.

## Rettferdig sammenligning
- Like mange treningspartier og lik klokketid. Større inntak gir litt tregere parti, derfor måles begge deler.
- To frø per variant (minst 2, helst 3).
- D0 mot D0 for alle (ingen søk).
- Beregningskostnad per vurdert stilling logges (stillinger per sekund).

## Måling
- Hver 15. minutt fryses nyeste versjon og får rating mot panelet av kalibrerte botter (5M0 = 100 og botene fra Monrad-kalibreringen), 150 partier per referanse, varierte åpninger fra `openings5x5`, 200 halvtrekk, Elo med standardfeil (samme metode som natt-løpet 19.11.2026).
- Læringskurve: rating mot tid og mot antall partier, per variant og frø.
- Beslutningsregel (settes før forsøket): en variant regnes som bedre enn kontrollen bare hvis snittet av de to siste målingene ligger minst 2 standardfeil over kontrollen, i begge frø.

## Tid
- Bygging: inntakskoding, nytt nett og kjører, tester, og inkrementell versjon (avtalt agent-oppsett): ca. 1,5–2 dager.
- Kontrollløpet først (K alene, 2 frø, 90 minutter) for å se hvor raskt en bot fra null stiger og hvor den flater ut. Det bestemmer lengden på resten.
- Hovedforsøk: A–D, 2 frø hver, åtte parallelle løp, ca. 2–3 timer pluss måling.
- Totalt ca. 1–2 dager med mine kontroller, mindre klokketid for deg.

## Det som ikke gjøres
- Ingen overføring av vekter, ingen endring av eksisterende botter og ratinger, ingen skriving til nettleserdatabasen utenom det lagrede forsøksresultatet.
- Taktiske moduler utover avbyttekartet (utvidet søk, mellomtrekk) venter til piloten viser at inntakene hjelper.
- 6×6 og 8×8 venter.

## Kontroller før trening starter
1. Alle nye kart testes mot håndregnede stillinger (angrep med blokkerte linjer, bondeangrep, kongesone ved kant, bondeoppløp).
2. Stillinger med kjent riktig svar (som eksempelstillingen 19.11.2026) gir identiske tall i to uavhengige beregninger.
3. Kontrollvarianten K må gi bit-identiske vurderinger som dagens nett.
4. Mate-i-ett og de vanlige reglene er uendret (kartene brukes bare som inntak).

## Spørsmål
- Skal første forsøk kjøre 60 %-regelen eller tidsgenerasjon (0,5 min)? Natt-løpet viste ingen fordel for tid, så jeg foreslår 60 %-regelen.
- Hvor lenge skal kontrollløpet gå (60, 90 eller 180 minutter)? Jeg foreslår 90.
- Seks varianter (K, A–E) med to frø er tolv løp. Skal vi kjøre alle, eller droppe B først hvis tiden blir knapp? Jeg foreslår å kjøre alle i to omganger.
- Din tidligere håndlagde dominanspoengsum (som ett tall) er tatt ut siden klassene og avbyttekartet dekker det. Si fra hvis du vil ha den tilbake som egen variant.

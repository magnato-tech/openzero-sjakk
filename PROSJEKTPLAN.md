# OpenZero – Prosjektplan & Veikart

**Versjon:** 0.4 – Dybde D, partilengde og remis ved for lite materiell (bygger på 0.3, samordnet med GAIS-veikartet)  
**Dato:** 16. november 2026  
**Status:** Aktiv prosjektplan for videre trinnvis utvikling i Google AI Studio (GAIS)  
**Produktløfte:** *Lag din egen sjakkbot. Hjelp den å lære. Spill mot den. Se hvor langt dere kan komme sammen – helt til skolemesterskapet.*

---

## 1. Visjon og kjerneopplevelse

OpenZero skal være et lekent og lærerikt sjakkunivers for barn. Barnet skaper sin egen figur, følger den gjennom en utviklingsreise, hjelper den med å lære sjakk og undersøker ved sjakkbordet hvor god den har blitt.

Produktet skal ikke først og fremst konkurrere om å bli verdens sterkeste sjakkmotor (f.eks. Stockfish), men skape en **morsom, personlig og passe utfordrende sjakkvenn**. Hvis botten blir umulig å slå, mister spillet sin tiltrekningskraft for barn. Utviklingen handler derfor om **ekte, synlig læring** innenfor en styrkegrad som gjør det gøy og givende å spille.

Kjerneopplevelsen kombinerer tre pilarer:
1. **Skape:** Barnet designer og navngir sin egen bot med unike former, farger og tilbehør.
2. **Utvikle:** Nye botversjoner trenes gjennom selvspilling i treningslaben, fryses og måles i egne ratingturneringer. Barnebottene lærer ikke; de er faste referanser med rating 100 (se kapittel 5 og README kapittel 3).
3. **Utfordre:** Barnet spiller mot sin egen bot, følger fremgangen og forsøker å kvalifisere den til skolemesterskapet.

---

## 2. Dagens tekniske grunnmur (MVP 0 & Visuell status)

Følgende funksjoner er undersøkt, implementert og testet i eksisterende løsning:
- **Offisielle sjakkregler (chess.js):** Lovlige trekk, brikkefangster, rokade, en passant, bondeforvandling, sjakk, sjakkmatt, patt og remis.
- **Sjakkbrett & 3D-perspektiv:** Valg mellom tradisjonelt 2D-brett og 3D-perspektiv integrert i et håndlaget trebord, med fullskjerm-fokusmodus (`F`).
- **Stor levende botfigur & lite humørikon:** Plassert ved sjakkbordet og i motstanderkortet, med 7 distinkte følelsesuttrykk (glad, konsentrert, overrasket, fortvilet, morsomt sint, stolt, nervøs).
- **Kontekstuelle lydeffekter:** Syntetisert Web Audio API for trekk, fangster, rokade, forvandling, sjakk, sjakkmatt og følelsesendringer.
- **Partistatistikk & trekkhistorikk:** Seire, tap, remis og trekkvisning med materialbalanse.
- **Mine botter & Botprofil:** Oversikt over barnebottene, med Zero v0.1 som standardbot. Barnebottene spiller tilfeldige lovlige trekk, men velger matt i ett når det finnes, og har låst rating 100. De lærer ikke, så en treningsfremgang for dem er ikke en del av løsningen.
- **Figurbygger (Nytt i v0.2):** 5 distinkte grunnformer (Fabeldyr, Ville dyr, Kjæledyr, Robot, Menneske) med modulær SVG-rendring, tilfeldige kombinasjoner, fargepaletter og live følelsestester.

---

## 3. Klassifisering av produktdokumentet mot GAIS-veikartet

I henhold til instruksen i Produktdokument v0.2 (§10.1) er alle punkter klassifisert opp mot GAIS-arbeidsplanen:

| Element fra Produktdokument v0.2 | Kategori i GAIS | Nåværende status i appen | Tiltak / Veikartplassering |
|---|---|---|---|
| **Eksisterende sjakkbrett og regelmotor** | **Allerede dekket** | Fullt fungerende (MVP 0) | Bevares uendret. Ingen unødvendig refaktorering. |
| **Partistatistikk, angre, trekkhistorikk** | **Allerede dekket** | Fullt fungerende | Bevares uendret. |
| **Figurbygger (5 grunnformer)** | **Allerede dekket** | Implementert (Fase 1) | Modulær SVG-rendrer for fabeldyr, ville dyr, kjæledyr, robot, menneske med tilpassede deler og farger. |
| **Stor botfigur & lite humørikon** | **Allerede dekket** | Implementert (Fase 1) | 3D-perspektiv, motstanderkort og fullskjerm deler samme levende figur og emosjonssett. |
| **7 felles følelsesuttrykk** | **Allerede dekket** | Implementert (Fase 1) | Glad, konsentrert, overrasket, fortvilet, sint, stolt, nervøs koblet til spillhendelser. |
| **Mine botter (oversikt, lagring, redigering)** | **Allerede dekket** | Implementert (Fase 1) | Lagring i localStorage; full støtte for å redigere eksisterende figurer. Barnebottene har ingen vekter, lærer ikke og har låst rating 100. |
| **Ekte selvspilling & vektoppdatering (MVP 0.5)** | **Må oppdateres** | Prototype i dag (viser 0/100 selvspilte partier) | **Neste fase (Fase 2):** Implementere reell vektoppdatering for enkelt nevralt nettverk. |
| **Kontrollert benchmarking (før/etter trening)** | **Må oppdateres** | Delvis: turnering og rating per brettstørrelse finnes, men følger ikke alle ratingreglene ennå | Måles i separat ratingturnering med fryste versjoner, forankret i barnebottene (rating 100), begge farger. Se kapittel 5 og README kapittel 3. |
| **Ekte botbibliotek og versjoner (forgrening)** | **Må oppdateres** | Visuell prototype | **Fase 3:** Uforanderlige modellkontrollpunkter, adskilte vekter og modellhistorikk. |
| **Sjakkskole, oppgaver og sjakkmynter** | **Nytt punkt** | Visuell inngang | **Fase 4:** Taktiske sjakkoppgaver som gir virtuell valuta; frikoblet fra AI-styrke. |
| **Valgfri mat, hvile og stell** | **Nytt punkt** | Konseptuelt | **Fase 4:** Valgfri omsorg som gir humøreffekt, aldri straffende eller koblet til rating. |
| **Barnet som trener (coaching-råd)** | **Må oppdateres** | Visuell prototype («Planen vår») | **Fase 5:** 3–5 enkle tekstmål (beskytt dronning, angrip konge osv.) adskilt fra vekter. |
| **Spill mot egen bot & skolemesterskapet** | **Må oppdateres** | Visuell prototype | **Fase 6:** Strukturert turnering med reelle sjakkresultater. |
| **Stemmegjenkjenning og talesvar** | **Nytt punkt** | Senere fase | **Fase 7:** Talestyring først etter at tekstbasert coaching og sjakkmotor er verifisert. |

---

## 4. Den trinnvise 7-fase planen (Veikart)

```
[Fase 0: Sjakkgrunnmur (Fullført)]
       │
       ▼
[Fase 1: Visuell grunnmur & Figurbygger (Aktiv/Fullført)]
       │
       ▼
[Fase 2: Bevis MVP 0.5-læring & Benchmark (Neste fokus)]
       │
       ▼
[Fase 3: Ekte botbibliotek & Uforanderlige modeller]
       │
       ▼
[Fase 4: Sjakkskole, oppgaver & sjakkmynter]
       │
       ▼
[Fase 5: Barnet som trener – Tekstbasert coaching]
       │
       ▼
[Fase 6: Spill mot egen bot & Skolemesterskapet]
       │
       ▼
[Fase 7: Stemme & Talegjenkjenning]
```

### Fase 0: Sjakkgrunnmur & regelmotor (Fullført)
- Offisiell FIDE-regelmotor (`chess.js`).
- Trekkhistorikk, materiellfangster, partistatistikk, angrefunksjon.
- Zero v0.1 som motstander med tilfeldige lovlige trekk og matt i ett (MVP 0). Zero v0.1 er en av barnebottene og en fast referanse med rating 100.

### Fase 1: Visuell grunnmur & figurbygger (Aktiv & Implementert)
- **Figurbygger:** Barnet velger mellom 5 distinkte silhuetter (Fabeldyr, Ville dyr, Kjæledyr, Robot, Menneske).
- **Tilpasningsmuligheter:** Form, fargepaletter (primær, sekundær, aksent), øyne, munn/snute/nebb, ører/horn/hår/vinger, klær og tilbehør.
- **Fun-tools:** «Overrask meg!», «Tilfeldige farger», «Tilbakestill» og direkte forhåndsvisning.
- **Levende motstander:** Stor figur i 3D-perspektiv og lite humørikon med 7 følelsesuttrykk.
- **Mine botter:** Administrasjon, valg som aktiv motstander og mulighet til å gjenåpne og redigere egendesignede figurer.

### Fase 2: Bevis MVP 0.5-læring & benchmarking (Neste trinn)
- Enkel nevrale nettverksarkitektur (f.eks. policy/value med WebGL/TensorFlow.js eller lettvekts matriseoperasjoner).
- Ekte selvspilling: Botten spiller mot seg selv og samler treningsdata med korrekt fargeperspektiv.
- Målbare vektoppdateringer: Dokumentere faktisk tapsfunksjon (loss) og evalueringsendring.
- Kontrollert benchmark: Etter trening fryses versjonene og måles i en separat ratingturnering mot barnebottene (faste referanser, rating 100) og andre fryste versjoner. Ratingen beregnes med Elo fra kampresultatene (se kapittel 5).

### Fase 3: Ekte botbibliotek og generasjoner
- Uforanderlige modellkontrollpunkter (aldri overskrive eller miste eldre modellvekter).
- Robust lokal lagring (IndexedDB/lokal filstruktur) med feilhåndtering.
- Tydelig separasjon av: (1) Utseende og figurkonfigurasjon, (2) Modellvekter, (3) Treningshistorikk, (4) Benchmarkdata.
- Sammenligningsmodus mellom generasjon $N$ og generasjon $N+1$.

### Fase 4: Sjakkskole, oppgaver og spillvaluta
- Taktiske sjakkoppgaver (matt i 1, oppdagerangrep, gaffel) tilpasset barn.
- Spillvaluta («sjakkmynter») som belønning for innsats, aldri kjøpbar for ekte penger.
- Omsorg, mat og tilbehør som forsterker båndet til figuren uten å påvirke sjakkstyrken.

### Fase 5: Barnet som trener (Tekstbasert coaching)
- 3–5 faste coachingmål: «Beskytt dronningen», «Angrip kongen», «Utvikle springeren», «Vurder avbytter nøye».
- Sanntidsforklaringer fra botten i snakkeboblen under partiet.
- Tydelig teknisk skille: Coaching i enkeltpartier vs. permanent vektoppdatering i modellen.
- Coaching gjelder ikke barnebottene, som er faste referanser og aldri endrer spillestyrke.

### Fase 6: Spill mot egen bot & Skolemesterskapet
- Spill mot aktuell modell, eldre historiske versjoner eller treningsvarianter.
- Strukturert turneringsstige mot skolemesterskapet.
- Bare faktiske, spilte resultater teller for kvalifisering og trofeer.

### Fase 7: Stemme & naturlig tale
- Talegjenkjenning for barnevennlige sjakkinstruksjoner og kommentarer.
- Stemmesyntese tilpasset figurens art og personlighet.

---

## 5. Prinsipper for ærlighet, transparens og kvalitet

Prosjektet skal alltid overholde følgende etiske og faglige kvalitetsregler:
1. **Skill alltid mellom visuell prototype og implementert funksjon.**
2. **Ikke fabrikker treningspartier, ratinger, seire eller forbedringer.**
3. **Vis «Ikke målt» når benchmark ikke er kjørt.**
4. **Hold treningsaktivitet, coaching-råd og målte spilleprestasjoner strengt adskilt.**
5. **Ikke hevde at nettverket lærer av et råd før det gir en reell, målbar treningsoppdatering.**
6. **Bevar gyldige sjakkregler og offisielle FIDE-standarder for alle partier.**
7. **Ikke la spillvaluta, mat eller klær bli presentert som forbedret AI-styrke.**
8. **Rapporter alltid hvilke tester som faktisk er kjørt og hvilke funksjoner som foreløpig er prototyper.**
9. **Barnebottene er faste referanser.** De spiller tilfeldige lovlige trekk, men velger matt i ett trekk når det finnes. De lærer aldri, heller ikke i turneringer, og ratingen deres er låst til 100.
10. **Rating beregnes bare fra kampresultater.** Ingen bot får en vilkårlig verdi (for eksempel 800 eller 1000) som behandles som målt rating. Nye versjoner har ukjent rating til de er kalibrert, og en eventuell startverdi i beregningen er foreløpig og holdes adskilt fra bekreftet rating.
11. **Trening og ratingmåling holdes atskilt.** I ratingturneringer er alle versjoner fryst og lærer ikke underveis.
12. **Dybde D er en del av botten.** D er hvor mange halvtrekk ekstra botten ser frem (D0, D1). Samme hjerne med ulik D er to botter med hver sin rating. I turnering kan ulike D møtes fritt; i trening har alle parter alltid samme D.

### Ratingregler

Ratingskalaen er en lokal Elo-skala med 100 som referansepunkt, satt av barnebottene. 5×5 er hovedskalaen. Hver brettstørrelse (5×5, 6×6, 7×7, 8×8) har sin egen skala, forankret på samme måte, og resultater på én størrelse påvirker aldri en annen. Alle andre ratinger skal være direkte eller indirekte forankret i barnebottene.

- Forventet poengandel: `E_A = 1 / (1 + 10^((R_B − R_A) / 400))`
- Poengsum per parti: seier = 1, remis = 0,5, tap = 0.
- Løpende oppdatering: `R_ny = R_gammel + K × (S − E)`, der S er faktisk poengsum og E er forventet poengandel for kampen.
- K-faktor etter antall ratingpartier i brettstørrelsen: 0–29 → 20, 30–89 → 14, 90–179 → 10, 180+ → 8.
- Referansebottene er unntatt fra oppdateringen og beholder alltid rating 100.
- Rating gjelder kombinasjonen av hjerne og dybde D, for eksempel M21-D0 og M21-D1 hver for seg.
- Partilengde i ratingturneringer: maks 100 halvtrekk på 5×5, 150 på 6×6 og 200 på 8×8. Når grensen nås, er partiet remis.
- For lite materiell (to konger, eller konge og én løper eller springer mot konge) gir remis.
- Tidligere trening ga de beste bottene beregnet rating over 300, omtrent 200 poeng framgang fra 100, forutsatt samme kalibrering. Tallene regnes ikke som bekreftet før de er målt på nytt etter disse reglene.

Fullstendig beskrivelse og kjente avvik i dagens kode står i README kapittel 3.

---

## 6. Neste avgrensede steg for GAIS-utvikling

Nå som den visuelle grunnmuren (figurbygger, 3D-perspektiv og humørreaksjoner) er etablert og dokumentert, skal neste steg være:
- **Teknisk forberedelse for Fase 2:** Spesifisere den matematiske og tekniske læringsmodellen for MVP 0.5 (selvspilling, dataformat, vektoppdatering og benchmarkverktøy) uten å forstyrre den eksisterende spillopplevelsen.

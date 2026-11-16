# OpenZero – Prosjektplan & Veikart

**Versjon:** 0.2 – Samlet arbeidsversjon, samordnet med eksisterende GAIS-veikart  
**Dato:** 28. oktober 2026  
**Status:** Aktiv prosjektplan for videre trinnvis utvikling i Google AI Studio (GAIS)  
**Produktløfte:** *Lag din egen sjakkbot. Hjelp den å lære. Spill mot den. Se hvor langt dere kan komme sammen – helt til skolemesterskapet.*

---

## 1. Visjon og kjerneopplevelse

OpenZero skal være et lekent og lærerikt sjakkunivers for barn. Barnet skaper sin egen figur, følger den gjennom en utviklingsreise, hjelper den med å lære sjakk og undersøker ved sjakkbordet hvor god den har blitt.

Produktet skal ikke først og fremst konkurrere om å bli verdens sterkeste sjakkmotor (f.eks. Stockfish), men skape en **morsom, personlig og passe utfordrende sjakkvenn**. Hvis botten blir umulig å slå, mister spillet sin tiltrekningskraft for barn. Utviklingen handler derfor om **ekte, synlig læring** innenfor en styrkegrad som gjør det gøy og givende å spille.

Kjerneopplevelsen kombinerer tre pilarer:
1. **Skape:** Barnet designer og navngir sin egen bot med unike former, farger og tilbehør.
2. **Utvikle:** Botten lærer gjennom selvspilling, og barnet kan være trener og gi taktiske råd.
3. **Utfordre:** Barnet spiller mot sin egen bot, følger fremgangen og forsøker å kvalifisere den til skolemesterskapet.

---

## 2. Dagens tekniske grunnmur (MVP 0 & Visuell status)

Følgende funksjoner er undersøkt, implementert og testet i eksisterende løsning:
- **Offisielle sjakkregler (chess.js):** Lovlige trekk, brikkefangster, rokade, en passant, bondeforvandling, sjakk, sjakkmatt, patt og remis.
- **Sjakkbrett & 3D-perspektiv:** Valg mellom tradisjonelt 2D-brett og 3D-perspektiv integrert i et håndlaget trebord, med fullskjerm-fokusmodus (`F`).
- **Stor levende botfigur & lite humørikon:** Plassert ved sjakkbordet og i motstanderkortet, med 7 distinkte følelsesuttrykk (glad, konsentrert, overrasket, fortvilet, morsomt sint, stolt, nervøs).
- **Kontekstuelle lydeffekter:** Syntetisert Web Audio API for trekk, fangster, rokade, forvandling, sjakk, sjakkmatt og følelsesendringer.
- **Partistatistikk & trekkhistorikk:** Seire, tap, remis og trekkvisning med materialbalanse.
- **Mine botter & Botprofil:** Oversikt over opprettede botter, Zero v0.1 som standardbot, «Planen vår» og treningsfremgangsbar mot definert måltall.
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
| **Mine botter (oversikt, lagring, redigering)** | **Allerede dekket** | Implementert (Fase 1) | Lagring i localStorage adskilt fra vekter; full støtte for å redigere eksisterende figurer. |
| **Ekte selvspilling & vektoppdatering (MVP 0.5)** | **Må oppdateres** | Prototype i dag (viser 0/100 selvspilte partier) | **Neste fase (Fase 2):** Implementere reell vektoppdatering for enkelt nevralt nettverk. |
| **Kontrollert benchmarking (før/etter trening)** | **Må oppdateres** | Ikke implementert | Holdes strengt adskilt fra trening; teste mot fast referansemotstander med begge farger. |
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
- Zero v0.1 som tilfeldig lovlig treningspartner (MVP 0).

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
- Kontrollert benchmark: Standardisert testsett med 50–100 partier mot fast tilfeldig motstander før og etter trening.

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

---

## 6. Neste avgrensede steg for GAIS-utvikling

Nå som den visuelle grunnmuren (figurbygger, 3D-perspektiv og humørreaksjoner) er etablert og dokumentert, skal neste steg være:
- **Teknisk forberedelse for Fase 2:** Spesifisere den matematiske og tekniske læringsmodellen for MVP 0.5 (selvspilling, dataformat, vektoppdatering og benchmarkverktøy) uten å forstyrre den eksisterende spillopplevelsen.

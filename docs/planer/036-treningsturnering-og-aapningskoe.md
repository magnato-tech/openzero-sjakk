# Plan 036: Åpningskø og treningsturnering (fire nye + regjerende mester)

**Status:** Utkast 19.11.2026, ikke bygget. Venter på ditt ja.
**Dato:** 19. november 2026
**Gjelder:** `trainerCore.ts` (åpningskø i treningspartier og opprykkstest), en ny kjører for treningsturnering (som `abRun.ts`), `TrainingModeCards.tsx` / `NeuralTrainingLabView.tsx` (valg). Standard er dagens oppførsel. 6×6 og 8×8 tas senere.

## Bakgrunn (målt 18.11.2026)

- Opprykk skjer ved 60 % av 100 avgjorte partier mot siste versjon. En like god bot passerer 2,8 % av gangene i ett forsøk, og siden treneren prøver blokk etter blokk, passerer den før eller siden: 25 % etter 10 forsøk, 51 % etter 25.
- Partiene starter fra samme stilling og blir nesten like. Spredningen i resultatet er derfor større enn binomialtabellen sier.
- Ratingene fra Monrad (100 halvtrekk, samme start) og fra Monrad med varierte åpninger og 200 halvtrekk korrelerer bare 0,45. 5M157 var nr. 1 (777) og ble nr. 95 (454). Nabogenerasjoner kan ikke skilles på 150 partier per bot.
- Elo steg knapt med generasjonsnummer (korrelasjon 0,10).

## Del 1: Åpningskø i trening og opprykkstest

- Åpningslisten finnes: `openings5x5.ts`, alle 3 232 ulike stillinger etter 4 halvtrekk, i fast rekkefølge.
- Hvert treningsparti spilles fra standardoppstillingen med de 4 første halvtrekkene som **tvungne trekk** fra køen. Alle stillingene, også de første 4 halvtrekkene, tas med i læringen (TD) slik at nettet fortsatt lærer verdien av stillingene helt i starten.
- Hver åpning brukes to ganger med byttede farger (kandidat hvit, så svart). Partene blir da sammenlignbare, og usikkerheten i seiersandelen går ned.
- Køen går rundt når alle 3 232 er brukt (ca. hvert 12. minutt ved dagens fart).
- Valget «Åpninger» i konfigureringen: **Samme start** (standard, som i dag) eller **Åpningskø**.
- Opprykkskravet (60 % av 100 avgjorte) står uendret i første omgang, slik at vi ikke endrer to ting samtidig.
- Variasjon logges per blokk (antall unike partier), som i Duell.

## Del 2: Treningsturnering hver 4. generasjon

- For hver 4. generasjon (G1–G4, G5–G8 …): de fire nye versjonene og den **regjerende mesteren** spiller alle mot alle (5 botter, 10 par) på åpningskøen.
- **Kloner** av de fem trenes underveis: hver klone lærer av partiene den spiller (samme læring som i dag, også valgfri D1-lærer). De lagrede versjonene røres ikke.
- **Motstandere for hver klone:** (1) sin egen frosne versjon (som i dagens trening, som holder den forankret og viser om den driver bort) og (2) de andre klonene. Det gir 5 par mot egen versjon og 10 par mellom klonene, totalt 15. Fordelingen av partier mellom egen versjon og de andre er et valg (standard like mange per par).
- Når treningsrundene er ferdige fryses klonene, og en **avsluttende frossen måling** avgjør (standard 100 partier per par, 200 mot mesteren). Poengene fra treningsfasen brukes ikke til å velge, siden botene endrer seg mens de spiller.
- **Mesteren byttes** bare når en ny bot slår den tydelig (standard minst 55 % over 200 partier). Treningen fortsetter fra mesteren.
- **Alle versjoner lagres** som før, også klonene og de som ikke blir mester (i tråd med regelen om fin oppløsning på stigen).
- Valg i konfigureringen: kjør treningsturnering (av som standard), hvor ofte (standard hver 4. generasjon), partier per par, krav for å bytte mester.

## Kostnad
- Partiene i treningsfasen er også treningsdata, så tiden er ikke tapt. Den avsluttende frosne målingen (ca. 25 sekunder for 600 partier) er det eneste som ikke gir læring, og kan i tillegg legges i erfaringsminnet som ekstra data.
- Hvis ligaen ikke gir flere Elo per time enn vanlig trening, har vi tapt utviklingstiden, ikke spilletiden. Det avgjøres i forsøket under.

## Det som ikke endres
- Standard trening, navn, lagring av bot og eksport til AvaChess.
- Lærer og tidsgenerasjon fra plan 028.
- Monrad og Duell (de bruker åpningslisten allerede).

## Risiko
- Fire eller fem kloner som utvikler seg i samme retning kan bli veldig like (tap av variasjon). Følges i forsøket.
- Kloner lærer av partier mot andre versjoner. Verdien av en stilling kan bli litt skjev fordi motstanderne spiller på andre måter. Ikke målt.
- Stor endring i `trainerCore.ts` og sjekkpunkter. Bygges som egen kjører ved siden av dagens trening (som A/B-kjøreren), slik at standard ikke påvirkes.

## Slik bygges og kontrolleres det
1. Del 1 først (åpningskø), siden den gir mest og er minst: Haiku-agent får et presist oppdrag, jeg gjennomgår.
2. Tester i skript: standard er bit-identisk med fasit laget før endringen; køen gir riktige åpninger i riktig rekkefølge og riktig fargepar; tvungne trekk gir læring på alle stillinger fra og med 1. halvtrekk; køen går rundt etter 3 232.
3. Typesjekk og bygg. Kontroll i nettleser på en kopi (ikke din database).
4. A/B-forsøk på en time: «Samme start» mot «Åpningskø» (samme startbot, hver sin seed), etterpå en direkte duell med varierte åpninger og 1000 partier.
5. Del 2 bygges først når del 1 er prøvd.

## Spørsmål
- Skal 55 % over 200 partier være kravet for å bytte mester?
- Skal klonene også få D1-lærer (valg) fra første versjon, eller holdes læreren utenfor i første forsøk?

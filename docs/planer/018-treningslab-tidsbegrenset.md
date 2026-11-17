# Plan 018: Kjør Treningslab i et valgt antall timer

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** «Konfigurer treningen» i alle tre labene: `NeuralTrainingLabView.tsx` (5×5), `SixBySixTrainingLabView.tsx` (6×6) og `EightByEightTrainingLabView.tsx` (8×8). Ingen endring i selve treningen.

## Problem

I dag stopper treningen når det er laget så mange nye botter du har bedt om (1, 3, 5 eller 10), eller av sikkerhetsstoppen (antall partier uten ny bot). Du vil kunne la treningen gå hele natten, og velge hvor lenge: for eksempel 12 eller 24 timer.

## Løsning

### 1. Nytt valg «Hvor lenge skal treningen gå?» (felles for de tre labene)

Et nytt kort i «Konfigurer treningen» ved siden av «Antall nye botter»:

| Valg | Betyr |
|---|---|
| **Til antall nye botter nådd** (som i dag) | Stopper når så mange nye botter er laget |
| **I … timer** | Stopper etter valgt tid, uansett hvor mange nye botter som er laget. Hurtigvalg: 1, 6, 12, 24 timer, og et felt der du skriver inn egne timer (også halve, for eksempel 8,5) |
| **Til klokken …** | Stopper ved et klokkeslett, for eksempel 07:00 (neste forekomst) |

- Er «I … timer» eller «Til klokken» valgt, ignoreres «Antall nye botter» (du får så mange du får). Tid og antall kan også kombineres: avkrysning «Stopp også når antall nye botter er nådd» (av som standard i tidsmodus).
- **Sikkerhetsstoppen** (partier uten ny bot) gjelder fortsatt i tidsmodus hvis du ikke har skrudd den opp. I tidsmodus foreslår laben å sette den høyt (for eksempel 100 000), og viser en melding om at en lang kjøring kan trenge en høyere grense.
- Valget ligger i konfigurasjonen og er låst mens treningen går, som resten.

### 2. Hva som skjer når tiden er ute

- Treningen **fullfører partiet den holder på med**, lagrer eventuelle nye botter som vanlig og stopper.
- Vises som «Treningen er ferdig: tiden (12 timer) gikk ut · 4 nye botter · 18 432 partier».
- **Stopp-knappen** virker som før og kan trykkes når som helst.

### 3. Under treningen

Statuslinjen viser **gjenstående tid** («Gjenstår: 7 t 42 min · stopper kl. 06:30») og en tynn fremdriftslinje for tiden. Tiden regnes som **klokketid**, ikke som spilletid, så et valg som «12 timer» betyr 12 timer fra start.

### 4. Hva du må passe på for en natt (vises som en liten advarsel)

Under valget står en kort påminnelse:
- Maskinen må **ikke gå i hvilemodus**. Skru av dvale og skjermsparer som låser, og la strømmen stå på. Går maskinen i dvale, stopper treningen, og klokketiden går videre.
- Nettleservinduet må **stå åpent**, og siden kan ikke lastes på nytt. (Treningstilstanden lagres ikke mellom økter ennå. Nye botter lagres derimot hver gang de er laget, så du mister ikke dem hvis noe skjer.)
- Du kan bytte fane i appen, men ikke lukke nettleseren.

Hvis tiden ville ha gått ut mens maskinen sov, stopper treningen først når den våkner, og viser «Tiden gikk ut mens maskinen sov».

### 5. Det som ikke endres

- Treningen, læringsreglene, kravene til ny bot og navnene på botene.
- Lagring av nye botter (som i dag, hver gang en bot er laget).
- «Antall nye botter»-modus, som er standard og virker som før.

## Spørsmål

- Skal tid være avkrysning ved siden av antall nye botter (slik planen er skrevet), eller skal tidsmodus bytte ut antallet helt?
- Er hurtigvalgene 1, 6, 12 og 24 timer riktige?

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag, med en felles hjelpefunksjon for tidsmodus og bruk i alle tre labene.
2. Typesjekk og bygg.
3. Kontroll i nettleseren med Firestore sperret og sikkerhetskopi av botene: kort tidsmodus (for eksempel 1–2 minutter, via det egne feltet) i 8×8-laben, at nedtellingen vises, at treningen stopper ved tiden og lagrer nye botter, og at «Antall nye botter»-modus virker som før. Samme visning kontrolleres i 5×5 og 6×6 uten å kjøre lange løp. Testbotene fjernes igjen (jeg rører ikke botene du trener selv).
4. Jeg viser deg resultatet på localhost:3100.
5. Commit og push etter ditt ja.

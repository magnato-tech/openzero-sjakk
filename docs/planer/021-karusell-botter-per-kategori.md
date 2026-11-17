# Plan 021: Velg hvor mange botter som er med per kategori i karusellen

**Status:** Utkast 17.11.2026, venter på godkjenning
**Dato:** 17. november 2026
**Gjelder:** «Karusell (ratingløp)»: `RatingRunPanel.tsx`, `ratingRunner.ts`, små tillegg i `ratingEngine.ts` (utvalg). Ingen endring i selve ratingregningen.

## Problem

Karusellen tar i dag med alle botter som kan spille 8×8: 38 i 5M-D0, 25 i 6M og 21 i 8M (85 til sammen). En syklus (1 ekstern og 5 interne turneringer) tar omtrent 20 minutter, og de største kategoriene får flere interne per syklus. Det tar lang tid før alle botter har fått nok partier.

## Forslag

Du velger **hvor mange botter som er med i hver kategori**. Da blir syklusen kortere, og hver bot får flere partier raskere. Botene utenfor utvalget får en anslått rating fra kategoriens kurve (interpolering), og kan byttes inn senere.

### 1. Valg i panelet

Under kontrollene kommer en linje «Botter per kategori» med ett lite tallfelt per kategori:

| Kategori | Standard | Valg |
|---|---|---|
| 5M-D0 | Alle (38) | 6, 8, 12, 16, 24 eller Alle, eller eget tall |
| 6M | Alle (25) | samme |
| 8M | Alle (21) | samme |
| (5M-D1, 6M-D1, 8M-D1) | bare når «Ta med D1-botter» er på | samme |

- Det vises hvor mange botter det finnes i hver kategori («av 38»).
- Hurtigvalg «12 per kategori» setter alle på en gang.
- Nedenfor står et **tidsanslag**: «Omtrent N partier per syklus, cirka M minutter per syklus».
- Valget er låst mens løpet kjører, men kan endres når det er pauset eller stoppet, og gjelder fra neste turnering.

### 2. Hvilke botter som tas med

En nedtrekksmeny «Utvalg»:

| Metode | Betyr |
|---|---|
| **Jevnt over generasjon** (standard) | Botter plukkes med jevn avstand fra eldste til nyeste, slik at hele spennet er med. Eldste og nyeste er alltid med |
| **Nyeste** | De N nyeste |
| **Tilfeldig** | N tilfeldige (fast tilfeldig utvalg som lagres) |

- Utvalget **lagres sammen med løpet** og endres ikke av seg selv. Nye botter du trener tas ikke automatisk inn, så løpet ikke hopper rundt. En knapp «Oppdater utvalg» plukker på nytt (for eksempel etter ny trening), og botter som allerede har mange partier beholdes.
- Brohoder og botter som allerede har spilt i loggen beholdes i utvalget så langt det går, så partiene ikke går til spille.

### 3. Hva som skjer med botene utenfor utvalget

- De trekkes ikke til turneringer.
- De står i tabellen merket «utenfor utvalget» med en **anslått** rating (≈) fra kategoriens kurve, så du ser omtrent hvor de ligger.
- Ved publisering gjelder samme regel som for alle andre: bare **målte** ratinger publiseres, og de andre settes til «ikke målt». Du kan hake av for å publisere anslåtte også.
- Setter du utvalget opp igjen senere, spiller de fra der loggen slapp.

### 4. Hva som blir kortere

- Antall interne turneringer per syklus følger utvalgets størrelse (1 per 16 botter, minst 1): med 12 per kategori blir det 1 intern per kategori, altså 1 ekstern og 3 interne, omtrent 224 partier og 4 minutter per syklus (1 sekund per parti).
- Interne turneringer har fortsatt 8 botter og 56 partier, men de samme botene kommer oftere på banen, og kategoriene dekkes raskere.
- Har en kategori færre enn 8 botter i utvalget, spiller den interne turneringen med alle (minst 4) og blir kortere.

### 5. Det som ikke endres

- Rating regnes ut av alle partier samtidig, brohoder, barnebotter på 100, kravene til «målt» og publisering.
- Vanlig turnering og alle andre sider.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag. Utvalgsfunksjonen får tester (jevnt, nyeste, tilfeldig, eldste og nyeste alltid med, brohoder og botter med partier beholdes, stabilt utvalg).
2. Typesjekk, bygg og kjøremotor-testene.
3. Kontroll i nettleseren uten å skrive i botlisten: tallfeltene vises, tidsanslaget oppdateres, et kort løp (én ekstern turnering) trekker bare botter fra utvalget, og testloggen fjernes etterpå.
4. Jeg viser deg resultatet på localhost:3100.
5. Commit og push etter ditt ja.

## Spørsmål

- Er «Jevnt over generasjon» riktig standard for hvilke botter som er med?

# Plan 025: Trend per kategori og anslåtte ratinger i karusellen

**Status:** Del 1 (trendtabellen) er godkjent 17.11.2026 og bygges nå. Del 2 (publisere anslåtte ratinger med ≈) er utsatt til du ber om den
**Dato:** 17. november 2026
**Gjelder:** `RatingRunPanel.tsx`, `ratingRunner.ts` (trendberegning og publisering), `labTournamentBots.ts` (merke for anslått rating), visning av «≈» i Treningsbotter, Turnering, Duell og labene. Ingen endring i selve ratingregningen eller trekningen.

## Bakgrunn

Etter en ferdig syklus har de utvalgte botene i hver kategori en målt rating. Botene utenfor utvalget får en **anslått rating** fra en glatt kurve gjennom de målte botene i kategorien (generasjon på aksen). Kurven er ikke tvunget til å stige og følger trenden lokalt. Du vil se trenden tydelig, og kunne la de anslåtte ratingene gjelde på botene.

## Endringer

### 1. Trend per kategori i panelet

En liten tabell «Trend per kategori» i karusellpanelet, under konvergenskortet:

| Kategori | Målte botter | Snitt per generasjon | Siste 5 generasjoner | Kommentar |
|---|---|---|---|---|
| 5M-D0 | 12 av 38 | +14 Elo | +4 Elo | flater ut etter gen. 22 |
| 6M | 10 av 25 | +22 Elo | +20 Elo | jevn |
| 8M | 8 av 21 | +18 Elo | −2 Elo | flat |

- **Snitt per generasjon:** stigningen i en vektet rett linje gjennom de målte botene (vektet etter usikkerhet).
- **Siste 5 generasjoner:** samme linje, bare for de 5 nyeste målte.
- **Kommentar** settes automatisk: «jevn» (siste ≈ snitt), «flater ut» (siste mindre enn en tredjedel av snittet), «faller» (siste negativ), eller «for få målte» (færre enn 4).
- Beregnes fra de målte ratingene hver gang løpet oppdateres. Rent informasjon: påvirker ikke hvordan anslagene lages.

### 2. Anslåtte ratinger kan publiseres og merkes

- Ny merkelapp på boten: «rating på dette brettet er anslått», lagres per brett (felt `ratingEstimatedByFormat`). Eldre botter har ikke merket og regnes som målt/uvisst som i dag.
- I publiseringsdialogen: avkrysning **«Publiser også anslåtte ratinger (merkes ≈)»**, av som standard. Dialogen teller: «N målte, M anslåtte, K settes til ikke målt».
- Publisert anslått rating skrives som vanlig rating for brettet med merket «anslått», og **0 partier** (ikke tellende som erfaring).
- **Visning:** anslåtte ratinger vises overalt med «≈» foran (for eksempel «≈ 512»), i Treningsbotter, Turnering, Duell, botvalg-tabellen, Treningslab og detaljsiden. Tooltip: «Anslått fra kategoriens kurve, ikke målt».
- **Måling erstatter anslag:** så snart en bot måles (karusell eller vanlig turnering), fjernes merket og ratingen er en vanlig målt rating.
- I vanlige turneringer brukes en anslått rating som startpunkt på samme måte som en foreløpig rating i dag, og den oppdateres som vanlig.

### 3. Det som ikke endres

- Hvordan målte ratinger regnes ut, brohoder og trekning.
- Standard (bare målte publiseres).
- Rating på andre brett.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag. Trendfunksjonen får tester (rett stigning, flat, fallende, for få målte).
2. Tester i skript: publisering med og uten anslåtte (antall, merker, 0 partier), og at måling fjerner merket.
3. Typesjekk og bygg.
4. Kontroll i nettleseren med testdata som fjernes etterpå (uten å røre botlisten): trendtabellen vises, publiseringsdialogen viser riktige tall, og «≈» vises i listene når en bot er merket.
5. Jeg viser deg resultatet på localhost:3001.
6. Commit og push etter ditt ja.

## Spørsmål

- Skal anslåtte ratinger virkelig skrives på botene (punkt 2), eller er trendtabellen (punkt 1) nok for nå?

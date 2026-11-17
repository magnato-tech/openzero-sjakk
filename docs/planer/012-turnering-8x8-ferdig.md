# Plan 012: Gjøre 8×8-turneringen ferdig (Tren i Lab og Se partiene)

**Status:** Godkjent og bygget 17.11.2026, prøvd i nettleseren (Tren i Lab for 8M, Se partiene på 8×8). Ikke prøvd: Se partiene på 6×6 og Tren i Lab for 6M. Klikk like etter at en turnering er ferdig kan i sjeldne tilfeller åpne laben uten at boten er valgt. Venter på ja til commit
**Dato:** 17. november 2026
**Gjelder:** `TournamentView.tsx`, `App.tsx` (knappen «Tren i Lab»), `TrainingLabView.tsx`, `EightByEightTrainingLabView.tsx`, `SixBySixTrainingLabView.tsx`, `LabBotsManagerView.tsx` og `LabBotDetailView.tsx` (der de har samme knapp)

## Status i dag: 8×8-turneringen virker

Jeg prøvde en ekte 8×8-turnering 17.11.2026 (Firestore sperret, bottene sikkerhetskopiert og gjenopprettet etterpå):

- 10 deltakere, hvorav fire 8M-botter (8M0–8M3, laget i 8×8-laben), fire 5×5-botter og to barnebotter. «Hvit og svart», 90 partier, 8×8, maks 200 halvtrekk.
- Alle 90 partier gikk gjennom uten feil, på omtrent 3½ minutt. Ratingen ble lagret automatisk, også for 8M-bottene.
- Resultat: 8M-bottene tok de fire første plassene. 8M0, som bare er M29 utvidet til 8×8 og nesten ikke trent, vant 16 av 18 partier. De beste 5×5-bottene (M35, M30, M26) vant 0–1 parti hver.

Turneringen er altså satt opp og fungerer for 8×8, også med 8M-botter. To ting mangler.

## Det som mangler

### 1. «Tren i Lab» sender alle botter til 5×5-laben

Knappen «Tren i Lab →» (og «★ Tren #1 i Lab») i Turnering sender uansett bot til 5×5-laben. For en 8M- eller 6M-bot finnes ikke boten der (5×5-laben viser bare 5×5-botter), så knappen gjør ingenting nyttig.

**Løsning:** knappen åpner laben som passer boten:
- 5M-bot: 5×5-laben, som i dag.
- 6M-bot: Treningslab på 6×6, med boten valgt som «Fortsett rekke».
- 8M-bot: Treningslab på 8×8, med boten valgt som «Fortsett rekke».

Samme regel i Treningsbotter og på botsiden hvis de har en lignende knapp. Er ikke 5×5-bot-til-6×6/8×8 med her: å utvide en 5×5-bot gjøres fortsatt i laben ved å velge den som utgangspunkt.

### 2. «Se partiene» finnes ikke på 8×8, og er feil på 6×6

«Se partiene» (live visning av partiene, ett om gangen) er av på 8×8. På 6×6 er den på, men kjører 5×5-motoren og viser derfor feil partier.

**Løsning:** live-visningen spiller på riktig brett:
- 6×6: 6×6-motoren (6M-hjerner med egen velger, 5×5-botter med utsnitt).
- 8×8: chess.js, med 842-velgeren for 8M-botter og utsnitts-velgeren (inkl. D1) for 5×5-botter. Repetisjonsmappe som i turneringsløpet.
- Knappen «Se partiene» er på igjen for 8×8, og tooltipen som sier «ikke klart» fjernes.
- Resultatene fra live-visningen teller som før (de ratings og tabeller som «Se partiene» allerede oppdaterer for 5×5).

## Det som ikke endres

- Turneringsløpet «Bare resultat» (virker).
- 5×5-oppførsel, også i live-visningen.
- Ratinger og lagrede data.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag per del.
2. Typesjekk og bygg.
3. Kontroll i nettleseren med Firestore sperret og bottene sikkerhetskopiert (samme metode som sist):
   - «Tren i Lab» på en 8M-bot åpner 8×8-laben med boten valgt. Samme for 6M. En 5M-bot åpner 5×5-laben.
   - «Se partiene» med én 8×8-turnering mellom to 8M-botter og mellom en 8M- og en 5×5-bot spiller hele partier med riktig brett og brikker. Samme kontroll på 6×6.
   - 5×5 «Se partiene» ser ut som før.
4. Jeg viser deg resultatet på localhost:3100.
5. Commit og push etter ditt ja.

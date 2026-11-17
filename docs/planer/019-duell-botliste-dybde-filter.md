# Plan 019: D0/D1 og 5M/6M/8M som filter og alfabetisk botliste i Duell

**Status:** Godkjent og bygget 17.11.2026, lest i nettleseren (filter, antall, sortering). Venter på ja til commit
**Dato:** 17. november 2026
**Gjelder:** `HumanVsBotView.tsx` («Meg mot bot») og `DuelView.tsx` («Bot mot bot»), felles hjelpefunksjon for sortering. Ingen endring i spillet eller i botene.

## Problem

Bot-listen i Duell er lang (90 botter) og står i en tilfeldig rekkefølge (etter hjernetype og generasjon). D0/D1-knappene filtrerer ikke listen: de velger bare søkedybden til boten som allerede er valgt, og D1 er grået ut når den valgte boten ikke kan spille D1 (for eksempel 6M0 i skjermbildet). Det er vanskelig å finne riktig bot.

## Løsning

### 1. D0 og D1 filtrerer listen

D0 og D1 blir to knapper som bestemmer både **dybden** og **hvilke botter som vises**:

| Knapp | Listen viser |
|---|---|
| **D0** (standard) | Alle botter som kan spille valgt brett (alle kan spille D0) |
| **D1** | Bare botter som kan spille D1: 5×5-modeller (ikke 6M, ikke 8M, ikke barnebotter). På 5×5 og 8×8 |

- D1-knappen er aldri grået ut på grunn av hvilken bot som er valgt. Den er bare grået ut hvis ingen bot på det brettet kan spille D1 (for eksempel 6×6).
- Trykker du D1 mens valgt bot ikke kan spille D1 (for eksempel 6M0), byttes valget til **første bot i den filtrerte listen**, og det vises ikke noen feilmelding.
- Trykker du D0 igjen, vises alle botene, og valgt bot beholdes.
- Antall står på knappene («D0 (91)», «D1 (46)») for å vise hvor mange botter som finnes i hver.
- Dagens variant der D1 finnes som egne rader (M21-D1 og M21-D0) beholdes i listen, men D1-radene og D0-radene filtreres på samme måte: i D0 vises D0-rader, i D1 vises D1-rader pluss D0-rader for 5×5-modeller som ikke har egen D1-rad (de spilles med D1 via knappen, som i dag). Hver bot vises én gang per modus.

### 1b. Filter på hjerne: 5M, 6M og 8M (lagt til 17.11.2026)

En rad med filterknapper over bot-listen, i samme stil som i Treningsbotter og Turnering:

- **Hjerne:** 5M (5×5-modeller) · 6M (6×6-hjerner) · 8M (8×8-hjerner) · Mine (barnebotter). Hver knapp slås av og på, med antall på knappen, for eksempel «6M (24)».
- Ingen knapp valgt betyr at alle vises. Flere knapper er «eller», og hjerne-filteret kombineres med D0/D1 som «og» (D1 + 6M gir tom liste og meldingen «Ingen botter passer filteret»).
- Tallene teller botter som kan spille valgt brett, så på 5×5 står 6M og 8M på 0 og er grået ut med «spiller ikke 5×5». På 8×8 vises alle fire.
- Trykker du et filter slik at valgt bot faller ut av listen, byttes valget til første bot i den filtrerte listen.
- «Vis alle» nullstiller hjerne-filteret.
- Gjelder «Meg mot bot» og begge bot-listene i «Bot mot bot» (A og B hver for seg).
- Filteret huskes ikke mellom økter.

### 2. Alfabetisk liste

- Listen sorteres **alfabetisk på navn med tall i naturlig rekkefølge** (6M2 før 6M10, M9 før M10). Navnet uten «-D0»/«-D1» brukes til sortering.
- Rekkefølge i praksis: 6M0, 6M1 … 6M24, 8M0 … 8M21, Bobby Boff, Kanon-Kaninen, Løvehjerte, M0, M1 … M36, Mester Mia, Zero v0.1, og til slutt Føniks Storm (norsk rekkefølge, Ø kommer etter Z).
- Gjelder begge Duell-modusene (Meg mot bot og Bot mot bot), siden de bruker samme botliste. I Bot mot bot gjelder D0/D1-filteret hver av de to bot-listene (Bot A og Bot B hver for seg).

### 3. Det som ikke endres

- Hvilke botter som kan spille hvilket brett.
- Spillet, dybde-logikken og alle resultater.
- Botene og ratingene.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag.
2. Typesjekk og bygg.
3. Kontroll i nettleseren (bare lesing, ingen lagring): D0/D1 filtrerer riktig på 5×5 og 8×8, valgt bot byttes riktig, sorteringen er alfabetisk med naturlige tall, og at «Start parti» og «Start duell» fungerer som før (kontrolleres bare til første trekk).
4. Jeg viser deg resultatet på localhost:3100.
5. Commit og push etter ditt ja.

## Spørsmål

- Skal D0/D1-filteret også gjelde i «Bot mot bot» (Bot A og Bot B), slik planen sier, eller bare i «Meg mot bot»?

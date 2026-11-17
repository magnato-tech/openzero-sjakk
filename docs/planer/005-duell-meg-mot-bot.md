# Plan 005: Duell – «Meg mot bot»

**Status:** Committet 17.11.2026
**Dato:** 17. november 2026
**Gjelder:** fanen Duell (`src/components/DuelView.tsx`, ny brettkomponent for 5×5)

## Problem

Det finnes ingen enkel måte å spille selv mot en trent bot. Den eneste muligheten ligger gjemt i 5×5 Treningslab (arbeidsflate 2, «Spill mot»). Den gjelder bare D0 og er ikke koblet til bottene slik de spiller i turnering og duell.

«Mine botter» skal ikke brukes til dette. Der ligger barnebottene, som er faste referanser uten hjerne.

## Mål

I Duell kan du velge å være den ene spilleren selv. Botten du velger, spiller med nøyaktig samme hjerne, dybde og trekkregel som i turnering og bot-mot-bot-duell.

## Løsning

### 1. Nytt valg øverst i Duell: «Hvem spiller»

- **Bot mot bot:** dagens duell, uendret.
- **Meg mot bot:** nytt.

### 2. Konfigurasjon for «Meg mot bot»

| # | Valg | Innhold |
|---|---|---|
| 1 | Brett | **5×5** og **8×8 (vanlig sjakkbrett)**. 6×6 vises med «Kommer senere» |
| 2 | Bot | Alle treningsbotter og barnebotter, samme liste som i Duell |
| 3 | Dybde | 5×5: D0 eller D1 (D1 bare for treningsbotter). 8×8: bare D0, fordi D1 ikke er bygget for 8×8 ennå. Barnebotter er alltid D0 |
| 4 | Min farge | Hvit, svart eller tilfeldig |
| 5 | Vis bottens vurderinger | Av (standard) eller på. Viser de 5 beste trekkene botten vurderte, med poeng, etter hvert av bottens trekk |
| 6 | **Start parti** | Gul knapp |

### 3. Partiet

- **5×5:** eget brett. Klikk på en brikke og deretter på ruten. Lovlige trekk markeres, og siste trekk er markert. Ved bondeforvandling velger du dronning, tårn, løper eller springer.
- **8×8:** samme brett og bondeforvandlingsvalg som i fanen Sjakkbrett (vanlige sjakkregler fra sjakkbiblioteket, med rokade og en passant). Botten bruker samme 8×8-trekkregel som i turneringen: 5×5-hjernen ser brettet gjennom glidende 5×5-vinduer.
- Botten svarer etter en kort pause (omtrent et halvt sekund) så du ser trekket.
- Reglene er de samme som ellers: sjakk matt, patt, for lite materiell, tre gjentakelser, 100 halvtrekk uten bondetrekk eller slag, og maks 100 halvtrekk på 5×5 og 200 på 8×8.
- Ved siden av brettet: hvem som er i trekket, trekkliste og antall halvtrekk.
- Knappene **«Gi opp»** og **«Nytt parti»** (samme oppsett) og **«Endre oppsett»**.
- Når partiet er slutt, vises resultatet og hvorfor det endte.

### 4. Ingen påvirkning

- Partiet endrer ingen rating og lagres ikke.
- Hjernen til botten er fryst. Den lærer ikke av partiet.

### 5. Teknisk

- Ny gjenbrukbar brettkomponent for 5×5 (`Board5x5`), slik at Treningslab senere også kan bruke den.
- Bottens trekk velges med samme kode som i turneringen (`selectMoveForLabBot5x5WithDepth`, støy 0,015).
- 8×8 gjenbruker brettet fra Sjakkbrett-fanen (`Chessboard`, `PromotionModal`) og trekkvalget `selectMoveWith5x5Transfer8x8` fra turneringen.
- Merk: bottene er trent på 5×5. På 8×8 er de foreløpig svake, og ingen har målt 8×8-rating ennå. Det er forventet.
- Gamle «Spill mot» i Treningslab beholdes foreløpig. Den kan fjernes i en senere opprydding.

## Det som ikke endres

- «Bot mot bot» i Duell, Turnering, Treningslab, Treningsbotter og reglene for rating.
- «Mine botter» og Sjakkbrett-fanen.

## Slik bygges og kontrolleres det

1. Haiku-agent får et presist oppdrag basert på denne planen.
2. Typesjekk.
3. Kontroll i nettleseren:
   - 5×5: spille noen trekk mot en D0-bot og en D1-bot, med hvit og svart.
   - 8×8: spille noen trekk mot en treningsbot og en barnebot, med hvit og svart, inkludert rokade.
   - Ulovlige trekk avvises. Bondeforvandling fungerer.
   - Partiet ender riktig ved matt (for eksempel mot en barnebot) og ved «Gi opp».
   - Ingen rating eller botdata endres.
4. Jeg viser deg fanen på localhost:3100.
5. Commit og push etter ditt ja.

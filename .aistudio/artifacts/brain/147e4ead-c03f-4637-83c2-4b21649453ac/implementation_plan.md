# OpenZero 5×5 Nevrale Treningslaboratorium (Vitenskapelig og Teknisk Plan)

En vitenskapelig etterprøvbar vertikal løsning for fem nevrale 1-trekks sjakkbotter på et 5×5-brett. Alle matematiske uttrykk, ligninger og parameterverdier i dette dokumentet er skrevet i ren, kopierbar klartekst og kodeblokker (uten skjulte LaTeX-noder).

---

## Del 1: Vitenskapelig og Metodisk Grunnlag (Svar på de 9 Forskningsspørsmålene)

### 1. TD-Gammon (Tesauro, 1995) vs. Deterministisk 5×5-Sjakk
- **Likhet med TD-Gammon**: Som i Tesauros klassiske *TD-Gammon* (1995) starter nettverket med små tilfeldige vekter uten domenekunnskap, vurderer etterfølgerstillinger (`1-ply` / `2-ply` uten dypt søk), og trenes kun fra selve partiutfallet via temporal-difference-læring (`TD(lambda)` hos Tesauro, `TD(0)` her).
- **Den avgjørende strukturelle forskjellen (Stokastisitet vs. Determinisme)**:
  1. **Naturlig utforskning og glatting av verdilandskapet**: I backgammon tvinger terningkastene (`21` utfall per trekk) partiene ut av sykler, sikrer bred tilstandsdekning og gjør den sanne verdifunksjonen `V*(s)` til en *glatt sannsynlighetsforventning* over terningkast. I sjakk er overgangene deterministiske og verdilandskapet *diskontinuerlig* (ett enkelt feiltrekk endrer en stilling fra `+1` til `-1`).
  2. **Ingen innebygd fremdriftsmekanisme i sjakk**: I backgammon beveger brikkene seg kun én vei mot utflytting, så nesten alle partier terminerer i seier eller tap. I deterministisk sjakk kan to svake verdinettverk flytte brikkene frem og tilbake i evige sykler og ende i remis ved 3-gangers gjentakelse eller 100-halvtrekksregelen uten å motta et eneste `+-1`-signal.
- **Hvordan denne forskjellen ivaretas og måles i eksperimentet**:
  - Under trening erstattes terningenes utforskning av eksplisitt `epsilon`-greedy utforskning (`epsilon: 1.0 -> 0.10`) kombinert med et rullende multi-agent motstanderutvalg (5 botter med ulike vekter).
  - Under evaluering (`epsilon = 0.0`) er determinisme en reell metodisk flaskehals mellom to frosne nevrale botter. Derfor logger systemet både `uniqueGamesCount` (antall unike partier), `tieBreakCount` og årsaksfordeling for remis (`3x gjentakelse`, `100-halvtrekk`, `200-halvtrekk`, `patt`).

### 2. Forskningsgrunnlag: KnightCap (1999), Giraffe (2015) og AlphaZero (2018) vs. Denne MVP-en
- **Hva eksisterende litteratur faktisk har vist**:
  - **KnightCap (Baxter, Tridgell & Weaver, 1999)**: Brukte `TDLeaf(lambda)` der TD-oppdateringen ble anvendt på *bladnode-stillingen i et prinsipielt variasjonstre (PV)* funnet av et **alpha-beta-søk**, og krevde spill mot eksterne motstandere med gradvis økende styrke for å lære.
  - **Giraffe (Lai, 2015, kap. 4.4–4.5)**: Kombinerte dypt **alpha-beta-søk** med `TDLeaf(lambda)` og initialiserte nettverket ved **supervised bootstrapping mot en enkel materiell-evalueringsfunksjon** før selvspill, nettopp fordi ren tilfeldig initialisering uten søk sjelden finner sjakkmatt ofte nok i 8×8-sjakk.
  - **AlphaZero (Silver mfl., 2017/2018)**: Lærte fra tilfeldig start uten domenekunnskap, men brukte **Monte Carlo Tree Search (MCTS, 800 simuleringer per trekk)** som en eksplisitt *policy-forbedringsoperator* under selvspillet, og trente verdinettverket mot sluttresultatet `z` (Monte Carlo-mål), ikke 1-ply `TD(0)`-bootstrapping.
- **Hva som er dokumentert vs. hva som er en åpen hypotese i denne MVP-en**:
  - *Dokumentert i litteraturen*: På et 8×8-brett fører kombinasjonen «tilfeldig start + null domenekunnskap + kun 1 halvtrekk uten søk» nesten alltid til høy remisrate og svak taktisk forståelse.
  - *Hypotesen denne MVP-en undersøker*: På et **5×5-brett** (kun 25 ruter, kort avstand mellom kongene, kun 10 brikker per side og mye høyere sannsynlighet for tilfeldige slag og sjakkmatt under tidlig utforskning) skal MVP-en gjøre det mulig å teste empirisk hvor langt en ren 1-ply `TD(0)`-verdifunksjon faktisk kan komme uten søk og uten materiell-initialisering — og hvor den eventuelt stagnerer.

### 3. Hva `V(s)` Betyr Matematisk under 5-Bot Erfaring og `target = -gamma * V_target(s_next)`
- **Matematisk definisjon av `V(s)`**:
  - `V(s)` i `[-1.0, +1.0]` er definert som **forventet sluttresultat `z` sett fra perspektivet til spilleren som er i trekket i stilling `s`** (`+1.0` = seier for spiller i trekket, `0.0` = remis, `-1.0` = tap for spiller i trekket).
- **Hvilken policy lærer `V(s)` verdien av?**:
  - Fordi oppdateringen bruker den *faktisk utførte* neste tilstanden `s_next` fra erfaringsbufferen:
    ```text
    target = -gamma * V_target(s_next)    (for ikke-terminal s_next)
    ```
    og **ikke** en minimax/optimalitets-operator `max_a (-gamma * V_target(applyMove(s, a)))`, er dette **ikke** Q-learning eller minimax-verdiiterasjon.
  - Det er en **1-stegs tilstandsverdi-oppdatering (State-Value TD(0))**. Matematisk konvergerer en slik oppdatering (hvis fordelingen var stasjonær) mot `V^(pi_bar)(s)` — altså forventet partiutfall under **den empiriske blandingspolicyen `pi_bar_buffer` i bottens erfaringsbuffer**.
  - Denne blandingspolicyen `pi_bar_buffer` består av:
    1. Bottens egne historiske trekk over de siste `<= 100 000` overgangene (inkludert en andel `epsilon` tilfeldige utforskningstrekk),
    2. De 4 motstanderbottenes historiske trekk i partiene botten deltok i (også med `epsilon`-utforskning).
  - **Viktig konsekvens**: Hvis en stilling `s` krever ett presist trekk for å unngå tap, men `epsilon`-utforskning eller svake motstandere i bufferen ofte velger feil trekk fra `s`, vil `V_online(s)` trekkes ned mot gjennomsnittet av disse feiltrekkene.
- **Entydig behandling av spillerperspektiv og terminale overganger**:
  - I enhver overgang `s -> s_next` bytter spilleren i trekket fra `player(s)` til `player(s_next) = -player(s)`.
  - Derfor snus alltid fortegnet på neste tilstands verdi: hvis `V_target(s_next)` er `+0.8` (gunstig for motstanderen som nå er i trekket i `s_next`), er målet for spilleren som var i trekket i `s` lik `-gamma * (+0.8) = -0.8`.
  - For **terminale overganger** (`isTerminal(s_next) == true`) brukes **aldri** `V_target(s_next)`. Da settes `target` direkte til det eksakte sluttresultatet sett fra `player(s)` sitt perspektiv:
    - Hvis trekket `s -> s_next` satte motstanderen sjakkmatt: `target = +1.0`.
    - Hvis trekket `s -> s_next` gav remis (patt, 3x gjentakelse, 100- eller 200-halvtrekksregel): `target = 0.0`.
    - (I sjakk kan et eget lovlig trekk `s -> s_next` aldri sette egen konge sjakkmatt i `s_next`; tap `-1.0` oppstår på motstanderens påfølgende halvtrekk `s_prev -> s`, som for overgangen `(s_prev, s)` har `target = +1.0` for motstanderen, og dermed gjennom `target = -gamma * V_target(s)` propagerer `-1.0` tilbake til vårt forrige trekk).

### 4. Forskningsstøtte for Replaybuffer, Målnettverk og «The Deadly Triad» (DQN 2015; Van Hasselt mfl., 2018)
- **Overføring fra DQN (Mnih mfl., 2015) til Tilstandsverdi-TD(0)**:
  - I DQN brukes erfaringsbuffer til å bryte tidsmessig korrelasjon mellom sekvensielle tilstander i samme parti, og et langsomt oppdatert målnettverk (`V_target`) for å hindre at målet flytter seg i takt med prediksjonen ved hvert gradientsteg. Disse to fordelene (avkorrelerte mini-batcher og dempede målsvingninger) gjelder også for tilstandsverdi-TD(0).
  - **Forskjellen fra DQN**: DQN trener handlingsverdier `Q(s, a)` med en eksplisitt `max_{a'}`-operator i målet, som korrigerer for at bufferdataene ble samlet inn med en eldre eller utforskende policy (`off-policy` læring av optimal policy). Vår spesifiserte algoritme bruker tilstandsverdier `V(s)` uten `max`-operator i TD-målet og uten importance sampling (`rho = pi / mu`).
- **«The Deadly Triad» (Van Hasselt mfl., 2018)**:
  - Kombinasjonen av (1) **Funksjonstilnærming** (MLP), (2) **Bootstrapping** (`TD(0)`), og (3) **Off-policy data** (eldre overganger og motstandertrekk i bufferen) utgjør *The Deadly Triad*, der teoretisk konvergens ikke er garantert og vekter eller verdier kan oscillere eller saturere mot `+-1`.
- **Hvordan stabiliteten undersøkes empirisk i laboratoriet**:
  - Systemet bruker tre stabiliserende mekanismer fra spesifiseringen: `tanh`-utgang (begrenser `|V_target(s_next)| <= 1.0`, slik at målverdien aldri kan eksplodere mot uendelig), Huber loss (`delta = 1.0`) og global L2 gradient clipping (`max_norm = 1.0`).
  - I tillegg logger vi tre dedikerte **Deadly Triad-indikatorer** per målerunde:
    1. `weightNormL2`: L2-normen av nettverksvektene `||theta_online||_2`.
    2. `saturationFraction`: Andel tilstander i batchen der `|V_online(s)| > 0.98` (varsler om `tanh`-metning og forsvinnende gradienter `1 - tanh^2(x) -> 0`).
    3. `meanAbsTdError`: Gjennomsnittlig absolutt TD-feil `|V_online(s) - target|`.

### 5. Generell Fremgang vs. Overtilpasning til Treningsmotstandere (Lanctot mfl., 2017)
- **Fleragent-dynamikk og ikke-transitivitet**:
  - Som vist av Lanctot mfl. (2017, *PSRO / Unified Game-Theoretic Approach to Multiagent RL*) kan en lukket populasjon av agenter som kun trener mot hverandre utvikle **sykliske strategier (stein-saks-papir)** eller tilpasse seg de andre bottenes spesifikke svakheter fremfor å lære generell sjakkforståelse.
  - En kandidatbot kan derfor oppnå `> 60 %` mot gjeldende referanse `ref_k`, samtidig som den har blitt **svakere** mot `ref_0_random` eller tidligere frosne referanser `ref_1 .. ref_(k-1)` (*katastrofal glemming / syklisk spesialisering*).
- **Hvordan laboratoriet måler og skiller dette**:
  1. **Dobbel obligatorisk evaluering**: Ved hver målerunde måles hver kandidat både mot **gjeldende referanse (`ref_k`)** og mot **den opprinnelige tilfeldige botten (`ref_0_random`)**. Hvis score mot `ref_k` stiger mens score mot `ref_0_random` faller, vises dette direkte ved å sammenligne Kurve 1 og Kurve 2.
  2. **Historisk Referansematrise (Gauntlet-sjekk)**: Alle tidligere frosne referanser (`ref_0, ref_1, ..., ref_k`) beholdes uendret i minnet/checkpointet. Ved referansepromotering (eller på forespørsel i UI) kjøres en kryss-tabell mot samtlige tidligere referanser for å måle **transitivitet vs. glemming**.

### 6. Hva 335 Inputverdier og ~60 000 Parametere Dokumenterer (Generalisering vs. Pugging)
- **Hva de ekstra inputverdiene (`305 .. 334`) representerer — og hva de fortsatt ikke fanger opp**:
  - De 300 første verdiene representerer nåværende 5×5-brett (`12 * 25`). Verdi `300..304` representerer spiller i trekket, `halfmoveClock / 100`, `plyCount / 200` og om *nåværende* stilling har forekommet 1 eller 2 ganger før.
  - De 30 ekstra verdiene (`305..334`, som kan skrus av/på i eksperimentoppsettet slik at man kan kjøre enten **ren 305-input** eller **utvidet 335-input**) angir hvilke av de 25 målrutene som i ett halvtrekk fører til en tidligere besøkt stilling.
  - **Viktig begrensning**: Selv med 335 inputverdier er observasjonen **ikke fullstendig Markovisk** for vilkårlige flertrekks gjentakelsesbaner: to partihistorikker som ikke har noen *umiddelbare* 1-trekks gjentakelser i `s`, men der den ene historikken tillater en tvungen gjentakelse om 3 halvtrekk og den andre ikke gjør det, vil fortsatt få identisk inputvektor! Dette dokumenteres eksplisitt i grensesnittet.
- **Hvordan vi undersøker Generalisering vs. Memorering (Pugging)**:
  - Med `59 649` parametere kan nettverket i prinsippet memorere verdien av noen tusen hyppig besøkte åpningsstillinger.
  - Vi måler derfor i hver evalueringsrunde:
    1. **Andel tidligere usette stillinger i evaluering (`unseenStatesFraction`)**: Ved hjelp av et Bloom-filter / hash-sett over besøkte treningstilstander måler vi hvor stor andel av stillingene i evalueringspartiene som nettverket *aldri* har sett under trening.
    2. **Hold-out Probe-sett (`20` syntetiske 5×5-teststillinger)**: Vi måler om nettverket rangerer gode trekk over tapende trekk på 20 håndlagde 5×5-stillinger som er eksplisitt ekskludert fra trening.

### 7. Statistisk Tolkning av 3 000 Partier og 95 % Bootstrap-CI (Agarwal mfl., NeurIPS 2021)
- **Hva er den uavhengige observasjonsenheten?**:
  - I bootstrap-formelen som er spesifisert, trekkes enkeltpartier `x_i in {0.0, 0.5, 1.0}` med tilbakelegging.
  - **Tre statistiske forbehold som laboratoriet dokumenterer og kvantifiserer**:
    1. **Pseudoreplikasjon ved deterministisk spill (`N_eff << N`)**: Mellom to frosne nevrale botter med `epsilon = 0` uten tilfeldig tie-break er alle partier med samme farge identiske kloner (`N_eff = 2`). Da undervurderer standard bootstrap usikkerheten grovt. Vi viser derfor også **fargepar- og unik-parti-korrigert `N_eff`** ved siden av standard bootstrap-CI.
    2. **Multiple sammenligninger (Selection Bias blant 5 kandidater)**: Når 5 botter testes samtidig og den med høyest score velges for promotering, øker sannsynligheten for falsk positiv passering av `60 %`-terskelen (`max` over 5 korrelerte kandidater).
    3. **1 Koblet Fleragent-kjøring != 5 Uavhengige Treningsforsøk**: Fordi de 5 bottene spiller mot hverandre og deler overganger fra felles partier i sine buffere, er de **sterkt korrelerte innenfor samme økosystem**. Som Agarwal mfl. (NeurIPS 2021) påpeker, må usikkerhet i selve treningsalgoritmen måles på tvers av **uavhengige eksperiment-seeds (`N_experiments`)**, ikke ved å behandle 5 sam-trenende botter i ett eksperiment som 5 uavhengige forsøk.

### 8. Tolkning av Læringskurver på et 5×5-Brett (Mhalla & Prost, 2013)
- **Spillteoretisk status for Gardners 5×5 Minichess**:
  - Mhalla og Prost (2013, *Gardner's Minichess Variant is Solved and a Draw*) beviste at 5×5-sjakk med Gardners startoppstilling er **svakt løst til remis (`0.0`) ved optimalt spill fra begge sider**.
- **Sammenligning av våre regler med Mhalla & Prost (2013)**:
  - Oppstillingen (`a1..e1 / a2..e2` vs. `a5..e5 / a4..e4`), ett-felts bondetrekk, ingen rokade, ingen en passant, og forvandling til `Q/R/B/N` er **identiske** med Gardners minichess i Mhalla & Prost (2013), med presiseringen at vi bruker eksplisitt 3-gangers gjentakelse, 100 halvtrekk uten bondetrekk/slag (50 trekk) og et absolutt tak på 200 halvtrekk.
- **Hvordan vi skiller bedre forsvar (ekte remis) fra degenerert remis-kollaps**:
  - En økende remisandel i selvspill kan bety to helt motsatte ting: (A) bottene har blitt sterkere og parerer trusler, eller (B) bottene har kollapset til å flytte en brikke frem og tilbake 3 ganger eller unngå alle slag i 100 halvtrekk.
  - Derfor bryter Kurve 4 ned remisandelen i **4 separate årsakskategorier**:
    1. `drawByRepetitionRate` (3-gangers gjentakelse — ofte tegn på syklisk unngåelse hvis den skjer tidlig med fullt materiell),
    2. `drawBy100RuleRate` (100 halvtrekk uten bondetrekk eller slag),
    3. `drawBy200MaxPlyRate` (200 halvtrekk nådd),
    4. `drawByStalemateRate` (patt),
    samt gjennomsnittlig antall **slag og bondetrekk per parti (`capturesAndPawnMovesPerGame`)**.

### 9. Avgrensning av Påstanden «Sjakk uten Søk» (Ruoss mfl., NeurIPS 2024)
- **Skillet mot Ruoss mfl. (NeurIPS 2024, *Grandmaster-Level Chess Without Search*)**:
  - Ruoss mfl. demonstrerte at en 270M-parameter transformer kan spille på mesternivå med kun `1-ply` inferens uten søk under selve partiet. **Men** modellen deres ble trent med *supervised learning på 10 millioner stillinger annotert med Stockfish 16 sine dype alpha-beta søkeverdier* — søket lå altså i **genereringen av treningsmålene**.
- **Hva vår MVP dokumenterer — og hva som fortsatt er uavklart**:
  - I dette laboratoriet er det **null søk både under spilling (inferens) OG under datagenerering (trening)**. Treningsmålene kommer utelukkende fra rå `1-ply TD(0)`-bootstrapping mot terminale spillutfall (`+1, 0, -1`).
  - Resultatene fra denne MVP-en dokumenterer derfor spesifikt hva **søkefri datagenerering + 1-ply TD(0)** klarer å lære fra bunnen av på 5×5-brettet, og utgjør en ren baseline før man eventuelt sammenligner med dypere søk i datagenereringen (som `TDLeaf` eller `MCTS`).

---

## Del 2: Entydig Matematisk Spesifikasjon og Parameterverdier

### A. 5×5-Sjakkvariant og Regelmotor
- **Brettstørrelse**: 5 kolonner (`a, b, c, d, e`) x 5 rader (`1, 2, 3, 4, 5`) = 25 ruter.
- **Startoppstilling**:
  - Hvit: Tårn `a1`, Springer `b1`, Løper `c1`, Dronning `d1`, Konge `e1`, Bønder `a2, b2, c2, d2, e2`.
  - Svart: Tårn `a5`, Springer `b5`, Løper `c5`, Dronning `d5`, Konge `e5`, Bønder `a4, b4, c4, d4, e4`.
  - Hvit trekker først (`turn = +1`).
- **Brikkeregler**:
  - Vanlige sjakkbevegelser for Konge, Dronning, Tårn, Løper og Springer.
  - Bønder går kun 1 felt rett frem til tomt felt (ingen dobbeltsteg) og slår 1 felt diagonalt fremover.
  - Ingen rokade og ingen en passant.
  - Bondeforvandling på rad 5 (Hvit) og rad 1 (Svart): Hvert bondetrekk til siste rad genererer 4 separate lovlige trekk (`promotion in {Q, R, B, N}`).
- **Terminale tilstander og eksakte utfall**:
  - Kongen kan ikke slås; et trekk som etterlater egen konge i sjakk er ulovlig.
  - **Sjakkmatt**: 0 lovlige trekk og egen konge i sjakk -> utfall `-1.0` for spilleren i trekket i den terminale stillingen (`+1.0` for spilleren som utførte trekket).
  - **Patt**: 0 lovlige trekk og egen konge ikke i sjakk -> remis (`0.0`).
  - **Tredje gjentakelse**: Samme brettoppstilling + samme spiller i trekket for 3. gang i partiet -> remis (`0.0`).
  - **100-halvtrekksregel**: `halfmoveClock >= 100` uten bondetrekk eller slag -> remis (`0.0`).
  - **Maksimal partilengde**: `plyCount >= 200` -> remis (`0.0`).

### B. Tilstandskoding (`305` grunnverdier + `30` valgfrie 1-ply gjentakelsesverdier = `335` floats)
1. `x[0 .. 299]` (`300` verdier): 12 binære brikkeplan (`0.0` eller `1.0`), 25 ruter per plan (`[Hvit P, N, B, R, Q, K, Svart p, n, b, r, q, k]`).
2. `x[300]` (`1` verdi): Spiller i trekket (`+1.0` Hvit, `-1.0` Svart).
3. `x[301]` (`1` verdi): `halfmoveClock / 100.0`.
4. `x[302]` (`1` verdi): `plyCount / 200.0`.
5. `x[303 .. 304]` (`2` verdier): Nåværende stillings repetisjonsstatus (`x[303] = 1.0` ved `>= 1` tidligere forekomst, `x[304] = 1.0` ved `>= 2` tidligere forekomster).
6. `x[305 .. 334]` (`30` verdier): 25 målrute-indikatorer for om et lovlig trekk til ruten gir 2. eller 3. gjentakelse, pluss 5 oppsummeringsindikatorer for antall besøkte stillinger siden siste bondetrekk/slag.

### C. Nettverksarkitektur, 1-Ply Trekkvalg og TD(0)-Læring
```text
h1 = ReLU( W1 * x + b1 )          W1: (128, 335), b1: (128)
h2 = ReLU( W2 * h1 + b2 )         W2: (128, 128), b2: (128)
v  = tanh( W3 * h2 + b3 )         W3: (1, 128),   b3: (1),  v in [-1.0, +1.0]
```
- **1-Ply Trekkvurdering fra `s` til `s_next = applyMove(s, a)`**:
  ```text
  Hvis s_next er terminal:
    moveValue(s, a) = +1.0   ved sjakkmatt
    moveValue(s, a) =  0.0   ved remis (patt, 3x gjentakelse, 100- eller 200-regel)
  Hvis s_next ikke er terminal:
    moveValue(s, a) = -V_online(s_next)
  ```
- **TD(0)-mål (`target_i`, beregnet uten gradient)**:
  ```text
  Hvis isTerminal == true:
    target_i = terminalOutcomeForMoverInS        (i {-1.0, 0.0, +1.0})
  Hvis isTerminal == false:
    target_i = -gamma * V_target(s_next)         (med standard gamma = 1.0)
  ```
- **Huber Loss (`delta = 1.0`), L2 Gradient Clipping (`maxGradNorm = 1.0`), Adam (`lr = 0.0003`) og Polyak (`tau = 0.005`)**:
  ```text
  error_i = V_online(s_i) - target_i
  loss_i  = 0.5 * (error_i ^ 2)           hvis abs(error_i) <= 1.0
  loss_i  = abs(error_i) - 0.5            hvis abs(error_i) >  1.0
  theta_target = (1.0 - tau) * theta_target + tau * theta_online
  ```

### D. Tabell over Standardparametere

| Parameter | Feltnavn | Standardverdi | Merknad |
| :--- | :--- | :--- | :--- |
| Antall botter | `numBots` | `5` | Separate vekter, målnettverk, optimizere, buffere og tellere |
| Lagstørrelser | `layerSizes` | `335 -> 128 -> 128 -> 1` | `59 649` parametere per nettverk (`238.6 KB`) |
| Diskonteringsfaktor | `gamma` | `1.0` | `target = -gamma * V_target(s_next)` |
| Læringsrate | `learningRate` | `0.0003` | Adam (`beta1 = 0.9`, `beta2 = 0.999`, `eps = 1e-8`) |
| Batchstørrelse | `batchSize` | `256` | Trekkes uniformt fra bottens erfaringsbuffer |
| Maks bufferstørrelse | `replayBufferSize` | `100 000` | Kompakt binær ringbuffer (`13.6 MB` per bot, `68 MB` for 5 botter) |
| Min. buffer før trening | `minReplaySize` | `2 000` | Første optimizer-steg starter ved `2 000` overganger |
| Gradient clipping | `maxGradNorm` | `1.0` | Global L2-norm klipping |
| Polyak-faktor | `polyakTau` | `0.005` | Oppdatering av `V_target` etter hvert optimizer-steg |
| Overganger per steg | `transitionsPerStep` | `64` | Konfigurerbart antall nye overganger per optimizer-steg |
| Epsilon (start -> slutt) | `epsilonStart / End` | `1.00 -> 0.10` | Lineær nedtrapping over `50 000` egne treningstrekk (`0.0` i evaluering) |
| Evalueringsintervall | `evalIntervalGames` (`X`) | `5 000` | Konfigurerbar i UI (f.eks. `50`, `500`, `5 000`) |
| Evalueringspartier | `evalGamesPerBot` (`N`) | `200` (konfigurerbar) | 50 % Hvit og 50 % Svart per referanse |
| Promoteringskrav | `promoThreshold` | `> 60 %` og `>= 3 000` partier | Over `60 %` i hver av siste `>= 3` runder + nedre 95 % bootstrap-CI `> 60 %` |

---

## Del 3: Systemarkitektur og Verifikasjonssuite

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                     React + TypeScript Grensesnitt (UI)                      │
│  ┌───────────────────────┬──────────────────────────┬─────────────────────┐  │
│  │ Kontrollpanel,        │ 5×5 Live Sjakkbrett,     │ 4 Utviklingskurver  │  │
│  │ Parameter-editor &    │ RAM/Enhetsstatus         │ + Remis-nedbrytning │  │
│  │ Forskningsdokumentasjon│ & 5 Bot-statuskort      │ + Unike partier / N │  │
│  ├───────────────────────┴──────────────────────────┼─────────────────────┤  │
│  │ Filtrerbar Evalueringstabell + CSV-eksport       │ Verifikasjonssuite  │  │
│  │ (Runde-score, vindu-score, CI, N_eff, Probe-score│ (9 Automatiske Test)│  │
│  └──────────────────────────────────────────────────┴─────────────────────┘  │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ Asynkrone meldinger (Throttled UI Sync)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│               Dedikert Treningsarbeider (Single Background Worker)           │
│  • 5×5 Regelmotor (Gardner) -> 1-Ply Trekkvelger -> TD(0) med Huber Loss     │
│  • 5 Separate Botter (V_online, V_target, Adam, 100k Kompakt Buffer)         │
│  • Evaluering mot ref_k og ref_0_random + Gauntlet + 20 Hold-out Probes      │
│  • Atomisk Checkpoint-rotasjon i lokal IndexedDB + Fil-eksport/import        │
└──────────────────────────────────────────────────────────────────────────────┘
```

export type BotEmotion =
  | 'neutral'         // Rolig, vennlig, observant
  | 'thinking'        // Konsentrert, tenkende blikk, tannhjul/antenne
  | 'surprised'       // Overrasket når spilleren tar en av botens brikker
  | 'despair'         // Komisk fortvilet når dronningen/tårnet blir slått
  | 'proud'           // Stolt og fornøyd når botten tar en brikke
  | 'worried'         // Bekymret når botten ligger under i materiell
  | 'check'           // Nervøs/skjelvende når kongen er i sjakk
  | 'checkmate_loss'  // Dramatisk komisk tap ved sjakkmatt mot botten
  | 'checkmate_win'   // Seiersfeiring hvis botten vinner
  | 'draw';           // Fredelig remis

export interface BotEmotionData {
  emotion: BotEmotion;
  label: string;
  speechText: string;
  badgeClass: string;
  soundCue?: string;
}

// A little Vidarbha-Marathi (वऱ्हाडी) sentence generator so the streets don't repeat the same few
// lines: it stitches friendly, everyday phrases from small word banks. Not a language model — a
// grammar of templates — but it gives endless, natural-sounding variety for the chatter, the
// shopkeepers and the "smart" storyteller NPC.
//
// TODO-VERIFY: the words and the Varhadi flavour ("हाय", "लय", "भाऊ", "मंग", "राव", "बरं का") are
// everyday and friendly; a Nagpur/Vidarbha speaker should still read over the banks and templates.

export type VoiceKind = "man" | "woman";

const GREET = ["राम राम", "काय भाऊ", "ए मंग", "अरे ऐका", "काय राव", "बरं का"];
const ADDRESS = ["भाऊ", "ताई", "राव", "मंग", "दादा", "पावणं"];
const SUBJECT = ["संत्रं", "तर्री पोहा", "चहा", "सावजी मटण", "वऱ्हाडी थाळी", "आपली मेट्रो", "गल्ली क्रिकेट", "आजचं ऊन", "हा बाजार", "फुटाळ्याचं पाणी"];
const ADJ = ["लय भारी", "एकदम झक्कास", "मस्त", "एकदम कडक", "लय ताजं", "गोड", "भन्नाट"];
const PLACE = ["सिताबर्डी", "धरमपेठ", "फुटाळा", "इतवारी", "सदर", "महाल", "दीक्षाभूमी", "झिरो माईल"];
const VERB_GO = ["जायाचं", "फिरायला जायाचं", "निघायचं"];
const QUESTION = ["कसं चाललंय?", "खाल्लं का?", "बरं हाय ना?", "काय म्हणता?", "येता का संगं?", "झालं का जेवण?"];
const FILLER = ["आसं हाय बघा", "काय सांगू तुले", "मजा हाय आपली", "चालू द्या", "बरं का मंग"];

/** One line of friendly Varhadi, with a plain gloss and a suggested voice. */
export function marathiLine(rand: () => number, voice: VoiceKind = rand() < 0.5 ? "man" : "woman"): { text: string; gloss: string; voice: VoiceKind } {
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const kind = Math.floor(rand() * 5);
  let text: string;
  let gloss: string;
  switch (kind) {
    case 0:
      text = `${pick(GREET)} ${pick(ADDRESS)}, ${pick(QUESTION)}`;
      gloss = "A greeting and a how-are-you.";
      break;
    case 1:
      text = `${pick(SUBJECT)} ${pick(ADJ)} हाय ${pick(ADDRESS)}!`;
      gloss = "Something is really good.";
      break;
    case 2:
      text = `${pick(PLACE)}ला ${pick(VERB_GO)} का ${pick(ADDRESS)}?`;
      gloss = "Shall we go to a place?";
      break;
    case 3:
      text = `${pick(SUBJECT)} खाल्लं का ${pick(ADDRESS)}? ${pick(ADJ)} हाय!`;
      gloss = "Did you eat? It's great.";
      break;
    default:
      text = `${pick(FILLER)}, ${pick(SUBJECT)} ${pick(ADJ)} हाय राव`;
      gloss = "Small talk about everyday things.";
  }
  return { text, gloss, voice };
}

/** The "smart" storyteller strings a couple of clauses together, so it reads as a thought. */
export function smartLine(rand: () => number): { text: string; gloss: string; voice: VoiceKind } {
  const a = marathiLine(rand, "man");
  if (rand() < 0.5) return a;
  const b = marathiLine(rand, "man");
  return { text: `${a.text} ${b.text}`, gloss: `${a.gloss} ${b.gloss}`, voice: "man" };
}

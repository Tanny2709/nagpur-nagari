// The spoken lines, as a fixed set rendered to real audio clips (tools/voices/render.mjs →
// public/audio/voices/<id>.m4a) and played positionally through the game's 3D audio
// (world/voiceClips.ts). This replaces the browser's text-to-speech, which can't be mixed,
// positioned or recorded and reads only the punctuation on devices without a Marathi/Hindi voice.
//
// The clips are rendered with a real Hindi voice (reads Marathi's Devanagari well). TODO-VERIFY /
// LICENCE: the placeholder clips are made with the macOS system voice — replace them with an
// open/licensed voice before any public release (the render script makes it a one-liner to redo).

export type Voice = "man" | "woman";

export interface VoiceLine {
  id: string;
  /** The category: "greet" for passers-by, a vendor key, or "smart" for the storyteller. */
  cat: string;
  text: string;
  gloss: string;
  voice: Voice;
}

export const VOICE_LINES: VoiceLine[] = [
  // Passers-by.
  { id: "greet-1", cat: "greet", text: "काय भाऊ, कसं चाललंय?", gloss: "How's it going, friend?", voice: "man" },
  { id: "greet-2", cat: "greet", text: "राम राम मंडळी!", gloss: "Greetings, everyone!", voice: "man" },
  { id: "greet-3", cat: "greet", text: "आज लय गरमी हाय राव.", gloss: "It's really hot today.", voice: "man" },
  { id: "greet-4", cat: "greet", text: "चहा पिऊ या का जरा?", gloss: "Shall we grab some tea?", voice: "woman" },
  { id: "greet-5", cat: "greet", text: "तर्री पोहा खाल्ला का सकाळी?", gloss: "Did you have tarri poha this morning?", voice: "woman" },
  { id: "greet-6", cat: "greet", text: "सिताबर्डीला जायचंय का?", gloss: "Heading to Sitabuldi?", voice: "man" },
  { id: "greet-7", cat: "greet", text: "अरे व्वा, एकदम झक्कास!", gloss: "Oh wow, first-class!", voice: "woman" },
  { id: "greet-8", cat: "greet", text: "सावकाश जा रे, घाई नको.", gloss: "Go slow, no rush.", voice: "man" },

  // Vendors, by what they sell.
  { id: "chai-1", cat: "chai", text: "चहा घ्या साहेब, एकदम कडक!", gloss: "Have tea, sir — really strong!", voice: "man" },
  { id: "chai-2", cat: "chai", text: "गरमागरम चहा, या या!", gloss: "Piping hot tea, come!", voice: "woman" },
  { id: "snacks-1", cat: "snacks", text: "तर्री पोहा तयार हाय, घ्या!", gloss: "Tarri poha's ready!", voice: "man" },
  { id: "snacks-2", cat: "snacks", text: "समोसा गरम हाय साहेब!", gloss: "Samosas are hot!", voice: "man" },
  { id: "panipuri-1", cat: "panipuri", text: "पाणीपुरी खा ना भाऊ, तिखट!", gloss: "Have pani puri, spicy!", voice: "woman" },
  { id: "fruit-1", cat: "fruit", text: "ताजे संत्रे घ्या, गोड हायेत!", gloss: "Fresh sweet oranges!", voice: "man" },
  { id: "veg-1", cat: "veg", text: "ताजी भाजी घ्या ताई!", gloss: "Fresh vegetables, sister!", voice: "woman" },
  { id: "restaurant-1", cat: "restaurant", text: "या साहेब, सावजी मटण तयार!", gloss: "Come, Saoji mutton's ready!", voice: "man" },
  { id: "restaurant-2", cat: "restaurant", text: "वऱ्हाडी थाळी घ्या, पोटभर!", gloss: "Have the Varhadi thali!", voice: "woman" },
  { id: "sweets-1", cat: "sweets", text: "गोडाधोड घ्या, ताजे पेढे!", gloss: "Have fresh pedhas!", voice: "man" },
  { id: "clothing-1", cat: "clothing", text: "या ताई, साड्या बघा!", gloss: "Come, see the sarees!", voice: "woman" },
  { id: "auto-1", cat: "auto", text: "गाडीचं काम हाय का साहेब?", gloss: "Any work on your vehicle?", voice: "man" },
  { id: "store-1", cat: "store", text: "या, काय पाहिजे सांगा!", gloss: "Come in, tell me what you need!", voice: "man" },
  { id: "store-2", cat: "store", text: "सगळं मिळंल इथं, बघा!", gloss: "You'll get everything here!", voice: "woman" },

  // The storyteller by the Zero Mile Stone.
  { id: "smart-1", cat: "smart", text: "या साहेब, संत्रानगरीत स्वागत हाय तुमचं!", gloss: "Welcome to the orange city!", voice: "man" },
  { id: "smart-2", cat: "smart", text: "झिरो माईल म्हणजे देशाचा मधोमध, बरं का!", gloss: "Zero Mile is the centre of the country!", voice: "man" },
  { id: "smart-3", cat: "smart", text: "सावजी जेवण खाल्लं का? एकदा खाऊन बघा!", gloss: "Have you tried Saoji food? Do try it!", voice: "man" },
  { id: "smart-4", cat: "smart", text: "आपली मेट्रो बघा, लय झक्कास झालीय!", gloss: "See our Metro, it's turned out great!", voice: "man" },
  { id: "smart-5", cat: "smart", text: "फुटाळ्याच्या तळ्यावर संध्याकाळी जाऊन या.", gloss: "Go to Futala lake in the evening.", voice: "man" },
  { id: "smart-6", cat: "smart", text: "दीक्षाभूमी बघितली का? शांत जागा हाय.", gloss: "Have you seen Deekshabhoomi? A peaceful place.", voice: "man" },
  { id: "smart-7", cat: "smart", text: "उन्हाळ्यात संत्रे खा, थंडी राहते बघा!", gloss: "Eat oranges in summer, keeps you cool!", voice: "man" },
  { id: "smart-8", cat: "smart", text: "गल्ली क्रिकेट खेळलं का कधी? मजा येते राव!", gloss: "Ever played gully cricket? It's fun!", voice: "man" },
];

const byCat = new Map<string, VoiceLine[]>();
for (const l of VOICE_LINES) (byCat.get(l.cat) ?? byCat.set(l.cat, []).get(l.cat)!).push(l);

/** A random line in a category (falls back to the general store patter). */
export function pickLine(cat: string): VoiceLine {
  const list = byCat.get(cat) ?? byCat.get("store")!;
  return list[Math.floor(Math.random() * list.length)];
}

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
  { id: "greet-1", cat: "greet", text: "अरे राव, काय चाललंय आज भाऊ?", gloss: "Hey buddy, how's it going today?", voice: "man" },
  { id: "greet-2", cat: "greet", text: "ताई, तर्री पोहा एकदम झक्कास हाय!", gloss: "Sister, the tarri poha is absolutely top‑notch!", voice: "woman" },
  { id: "greet-3", cat: "greet", text: "साहेब, संत्रे ताजे घ्या, गोड लय!", gloss: "Sir, grab fresh oranges — they're super sweet!", voice: "man" },
  { id: "greet-4", cat: "greet", text: "या भाऊ, चहा घ्या, एकदम कडक!", gloss: "Come brother, have some tea — it's really strong!", voice: "woman" },
  { id: "greet-5", cat: "greet", text: "बघा राव, रस्तेवर लय भीड हाय!", gloss: "Look buddy, the street's packed solid!", voice: "man" },
  { id: "greet-6", cat: "greet", text: "अरे ताई, काय झालंय आज ताई?", gloss: "Hey sister, what happened today, sister?", voice: "woman" },
  { id: "greet-7", cat: "greet", text: "हाय राव, एकदम झक्कास दिवस हाय!", gloss: "Hey buddy, it's a totally awesome day!", voice: "man" },
  { id: "greet-8", cat: "greet", text: "घ्या साहेब, तर्री पोहा तयार हाय!", gloss: "Take it, sir, the tarri poha's ready!", voice: "woman" },
  { id: "chai-1", cat: "chai", text: "आता चहा घ्या राव, एकदम झक्कास!", gloss: "Here, have some tea, buddy — it's top‑notch!", voice: "man" },
  { id: "chai-2", cat: "chai", text: "भाऊ, तर्री पोहा लय चांगला हाय!", gloss: "Brother, the tarri poha is really tasty!", voice: "man" },
  { id: "chai-3", cat: "chai", text: "ताई, संत्रे घ्या, गोड लय हाय!", gloss: "Sister, take the oranges, they're super sweet!", voice: "man" },
  { id: "chai-4", cat: "chai", text: "साहेब, चहा तयार हाय, या घ्या!", gloss: "Sir, the tea's ready, come grab it!", voice: "man" },
  { id: "chai-5", cat: "chai", text: "काय राव, चहा पिऊन बघा, मजा येईल!", gloss: "What's up, mate? Try the tea, you'll love it!", voice: "man" },
  { id: "chai-6", cat: "chai", text: "एकदम कडक चहा, घ्या तर खूप चांगले!", gloss: "Absolutely strong tea, take it — it's great!", voice: "man" },
  { id: "chai-7", cat: "chai", text: "राव, तर्री पोहा घ्या, पेट भरल जाईल!", gloss: "Buddy, grab the tarri poha, it'll fill you up!", voice: "man" },
  { id: "chai-8", cat: "chai", text: "आता या, चहा घ्या, लय थंड हाय!", gloss: "Come on, have the tea, it's really refreshing!", voice: "man" },
  { id: "snacks-1", cat: "snacks", text: "राव, तर्री पोहा एकदम झक्कास हाय!", gloss: "Hey buddy, the tarri poha is absolutely top-notch!", voice: "man" },
  { id: "snacks-2", cat: "snacks", text: "भाऊ, समोसा गरम घ्या, लय चव!", gloss: "Brother, grab a hot samosa, it's super tasty!", voice: "man" },
  { id: "snacks-3", cat: "snacks", text: "ताई, भाकरवडी ताजा हाय, बघा कसे!", gloss: "Sister, the bhakarvadi's fresh, just look!", voice: "man" },
  { id: "snacks-4", cat: "snacks", text: "साहेब, तर्री लय तीख हाय, घ्या न!", gloss: "Sir, the tarri's really spicy, take it!", voice: "man" },
  { id: "snacks-5", cat: "snacks", text: "या राव, पोहा घ्या, पेट भरल जाईल!", gloss: "Come on buddy, get the poha, you'll fill up!", voice: "man" },
  { id: "snacks-6", cat: "snacks", text: "काय भाऊ, समोसा नाही घेतलं का?", gloss: "What brother, didn't you take a samosa?", voice: "man" },
  { id: "snacks-7", cat: "snacks", text: "एकदम मस्त भाकरवडी, ताई मान्यसील नक्की!", gloss: "Totally awesome bhakarvadi, sister will definitely like it!", voice: "man" },
  { id: "snacks-8", cat: "snacks", text: "झक्कास तर्री पोहा, साहेब एकदा घ्या!", gloss: "First-class tarri poha, sir, try it once!", voice: "man" },
  { id: "panipuri-1", cat: "panipuri", text: "आता या भाऊ, एकदम पाणीपुरी घ्या!", gloss: "Come on brother, take the pani puri — it's spot on!", voice: "woman" },
  { id: "panipuri-2", cat: "panipuri", text: "झक्कास लय मसालेदार पाणीपुरी, ताई घ्या!", gloss: "Top‑notch spicy pani puri, sister, grab some!", voice: "woman" },
  { id: "panipuri-3", cat: "panipuri", text: "राव, काय बघत आहेस? घ्या ना!", gloss: "Hey buddy, what are you looking at? Take it!", voice: "woman" },
  { id: "panipuri-4", cat: "panipuri", text: "साहेब, एकदम ताजे पाणीपुरी तयार हाय!", gloss: "Sir, the pani puri is freshly made right now!", voice: "woman" },
  { id: "panipuri-5", cat: "panipuri", text: "भाऊ, तर्री मिरची लय आहे, घ्या!", gloss: "Brother, the tarri chili is really hot, take it!", voice: "woman" },
  { id: "panipuri-6", cat: "panipuri", text: "ताई, संत्रे सारखे गोड पाणीपुरी घ्या!", gloss: "Sister, sweet pani puri like oranges, take it!", voice: "woman" },
  { id: "panipuri-7", cat: "panipuri", text: "या रे, झक्कास चटपट पाणीपुरी घ्या!", gloss: "Come on, awesome quick pani puri, grab it!", voice: "woman" },
  { id: "panipuri-8", cat: "panipuri", text: "एकदम लय मजा येईल, घ्या भाऊ!", gloss: "Totally loads of fun, take it brother!", voice: "woman" },
  { id: "fruit-1", cat: "fruit", text: "भाऊ संत्रे लय गोड हाय, घ्या ना!", gloss: "Brother, the oranges are super sweet, take them!", voice: "man" },
  { id: "fruit-2", cat: "fruit", text: "राव इथे ये, ताजे संत्रे बघा!", gloss: "Buddy, come here, look at these fresh oranges!", voice: "man" },
  { id: "fruit-3", cat: "fruit", text: "साहेब एकदम झक्कास संत्रे हाय, चखून बघा!", gloss: "Sir, absolutely top-class oranges, taste and see!", voice: "man" },
  { id: "fruit-4", cat: "fruit", text: "ताई या इथे, संत्रे इतके गोड की मन भरेल!", gloss: "Sister, come here, oranges so sweet your heart'll be full!", voice: "man" },
  { id: "fruit-5", cat: "fruit", text: "भाऊ दर काही लय सस्ता, संत्रे घ्या!", gloss: "Brother, everything's damn cheap, grab the oranges!", voice: "man" },
  { id: "fruit-6", cat: "fruit", text: "आजच तोडलेले संत्रे हाय, एकदम ताजे!", gloss: "Picked today, completely fresh!", voice: "man" },
  { id: "fruit-7", cat: "fruit", text: "राव संत्रे घेऊन जा, मला लय आनंद होईल!", gloss: "Buddy, take oranges, I'll be really happy!", voice: "man" },
  { id: "fruit-8", cat: "fruit", text: "साहेब आखिरी टोकरी हाय, लवकर घ्या!", gloss: "Sir, last basket left, take it quick!", voice: "man" },
  { id: "veg-1", cat: "veg", text: "आता ताजे भाज्या घ्या, एकदम झक्कास हाय!", gloss: "Come take fresh veggies — they're top‑notch!", voice: "woman" },
  { id: "veg-2", cat: "veg", text: "राव, बघा कसे हिरवे मिरची लय आहेत!", gloss: "Buddy, look how green the chilies are!", voice: "woman" },
  { id: "veg-3", cat: "veg", text: "ताई, संत्रे घ्या, मीठ गोड हायेत!", gloss: "Sister, grab oranges — sweet as honey!", voice: "woman" },
  { id: "veg-4", cat: "veg", text: "साहेब, कांदे ताजे आहेत, लय घ्या!", gloss: "Sir, onions are fresh, take a lot!", voice: "woman" },
  { id: "veg-5", cat: "veg", text: "या भाऊ, भोपळा एकदम नर्म हाय!", gloss: "Hey brother, pumpkin’s perfectly tender!", voice: "woman" },
  { id: "veg-6", cat: "veg", text: "बघा, टमाटू लय लाल आहेत, घ्या!", gloss: "See, tomatoes are bright red, take them!", voice: "woman" },
  { id: "veg-7", cat: "veg", text: "राव, ककडी ताजे आहे, एकदम कुरकुरी!", gloss: "Buddy, cucumber’s fresh, super crunchy!", voice: "woman" },
  { id: "veg-8", cat: "veg", text: "ताई, शिमला मिरची लय तीखी हाय, घ्या!", gloss: "Sister, bell peppers are spicy hot, take them!", voice: "woman" },
  { id: "restaurant-1", cat: "restaurant", text: "राव, झक्कास तर्री पोहा एकदम हाय घ्या!", gloss: "Buddy, the awesome tarri poha is really ready, take it!", voice: "man" },
  { id: "restaurant-2", cat: "restaurant", text: "ताई, संत्रे गोड हाय, घ्या ना!", gloss: "Sister, the oranges are sweet, come take them!", voice: "woman" },
  { id: "restaurant-3", cat: "restaurant", text: "भाऊ, एकदम लय मसालेदार चहा तयार हाय!", gloss: "Brother, the super spicy tea is totally ready!", voice: "man" },
  { id: "restaurant-4", cat: "restaurant", text: "साहेब, तर्री चटनी बघा, झक्कास हाय!", gloss: "Sir, check the tarri chutney, it's first class!", voice: "woman" },
  { id: "restaurant-5", cat: "restaurant", text: "राव, इथे काय स्पेशल हाय? तर्री पोहा!", gloss: "Buddy, what's special here? Tarri poha!", voice: "man" },
  { id: "restaurant-6", cat: "restaurant", text: "ताई, एकदम ताजे संत्रे घ्या, लय गोड!", gloss: "Sister, grab the totally fresh oranges, super sweet!", voice: "woman" },
  { id: "restaurant-7", cat: "restaurant", text: "भाऊ, झक्कास चहा घ्या, थंड हाय!", gloss: "Brother, take the awesome tea, it's hot!", voice: "man" },
  { id: "restaurant-8", cat: "restaurant", text: "साहेब, या इथे, तर्री पोहा तयार हाय!", gloss: "Sir, come here, the tarri poha is ready!", voice: "woman" },
  { id: "sweets-1", cat: "sweets", text: "भाऊ पेढा घ्या एकदम झक्कास हाय", gloss: "Brother, take pedha — it's absolutely first-class!", voice: "man" },
  { id: "sweets-2", cat: "sweets", text: "ताई बर्फी ताजीच हाय बघा", gloss: "Sister, barfi's fresh — just look!", voice: "man" },
  { id: "sweets-3", cat: "sweets", text: "राव लडू लय गोड हाय घ्या ना", gloss: "Buddy, ladoos are super sweet — take some!", voice: "man" },
  { id: "sweets-4", cat: "sweets", text: "साहेब पेढा बघा मुखात येईल", gloss: "Sir, check the pedha — melts in your mouth!", voice: "man" },
  { id: "sweets-5", cat: "sweets", text: "काय राव मीठा आवडत का पेढा घ्या", gloss: "What's up buddy, like sweets? Grab a pedha!", voice: "man" },
  { id: "sweets-6", cat: "sweets", text: "एकदम ताजे बर्फी हाय भाऊ घ्या", gloss: "Completely fresh barfi, brother — take it!", voice: "man" },
  { id: "sweets-7", cat: "sweets", text: "झक्कास लडू हाय ताई घ्या ना", gloss: "Top-class ladoos, sister — please take!", voice: "man" },
  { id: "sweets-8", cat: "sweets", text: "या राव पेढा चाखून बघा", gloss: "Come buddy, taste-test the pedha!", voice: "man" },
  { id: "clothing-1", cat: "clothing", text: "आता या ताई, नवीन साडी बघा!", gloss: "Come now sister, check out the new sarees!", voice: "woman" },
  { id: "clothing-2", cat: "clothing", text: "एकदम झक्कास पॅटर्न हाय, घ्या ना!", gloss: "Absolutely superb pattern, go on take it!", voice: "woman" },
  { id: "clothing-3", cat: "clothing", text: "राव, लय सस्ते कपडे मिळतील इथे!", gloss: "Buddy, you'll get very cheap clothes here!", voice: "woman" },
  { id: "clothing-4", cat: "clothing", text: "भाऊ, रंग-बिरंगी साडी पाहा, मन खुश होईल!", gloss: "Brother, look at the colorful sarees, you'll be delighted!", voice: "woman" },
  { id: "clothing-5", cat: "clothing", text: "साहेब, स्पेशल काँजीवरम आलेला हाय, बघा एकदा!", gloss: "Sir, a special Kanjivaram has arrived, just take a look!", voice: "woman" },
  { id: "clothing-6", cat: "clothing", text: "ताई, या इथे बसा, चहा पण देईन!", gloss: "Sister, come sit here, I'll even serve tea!", voice: "woman" },
  { id: "clothing-7", cat: "clothing", text: "काय रे, कपडे घ्यायचे नाहीत का?", gloss: "What man, don't you want any clothes?", voice: "woman" },
  { id: "clothing-8", cat: "clothing", text: "एकदम नवा कलेक्शन हाय, लवकर या!", gloss: "Brand new collection, come quick!", voice: "woman" },
  { id: "auto-1", cat: "auto", text: "आता काय सर्व्हिस हवा, राव?", gloss: "What service you need now, buddy?", voice: "man" },
  { id: "auto-2", cat: "auto", text: "तेल बदलला तर गाडी झक्कास चालेल!", gloss: "Change the oil and the car runs perfect!", voice: "man" },
  { id: "auto-3", cat: "auto", text: "पाच मिनिटात सर्व्हिस पूर्ण, बघा!", gloss: "Service done in five minutes, look!", voice: "man" },
  { id: "auto-4", cat: "auto", text: "इंजिन आवाज करत हाय का, भाऊ?", gloss: "Engine making noise, brother?", voice: "man" },
  { id: "auto-5", cat: "auto", text: "असली पार्ट्स फक्त इथे मिळेल, साहेब!", gloss: "Genuine parts only here, sir!", voice: "man" },
  { id: "auto-6", cat: "auto", text: "नागपूरचा सर्व्हिस एकदम लय हाय!", gloss: "Nagpur service is totally top-class!", voice: "man" },
  { id: "auto-7", cat: "auto", text: "गाडी उभ्या ठेवा, मी बघतो!", gloss: "Park the car, I'll check it!", voice: "man" },
  { id: "auto-8", cat: "auto", text: "पुढचं सर्व्हिस विसरू नका, राव!", gloss: "Don't forget the next service, buddy!", voice: "man" },
  { id: "store-1", cat: "store", text: "आता तर्री पोहा घ्या भाऊ एकदम", gloss: "Now take the tarri poha, brother, it's spot on.", voice: "man" },
  { id: "store-2", cat: "store", text: "काय राव, संत्रे ताजे हाय झक्कास", gloss: "What's up buddy, the oranges are fresh, top class.", voice: "woman" },
  { id: "store-3", cat: "store", text: "ताई, चहा एकदम कडक लय घ्या", gloss: "Sister, the tea is really strong, take it.", voice: "man" },
  { id: "store-4", cat: "store", text: "साहेब, दाल तेल लय घ्या या", gloss: "Sir, get the lentils and oil, plenty, come on.", voice: "woman" },
  { id: "store-5", cat: "store", text: "भाऊ, शक्कर लय सस्ती मिळेल एकदम", gloss: "Brother, sugar's cheap, you'll get it for sure.", voice: "man" },
  { id: "store-6", cat: "store", text: "राव, बघा नवीन मसाले आले झक्कास", gloss: "Buddy, look, new spices arrived, awesome.", voice: "woman" },
  { id: "store-7", cat: "store", text: "ताई, पाणी थंड लय घ्या या", gloss: "Sister, cold water's plenty, take it, come.", voice: "man" },
  { id: "store-8", cat: "store", text: "साहेब, मसूर दाल लय ताजा एकदम", gloss: "Sir, fresh masoor dal, plenty, absolutely.", voice: "woman" },
  { id: "smart-1", cat: "smart", text: "बघा राव, यथे इतिहास बोलत आहे", gloss: "Look buddy, history speaks right here", voice: "man" },
  { id: "smart-2", cat: "smart", text: "काय राव, जिंदगीमध्ये धीर धरायचा हवा", gloss: "What buddy, you gotta keep patience in life", voice: "man" },
  { id: "smart-3", cat: "smart", text: "यथे शून्य माईल हा, देशाचा नाभी हाय", gloss: "This Zero Mile is the nation's navel", voice: "man" },
  { id: "smart-4", cat: "smart", text: "सावधान राव, वेळ नाही कोणाच्यासाठी", gloss: "Watch it buddy, time waits for nobody", voice: "man" },
  { id: "smart-5", cat: "smart", text: "आता यथे संत्र्याची बास आत नाही", gloss: "Now the orange fragrance doesn't come here anymore", voice: "man" },
  { id: "smart-6", cat: "smart", text: "भाऊ, सत्य बोलणारा कधी हरत नाही", gloss: "Brother, a truth-speaker never loses", voice: "man" },
  { id: "smart-7", cat: "smart", text: "राव, यथे गप्पा मारणेही कला हाय", gloss: "Buddy, even chatting here is an art", voice: "man" },
  { id: "smart-8", cat: "smart", text: "देवी देवतांची कृपा राहो, चालू राहा", gloss: "May the gods' blessings stay, keep going", voice: "man" },
];

// Station names in Devanagari for the on-train announcements (metro2 MT3). TODO-VERIFY: these are
// best-effort transliterations; a Nagpur/Marathi speaker should confirm them and the real wording.
export const STATION_MARATHI: Record<string, string> = {
  "Agrasen Square": "अग्रसेन चौक",
  Airport: "विमानतळ",
  "Ajni Square": "अजनी चौक",
  "Ambazari Lake": "अंबाझरी तलाव",
  "Chhatrapati Square": "छत्रपती चौक",
  "Congress Nagar": "काँग्रेस नगर",
  "Cotton Market": "कॉटन मार्केट",
  "Dosar Vaisya Square": "दोसर वैश्य चौक",
  "Gaddi Godam Square": "गड्डीगोदाम चौक",
  "Institute of Engineers": "इन्स्टिट्यूट ऑफ इंजिनिअर्स",
  "Jaiprakash Nagar": "जयप्रकाश नगर",
  "Jhasi Rani Square": "झाशी राणी चौक",
  "Kadvi Square": "कडबी चौक",
  "Kasturchand Park": "कस्तुरचंद पार्क",
  "LAD College": "एल ए डी कॉलेज",
  "Nagpur Railway Station": "नागपूर रेल्वे स्थानक",
  "Rachna Ring Road": "रचना रिंग रोड",
  "Rahate Colony": "रहाटे कॉलनी",
  "Shankar Nagar Square": "शंकर नगर चौक",
  Sitabuldi: "सिताबर्डी",
  "Subhash Nagar": "सुभाष नगर",
  "Ujjwal Nagar": "उज्ज्वल नगर",
  "Zero Mile": "झिरो माईल",
};

export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** The clip id for a station's "next station" announcement. */
export const announceId = (name: string) => "ann-" + slug(name);

// Fold the announcements into the line set so the render script makes a clip for each.
for (const [name, mr] of Object.entries(STATION_MARATHI)) VOICE_LINES.push({ id: announceId(name), cat: "announce", text: `पुढील स्थानक, ${mr}.`, gloss: `Next station, ${name}.`, voice: "woman" });

const byCat = new Map<string, VoiceLine[]>();
for (const l of VOICE_LINES) (byCat.get(l.cat) ?? byCat.set(l.cat, []).get(l.cat)!).push(l);

/** A random line in a category (falls back to the general store patter). */
export function pickLine(cat: string): VoiceLine {
  const list = byCat.get(cat) ?? byCat.get("store")!;
  return list[Math.floor(Math.random() * list.length)];
}

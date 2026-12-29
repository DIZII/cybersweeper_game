// Finds profanity in runner aliases. Both the game and the server use it.
// Roots match anywhere in a word; WORDS must be the whole word, because the
// same letters are common inside harmless ones (Dickens, Nazir, cocktail).

const CYRILLIC_ROOTS = [
  "хуй", "хуе", "хуё", "хуя", "хуи", "хую", "хул[ие]", "пизд", "пізд", "бляд", "п[ие]д[ао]р", "підор", "підар",
  "муда[кч]", "мудил", "мудоз", "г[ао]ндон", "залуп", "шлюх", "дроч", "д[оа]лб[оа][её]б", "говн", "гавн", "курв",
  "ублюд", "сучк", "сучар", "жоп", "нигер", "ниггер"
];
// "еб" sits inside Себастьян, небо and хлеб, so it counts only at the start of a word or after a prefix.
const CYRILLIC_STEM = /^(?:[дз]а|на|не|вы|ви|у|по|до|о|об|от|под|про|при|пере|раз|рас|(?:с|из|вз|в)(?=[ъь]))?[ъь]?[её]+б+(?:а|у|л|н|и|ё|е|о|$)/u;
const UKRAINIAN_STEM = /^(?:за|на|ви|у|по|до|від|під|роз|з)?ї+б/u;
const CYRILLIC_WORDS = ["бля", "блять", "сука", "суки", "суку", "сук", "манда", "хй", "хер", "чмо", "еб", "ёб"];

const LATIN_ROOTS = [
  "fuck", "shit", "cunt", "bitch", "nigger", "nigga", "faggot", "whore", "asshole", "pussy", "motherf", "hitler",
  "blya[dt]", "bliad", "pizd", "pidor", "pidar", "mudak", "gandon", "zalup", "dolboeb", "shluh", "kurwa", "xuy", "xui"
];
const LATIN_WORDS = [
  "fck", "fuk", "ass", "dick", "cock", "cum", "slut", "fag", "nazi", "penis", "porn", "rape", "suka", "blya",
  "nahui", "nahuy", "ebat", "eblan", "huilo", "huylo"
];

const HARMLESS = /страху|психу|scunthorpe|shiitake|shitake|snigger/gu;

const TO_CYRILLIC = {
  a: "а", b: "б", c: "с", e: "е", k: "к", m: "м", h: "н", o: "о", p: "р", t: "т", u: "и", x: "х", y: "у", z: "з",
  0: "о", 3: "з", 4: "ч", 6: "б", "@": "а"
};
const TO_LATIN = {
  а: "a", в: "b", с: "c", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", т: "t", х: "x", у: "y", і: "i",
  0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i"
};

const cyrillicPattern = toPattern(CYRILLIC_ROOTS, CYRILLIC_WORDS);
const latinPattern = toPattern(LATIN_ROOTS, LATIN_WORDS);

export function isAliasAllowed(name) {
  const text = String(name).normalize("NFKC").toLowerCase();

  return ![
    [TO_CYRILLIC, /^\p{Script=Cyrillic}+$/u, [cyrillicPattern, CYRILLIC_STEM, UKRAINIAN_STEM]],
    [TO_LATIN, /^\p{Script=Latin}+$/u, [latinPattern]]
  ].some(([lookalikes, script, patterns]) =>
    // Checked as typed too, since a digit may be just a separator: "fuck1you".
    // Words still mixing scripts are skipped, or "Ebony" would read as Russian.
    [text, Array.from(text, (letter) => lookalikes[letter] ?? letter).join("")].some((variant) =>
      getWords(variant).some(
        (word) => script.test(word) && patterns.some((pattern) => pattern.test(word))
      )
    )
  );
}

// Splits into words, but glues single letters back together: "f.u.c.k", "х у й".
function getWords(text) {
  const words = [];
  let previous = "";

  for (const word of text.replace(HARMLESS, " ").split(/[^\p{L}]+/u).filter(Boolean)) {
    if (previous && (word.length === 1 || previous.length === 1)) {
      words[words.length - 1] += word;
    } else {
      words.push(word);
    }

    previous = word;
  }

  return words;
}

// Every letter may be repeated: "fuuuck".
function toPattern(roots, words) {
  const stretch = (source) => source.replace(/\[[^\]]+\]|\p{L}/gu, "$&+");
  return new RegExp(`${roots.map(stretch).join("|")}|^(?:${words.map(stretch).join("|")})$`, "u");
}

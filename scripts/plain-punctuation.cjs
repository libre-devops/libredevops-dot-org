/**
 * A loader that runs on a page after Nextra has compiled it. Nextra turns straight quotes, three full
 * stops and double hyphens into typographic characters and has no setting to stop it. A reader who
 * copies a command or a name out of a sentence then pastes a character no shell takes. The source
 * holds none of these characters (npm test sees to that), so every one of them is put back.
 *
 * Text in a compiled page is always a JavaScript string, which is why a quote goes in as an escape.
 */
const PLAIN = {
    '\u2018': '\\u0027',
    '\u2019': '\\u0027',
    '\u201c': '\\u0022',
    '\u201d': '\\u0022',
    '\u2013': '-',
    '\u2014': '--',
    '\u2026': '...',
};

module.exports = function plainPunctuation(code) {
    return code.replace(/[\u2018\u2019\u201c\u201d\u2013\u2014\u2026]/g, (c) => PLAIN[c]);
};

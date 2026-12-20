'use strict';
/** Look-alike letters (Cyrillic, Greek and others) and the Latin letter each is read as: folded before any class is decided. */
const CONFUSABLE=Object.freeze({'а':'a','в':'b','е':'e','ё':'e','к':'k','м':'m','н':'h','о':'o','р':'p','с':'c','т':'t','у':'y','х':'x','ѕ':'s','і':'i','ї':'i','ј':'j','ԁ':'d','ӏ':'l','ԛ':'q','ԝ':'w','ү':'y','һ':'h','ɡ':'g','ı':'i','ȷ':'j',
 'А':'A','В':'B','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','С':'C','Т':'T','У':'Y','Х':'X','Ѕ':'S','І':'I','Ј':'J','Ү':'Y','Һ':'H',
 'α':'a','β':'b','ε':'e','ι':'i','κ':'k','ν':'v','ο':'o','ρ':'p','τ':'t','υ':'u','χ':'x','γ':'y','ω':'w','Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M','Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Υ':'Y','Χ':'X'});
/** Characters that show nothing (soft hyphen, zero-width spaces and joiners, the byte order mark). */
const INVISIBLE=/[\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]/g;
/** @description The words as written with compatibility forms unified, invisible characters dropped and look-alike letters read as Latin. @param {*} value @returns {string} */
const fold=value=>[...String(value??'').normalize('NFKC').replace(INVISIBLE,'')].map(ch=>CONFUSABLE[ch]||ch).join('');
/** @description Plain words: folded (fold), NFKC, accents folded, lower case, apostrophes dropped, other marks to spaces. @param {*} value @returns {string} */
const norm=value=>fold(value).normalize('NFKD').replace(/[̀-ͯ]/g,'').normalize('NFKC').toLowerCase()
 .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
/** @description Whether norm()ed words hold a phrase as whole words. @param {string} words @param {string} phrase @returns {boolean} */
const has=(words,phrase)=>(' '+words+' ').includes(' '+phrase+' ');
/** Words that name a check that a person is human (the kernel's apply_card_settle.rs HUMAN, word for word). */
const HUMAN=['captcha','recaptcha','hcaptcha','not a robot','are you a robot','are you human','are you a human','verify you are human',
 'verify that you are human','prove you are human','confirm you are human','human verification','security check','type the characters',
 'enter the characters','characters you see','anti spam','spam check'];
/** The kernel's phrases that ask to copy something: they yield to the ordinary-source shapes, as Career's own copying shapes do. */
const HUMAN_COPY=new Set(['type the characters','enter the characters','characters you see']);
/**
 * The kernel's words that also name ordinary things (a person's work on captchas or anti-spam systems, a background "security
 * check"): they are a check only when no ordinary application question is asked (1.82.4). The others always are.
 */
const HUMAN_SOFT=new Set(['captcha','are you a robot','are you human','are you a human','security check','anti spam','spam check']);
/** What is hidden in a hidden-code challenge, and the words that hide it. */
const HIDDEN=new Set(['hidden','secret']),THINGS=new Set(['code','message','word','password','number','phrase']);
/** A challenge's own phrases: what a puzzle asks, and its result. */
const CHALLENGE=['encoded message','encrypted message','solve the puzzle','solve this puzzle','solved the puzzle','solved this puzzle','solving the puzzle',
 'solve the riddle','solve this riddle','solved the riddle','solved this riddle','answer to the puzzle','answer to this puzzle','answer to the riddle',
 'answer to this riddle','solution to the puzzle','solution to this puzzle','solution to the riddle','result of the puzzle'];
const CRACK=new Set(['crack','cracked','cracking','cracks']),THE=new Set(['the','this','our','that']);
/** The words after "cracked the code" that make it the idiom ("cracked the code on growth"), not a challenge. */
const IDIOM=new Set(['on','of','for','to','behind','at','with','which','around']),GO_ON=new Set(['continue','proceed']);
const PUZZLES=new Set(['puzzle','riddle','cipher']);

/*
 * The shapes, as regular expressions over norm()ed words (lower case, one space between words), and the sums over the words
 * as written (RAW). written_answers.py holds the same expressions, character for character; tests/career-answers-check-agree
 * .test.mjs proves they agree on every wording of the table, and tests/career-answers-check-shapes.test.mjs that they are the same.
 */
const VERB='(?:enter|type|retype|re type|input|copy)';
const NUM='(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)';
const ORD='(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|\\d+(?:st|nd|rd|th))';
const THING='(?:code|codes|characters|character|letters|letter|word|words|digits|digit|numbers|number|text)';
/** What may stand before the thing to copy: a determiner, a count, a check's own name. Any other word ("the job code") is not one. */
const BEFORE=`(?:(?:the|these|this|those|following|exact) )*(?:${NUM} )?(?:${NUM} (?:digit|character|letter) )?(?:(?:security|verification|captcha) )?`;
const WHERE='(?:(?:exactly |precisely )?as (?:it|they) appears?|(?:exactly )?as (?:shown|displayed)|shown|displayed|above|below|on the (?:right|left)|(?:that )?you see|(?:in|from|on|inside) (?:the|this) (?:image|picture|graphic|box))';
const MARK='(?:red|green|blue|black|orange|yellow|purple|pink|grey|gray|bold|highlighted|underlined|coloured|colored|distorted|wavy|crossed out|larger|smaller|blurry|blurred|faded|uppercase|lowercase|capital)';
const SHAPES_RE={
 // "Enter the code from the image", "Type the 6 characters shown", "Enter the six-digit code displayed in the image".
 copyShown:new RegExp(`\\b${VERB}(?: in)? ${BEFORE}${THING}(?: exactly| precisely)? ${WHERE}\\b`),
 // "What word is shown in the image?", "What number do you see in the picture below?", "What word is written in the image?"
 askShown:new RegExp('\\b(?:what|which) (?:[a-z0-9]+ ){1,2}(?:is|are|appear|appears|do you see|can you see) (?:shown |displayed |written |printed )?(?:in|on|inside|within) (?:the|this) (?:image|picture|graphic|box|photo|photograph)\\b'),
 // "Type what you see in the picture".
 seeWhat:new RegExp(`\\b${VERB} (?:exactly )?what (?:you see|is shown|is displayed|appears)\\b`),
 // "Enter the verification code", "Enter the security text".
 named:new RegExp(`\\b${VERB}(?: in)? (?:the|this) (?:security|verification|captcha|anti spam|antispam) (?:code|text|word|words|characters|letters|phrase)\\b`),
 // "Enter the text you hear", "Listen to the audio and type the numbers".
 audio:new RegExp(`\\b(?:${VERB}|write) (?:the |what )?(?:${NUM} )?(?:${THING} )?(?:that )?you (?:hear|heard)\\b|\\baudio (?:challenge|captcha|check|test|clip)\\b|\\bplay the audio\\b|\\blisten (?:to )?(?:the |this )?(?:audio|recording|clip|sound)\\b`),
 // "Type the red characters only".
 copyMarked:new RegExp(`\\b${VERB}(?: only)? (?:the |these )?${MARK} ${THING}\\b`),
 // "Please type the two words separated by a space".
 layout:new RegExp(`\\b${VERB}(?: in)? (?:the |these |both |all )?(?:${NUM} )?${THING} (?:separated by|with a space|without spaces|with no spaces|ignoring case|case sensitive|in the same order)\\b`),
 // "Please enter the CAPTCHA", "Complete the captcha to continue".
 captchaDo:new RegExp(`\\b(?:${VERB}|solve|complete|answer|fill in|fill out)(?: in)? (?:the |this )?(?:re captcha|recaptcha|hcaptcha|captcha)\\b`),
 // "What is four plus three?", "What's the sum of 2 and 7?", "Please add 4 and 6".
 sumWords:new RegExp(`\\b${NUM} (?:plus|minus|times|multiplied by|divided by|added to|subtracted from|take away) ${NUM}\\b|\\b(?:sum|total|product|difference) of ${NUM} and ${NUM}\\b|\\badd ${NUM} (?:and|to|plus) ${NUM}\\b|\\bsubtract ${NUM} from ${NUM}\\b|\\bmultiply ${NUM} (?:by|and|times) ${NUM}\\b|\\bdivide ${NUM} by ${NUM}\\b|\\b(?:what is|whats|how much is) ${NUM} and ${NUM}\\b`),
 // "Type the fourth word of this sentence", "the third letter of the word apple".
 nth:new RegExp(`\\b${ORD} (?:word|letter|character|digit|number) (?:of|in|from) (?:the|this|that|these) (?:word|sentence|phrase|alphabet|text|list|line|question|series|sequence)\\b|\\b${VERB} the ${ORD} (?:word|letter|character|digit|number)\\b`),
 // "Bot protection: type the word orange below", "Type the word blue".
 typeWord:new RegExp(`\\b(?:${VERB}|write) (?:in )?the (?:word|words|phrase) [a-z0-9]+(?: [a-z0-9]+)? (?:below|above|here|exactly|to continue|to proceed|to submit|in the (?:box|field|space)|into the (?:box|field|space))\\b|\\b(?:${VERB}|write) (?:in )?the (?:word|words|phrase) [a-z0-9]+$`),
 // "Are you a real person? Type human to continue", "If you are human, leave this field blank".
 realPerson:/\bare you (?:a )?(?:real|live|actual) (?:person|human)\b|\b(?:type|enter|write) (?:the word )?(?:human|person|not a robot|not a bot)\b|\bleave (?:this|the) (?:field|box) (?:blank|empty)\b/,
 // "Human check: what color is the sky?", "To prove you're not a bot, ...", "Click the checkbox to verify you're human".
 declared:/^(?:human|bot|robot|anti bot|antibot|anti robot|anti spam|antispam|spam|captcha)(?: prevention| protection| detection)? (?:check|test|question|verification|challenge)\b|^(?:bot|robot|spam|captcha) (?:protection|prevention|detection)\b|\b(?:verify|prove|confirm|show) (?:that )?(?:you are|youre|you re) (?:human|a human|a person|a real person|real|not a (?:bot|robot))\b|\bnot a bot\b|\bare you a (?:bot|robot)$/,
 // Soft, yielding to an ordinary question: "Verification question: what color is a ripe banana?", "To stop spam, ...".
 softDeclared:/^(?:security|verification|validation|anti fraud|fraud prevention) (?:check|question|test|challenge)\b|\bto (?:help (?:us )?)?(?:stop|prevent|block|reduce|fight|avoid|filter|deter) (?:spam|spammers|bots|robots|automated)\b/,
 // "Select all squares with traffic lights", "Which of these images contains a bicycle?".
 widget:/\bselect all (?:the )?(?:squares|images|pictures|tiles|boxes)\b|\bclick (?:on )?(?:each|all|every) (?:image|images|square|squares|picture|pictures|tile|tiles)\b|\b(?:drag|slide|move) the (?:slider|puzzle|puzzle piece|piece)\b|\bslide to (?:verify|continue|unlock|complete)\b|\bpuzzle piece\b|\brotate the (?:image|picture|object)\b|\bwhich (?:of (?:these|the) )?(?:images|pictures|tiles|squares|photos) (?:contains?|shows?|has|have|includes?)\b|\b(?:select|click|choose|pick) (?:the |each |every |all )?(?:image|images|picture|pictures|tile|tiles|square|squares|photo|photos) (?:with|that|containing|showing)\b/,
 // "human resources", "human rights": not the word human of a check.
 humanNoun:/\bhuman (?=resources?\b|capital\b|rights\b|services\b|factors\b|computer\b|centered\b|centred\b|interest\b|trafficking\b|subjects?\b|biology\b|anatomy\b|geography\b|ecology\b|performance\b|development\b|behaviou?r\b|genetics\b|nutrition\b)/,
 // Words that may name a one-time code: never kept for every form.
 oneTime:/\b(?:code|codes|pin|otp|passcode|token)\b.*\b(?:received|sent|texted|emailed|mailed|authenticator|one time|verification|access|login|sign in)\b|\b(?:received|sent|texted|emailed|authenticator|one time|verification|access|login|sign in)\b.*\b(?:code|codes|pin|otp|passcode|token)\b/,
 // The person's own thing: "Type your cover letter in the box below", "the characters of your middle name", "shown on your ID".
 owned:new RegExp(`\\b(?:${VERB}|write|paste)(?: in)? your\\b|\\b${THING} (?:of|in|from|on) your\\b|\\b(?:on|in|from|of) your\\b`),
 // A named ordinary source: the posting, the job description, an email, an invite, something uploaded, received or held.
 ordinary:/\b(?:in|on|from|of|into|by|via) (?:the |this |that |our |my |their |an |a )?(?:\w+ )?(?:posting|postings|description|listing|ad|advert|advertisement|email|e mail|mail|message|sms|invite|invitation|letter|offer|requisition|id|license|licence|passport|badge|certificate|document|resume|cv|profile|account|portal|website)\b|\byou (?:uploaded|received|were given|were sent|got|hold|have|own|wrote|attached|submitted)\b|\bwe (?:sent|emailed|texted|gave|mailed)\b|\bsent (?:to )?you\b/,
 // A yes or consent word to type: "Type the word YES in the box below to confirm you read the policy".
 consent:new RegExp(`\\b(?:${VERB}|write) (?:the (?:word|words|letters) )?(?:yes|no|i agree|agree|i accept|accept|i confirm|confirm|ok|okay|initials|acknowledged)\\b`),
};
/** A number in the words as written: digits, or a number word from zero to twenty. */
const RAW_NUM='(?:[0-9]+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)';
/**
 * A sum over the words as written (1.82.4): two numbers, in digits or words, with a sign that is only a sum's (+, ×, *, ÷), or
 * two in digits with a sign that is also a range or a size (-, /, x) only where the words ask its result (what is, solve, =)
 * or are nothing else. A sum in words (plus, minus, times) is sumWords.
 */
const RAW_RE={
 sumDigits:new RegExp(`\\b${RAW_NUM}\\s*(?:\\+|×|\\*|÷)\\s*${RAW_NUM}\\b`
  +`|\\b(?:what is|what's|what’s|whats|how much is|solve|calculate|compute|evaluate|work out)\\W+(?:(?:this|the|a|simple|easy|quick|math|maths|arithmetic|problem|question|sum|equation)\\W+)*[0-9]+\\s*(?:-|\\/|x|×|\\+|\\*|÷)\\s*[0-9]+\\b`
  +`|\\b[0-9]+\\s*(?:-|\\/|x|×|\\+|\\*|÷)\\s*[0-9]+\\s*(?:=|equals)|^\\W*[0-9]+\\s*(?:-|\\/|x|×|\\+|\\*|÷)\\s*[0-9]+\\W*$`,'i'),
};
/** The person and the employer, as an ordinary question names them. */
const PERSON='(?:you|your|yours|yourself|youre|you re|youve|you ve|youll|you ll|youd|you d|i|im|i m|ive|i ve|my|me|myself)';
/** What an ordinary question about the person asks: their work, skills, studies, terms, details, consents and plans. */
const TOPIC='(?:experience|experienced|years?|months?|proficient|proficiency|familiar|familiarity|skills?|skilled|expertise|knowledge|comfortable|qualified|qualifications?|certified|certifications?|certificates?|licensed|licenses?|licences?|degrees?|diploma|education|school|university|college|gpa|graduated?|graduation|major|studied|studies|training|trained|courses?|work|works|worked|working|job|jobs|role|roles|position|positions|career|careers|employer|employers|employed|employee|employees|employment|company|companies|organi[sz]ations?|team|teams|managed|manager|management|managing|lead|leading|led|leadership|supervised|supervisor|projects?|portfolio|linkedin|github|website|resume|cv|cover letter|references?|referred|referral|recruiter|hear|heard|sponsorship|sponsor|visa|authori[sz]ed|authori[sz]ation|eligible|eligibility|citizen|citizenship|nationality|clearance|background|drug|criminal|convicted|conviction|felony|consent|agree|acknowledge|certify|attest|policy|policies|terms|privacy|gender|race|ethnicity|veteran|disability|pronouns?|orientation|transgender|hispanic|latino|accommodations?|name|names|email|e mail|phone|mobile|address|city|state|zip|postal|country|county|live|located|location|reside|residence|relocate|relocation|relocating|remote|remotely|hybrid|onsite|on site|office|commute|travel|traveling|travelling|shifts?|schedules?|weekends?|overtime|nights|evenings|hours|full time|part time|on call|rotations?|start|starting|available|availability|notice|salary|pay|paid|compensation|wages?|bonus|equity|benefits|languages?|speak|fluent|tools?|software|editor|programming|coding|developer|developers|engineer|engineering|designer|analyst|built|developed|designed|implemented|used|using|written|wrote|interests?|interested|motivates?|motivation|passion|proud|strengths?|weakness|weaknesses|goals?|achievements?|accomplishments?|summary|patents?|publications?|typing|username|startup|startups|applying|applied|application|interview|interviews|age|birth|relatives?|family|spouse|government|apply|interviewed|whatsapp|contact|contacted|messaging|text messages?|sms|days off|time off|vacation|leave|planned|talent community|opportunities|community|identify|18|21|older|time zone|timezone|arbitration|parking|screening|call|calls|write code|writing code|area code|nickname)';
/** What an ordinary question about the employer asks. */
const EMPLOYER='(?:company|mission|values|culture|products?|services|team|teams|logo|brand|customers?|clients?|organi[sz]ation|business|industry|vision|history|founders?|platform|role|position|job|opening|office|offices|hiring|service|talent community|community|opportunities|interviewed|applied)';
/** The first words of a question or an instruction: such words are not a field's label. */
const NOT_LABEL='(?:what|which|who|whom|whose|where|when|how|why|is|are|was|were|do|does|did|can|could|will|would|should|type|enter|retype|re|input|copy|select|click|choose|pick|drag|slide|solve|complete|listen|spell|count|add|subtract|multiply|divide|calculate|write|please|name the|name this|name a)';
/** The words that may stand before a field's name in its label ("your", "current", "desired", "legal"). */
const LABEL_MOD='(?:your|the|my|a|an|current|desired|expected|preferred|target|minimum|maximum|total|full|legal|first|last|middle|given|family|home|mobile|cell|work|personal|primary|secondary|alternate|permanent|mailing|street|professional|highest|relevant|previous|prior|most recent|recent|annual|hourly|base|earliest|available|intended|proposed|best|main|official|contact|emergency|online)';
/** The words that may follow a field's name in its label ("number", "URL", "per hour", "if any"). */
const LABEL_QUAL='(?:number|address|url|link|profile|handle|username|id|code|date|period|level|status|expectation|expectations|requirement|requirements|range|history|details|information|info|name|title|location|type|source|of residence|optional|required|if any|if applicable|per (?:hour|year|month|week|annum)|in (?:usd|eur|gbp|years|months|weeks|days)|and (?:year|month|date))';
/** Up to three words of a topic may stand before a field's name ("Interview Recording Consent"), but never a question's first word. */
const LABEL_ASK='(?:what|which|who|whom|whose|how|why|when|where|is|are|was|were|do|does|did|can|could|will|would|should)';
/** Words a field's label never holds: a check's, an instruction's, an operation's. */
const LABEL_NOT='(?:bot|bots|robot|robots|human|humans|captcha|spam|verify|verification|check|test|prove|type|typing|enter|write|spell|plus|minus|times|answer)';
/** The field names a short label of an application form gives ("Desired salary", "LinkedIn profile", "City"). */
const LABEL='(?:name|first name|last name|middle name|full name|legal name|preferred name|email|e mail|phone|mobile|telephone|address|street|city|state|province|region|territory|zip|zip code|postal code|postcode|country|county|linkedin|github|website|portfolio|url|cover letter|resume|cv|references?|salary|compensation|pay|start date|availability|notice period|gender|race|ethnicity|veteran status|disability status|pronouns|sexual orientation|citizenship|nationality|visa|sponsorship|work authori[sz]ation|clearance|education|degree|school|university|gpa|experience|years of experience|skills|languages|certifications?|licenses?|current employer|current company|employer|job title|current title|title|location|relocation|travel|shift|schedule|referral|referral source|source|date of birth|summary|headline|additional information|comments|notes|consent|nickname)';
/**
 * The ordinary application questions (1.82.4), each a named shape over norm()ed words: a question is plain only when one of
 * these matches it. Some name their topic outright; the others need the person (you, your, I, my) or the employer (our, we,
 * us) in the same words, or are a field's short label (at most eight words, not opening as a question or an instruction).
 */
const ORDINARY_RE={
 authorisation:/\b(?:authori[sz]ed|authori[sz]ation|eligible|eligibility|right to work|legally (?:able|allowed|permitted|entitled)|permitted to work|entitled to work|work permit|work visa|citizen|citizens|citizenship|green card|permanent resident|nationality|u s person|us person|export controls?|export controlled|itar)\b/,
 sponsorship:/\b(?:sponsor|sponsors|sponsorship|sponsored|visa|visas|immigration|h ?1 ?b)\b/,
 pay:/\b(?:salary|salaries|compensation|wage|wages|hourly rate|pay rate|rate of pay|base pay|desired pay|expected pay|current pay|pay (?:expectation|expectations|range|requirement|requirements)|bonus|equity|remuneration)\b/,
 start:/\b(?:start date|start work|start working|available to start|availability to start|earliest start|when (?:can|could|would) you (?:start|begin|join)|notice period|weeks notice|days notice|date available|availability date|joining date)\b/,
 workplace:/\b(?:relocate|relocation|relocating|commute|commuting|remote|remotely|hybrid|on ?site|in office|work from home|office locations?|work locations?|work settings?|talent hubs?)\b/,
 schedule:/\b(?:shift|shifts|weekend|weekends|overtime|night shift|on call|rotation|rotations|rotating|full time|part time|hours per week|days per week|work schedule)\b/,
 experience:/\b(?:years of (?:[a-z0-9]+ ){0,4}experience|experience (?:with|in|using|working|building|managing|leading)|hands on experience)\b/,
 education:/\b(?:degree|degrees|diploma|educational|education|gpa|graduated|graduation|bachelors?|masters|mba|phd|doctorate|high school|ged|transcripts?|certifications?|certified|licensed|credentials?)\b/,
 clearance:/\b(?:security clearance|clearance|clearances|top secret|ts sci|polygraph|public trust)\b/,
 identity:/\b(?:gender|race|racial|ethnicity|ethnic|hispanic|latino|latina|latinx|veteran|veterans|disability|disabilities|pronouns?|sexual orientation|transgender|lgbtq|self identify|self identification|voluntary self|eeo|date of birth|birth date)\b/,
 referral:/\b(?:how did you (?:first )?(?:hear|learn|find)|where did you (?:first )?(?:hear|find|see|learn)|hear about|heard about|learn about (?:us|this)|referred|referral|referrer|recruiter|employee referral)\b/,
 priorEmployment:/\b(?:previously (?:worked|employed|applied)|ever (?:worked|been employed|applied)|former employee|current employee|been employed by|employed by|provided services|relatives?|family members?|immediate family|spouse|conflicts? of interest|non ?compete|noncompete|non ?competition|noncompetition|non solicitation|government (?:official|officials|employee|agency|contract)|debarred)\b/,
 background:/\b(?:background check|background checks|background screening|background investigation|drug (?:test|tests|testing|screen|screening)|criminal|convicted|conviction|convictions|felony|felonies|misdemeanou?rs?|credit check|e verify|everify|drivers license|driver s license|driving licen[cs]e|driving record)\b/,
 consent:/\b(?:i (?:agree|consent|acknowledge|certify|confirm|understand|accept|attest|authori[sz]e)|do you (?:agree|consent|acknowledge|accept|authori[sz]e|certify)|by (?:checking|clicking|selecting|submitting|signing)|terms and conditions|privacy (?:policy|notice|statement)|data processing|personal (?:data|information)|e ?signature|sign electronically|electronic signature|signature|attestation)\b/,
 prompt:/^(?:tell (?:us|me)|describe|explain|elaborate|share|summari[sz]e|walk (?:us|me) through|give (?:us |me )?an example|provide (?:an )?examples?|briefly (?:describe|explain|tell|share)|in (?:a few|two or three|your own) (?:sentences|words)|please (?:describe|explain|share|tell|elaborate|summari[sz]e))\b(?=.*\b(?:you|your|yourself|youre|youve|our|we|us|i|my)\b)/,
 motive:/\bwhy (?:do|did|are|would|should) you\b|\bwhy (?:this|our) (?:role|position|job|company|team)\b|\bwhat (?:interests|excites|motivates|attracts|draws|inspires) you\b|\bwhat makes you\b/,
 hiringTeam:/\b(?:cover letter|hiring team|hiring manager|recruiting team|additional information|anything else (?:you|we))\b/,
 // A follow-up to an ordinary question on the same form: "If Other, please explain:", "Please specify".
 followUp:/^(?:if (?:other|yes|so|no|not|applicable)|other please specify|please (?:specify|explain|elaborate))\b|^(?:please )?(?:describe|explain|specify|elaborate|list|name) (?:one|it|them|this|that|which|how|why|briefly|below)$|^(?:please )?(?:explain|specify|elaborate|tell us more)$/,
 personal:new RegExp(`^(?=.*\\b${PERSON}\\b)(?=.*\\b${TOPIC}\\b)`),
 employer:new RegExp(`^(?=.*\\b(?:our|us|we)\\b)(?=.*\\b${EMPLOYER}\\b)`),
 // A field's short label, the label the whole words (1.82.5): "Desired salary", "Your LinkedIn profile URL", "Notice period".
 label:new RegExp(`^(?!.*\\b${LABEL_NOT}\\b)(?:please )?(?:(?:enter|provide|give|list|add|share|include|upload|attach|confirm) )?(?:${LABEL_MOD} )*(?:(?!${LABEL_ASK}\\b)[a-z]+ ){0,3}${LABEL}(?: ${LABEL_QUAL})*$`),
};
/** humanNoun as a replacement over every place it is found (written_answers.py re.sub replaces every one too). */
const HUMAN_NOUN=new RegExp(SHAPES_RE.humanNoun.source,'g');
/** @description Whether norm()ed words match one named shape. @param {string} name @param {string} words @returns {boolean} */
const shape=(name,words)=>SHAPES_RE[name].test(words);
/** @description Whether the thing to copy is the person's own, comes from a named ordinary source, or is a consent word. */
const yields=words=>shape('owned',words)||shape('ordinary',words)||shape('consent',words);
/**
 * @description Whether a question is an ordinary application question (ORDINARY): one named ordinary shape matches its words.
 * Only such a question's answer is kept for every form that asks it. Pure. @param {string} text @returns {boolean}
 */
const ordinary=text=>{const words=norm(text);return Object.values(ORDINARY_RE).some(expression=>expression.test(words));};
/** The named shapes, each a pure test of a question's words (tests/career-answers-check-shapes.test.mjs tests each alone). */
const SHAPES=Object.freeze(Object.fromEntries([...Object.keys(SHAPES_RE).map(name=>[name,text=>shape(name,norm(text))]),['sumDigits',text=>RAW_RE.sumDigits.test(fold(text))],
 ...Object.keys(ORDINARY_RE).map(name=>['ordinary.'+name,text=>ORDINARY_RE[name].test(norm(text))])]));
/** The copying shapes: each yields to the person's own thing, a named ordinary source and a consent word. */
const COPYING=['copyShown','askShown','seeWhat','named','audio','copyMarked','layout','captchaDo'];
/**
 * @description Whether words challenge the person to copy what a form shows them, or what an audio clip says: one of the
 * copying shapes, unless the thing to copy is the person's own, comes from a named ordinary source, or is a consent word.
 * @param {string} text @returns {boolean}
 */
function picture(text){
 const words=norm(text);
 if(yields(words))return false;
 return COPYING.some(name=>shape(name,words));
}
/**
 * @description The kernel's words this question holds (HUMAN), "human resources" and the like left out, its copying phrases
 * left out where the thing is the person's own or from an ordinary source. @param {string} text @returns {string[]}
 */
function kernelWords(text){
 const words=norm(text).replace(HUMAN_NOUN,'hr '),own=yields(words);
 return HUMAN.filter(phrase=>has(words,phrase)&&!(HUMAN_COPY.has(phrase)&&own));
}
/** @description Whether norm()ed words are a sum asked in words, or the words as written a sum in digits or signs. */
const sum=text=>RAW_RE.sumDigits.test(fold(text))||shape('sumWords',norm(text));
/**
 * @description Whether "crack the code" at word `at` is a challenge: crack, the, an optional hidden or secret, code, and then
 * nothing, or anything but the idiom's words ("to continue" and "to proceed" are the challenge's). @param {string[]} words
 * @param {number} at @returns {boolean}
 */
function cracks(words,at){
 if(!CRACK.has(words[at])||!THE.has(words[at+1]))return false;
 const code=HIDDEN.has(words[at+2])?at+3:at+2;if(words[code]!=='code')return false;
 const next=words[code+1];
 return !next||!IDIOM.has(next)||next==='to'&&GO_ON.has(words[code+2]);
}
/**
 * @description Whether words are a challenge to find or crack a hidden code, a puzzle to solve or one "to continue", or a
 * question asking such a challenge's result. Pure. @param {string} text @returns {boolean}
 */
function challenge(text){
 const plain=norm(text),words=plain.split(' ').filter(Boolean);
 if(CHALLENGE.some(phrase=>has(plain,phrase)))return true;
 if(words.some(word=>PUZZLES.has(word))&&(has(plain,'to continue')||has(plain,'to proceed')))return true;
 return words.some((word,at)=>HIDDEN.has(word)&&THINGS.has(words[at+1])||cracks(words,at));
}
/** A challenge that cannot be an ordinary question: it asks to type its result, or to continue. */
const GOING=/\b(?:enter|type|retype|input|copy|write)\b|\bto (?:continue|proceed|submit|apply)\b|\bbefore you (?:continue|proceed|submit)\b/;
/**
 * @description The check shapes that never yield (1.82.4): a sum, the kernel's firm words, a widget, a copying challenge, a
 * declared check, the Nth word or a word to type (each yields only to the person's own thing, an ordinary source or a consent
 * word), a real person to type, and a challenge that asks to type or to continue. @param {string} text @returns {boolean}
 */
function firmBot(text){
 const words=norm(text);
 if(sum(text)||kernelWords(text).some(phrase=>!HUMAN_SOFT.has(phrase))||shape('widget',words)||picture(text))return true;
 if(shape('declared',words)||shape('realPerson',words))return true;
 return !yields(words)&&(shape('nth',words)||shape('typeWord',words));
}
function firm(text){
 return firmBot(text)||challenge(text)&&GOING.test(norm(text));
}
/** @description The check words that yield to an ordinary question (HUMAN_SOFT, softDeclared, a challenge with no instruction). */
const softBot=text=>kernelWords(text).some(phrase=>HUMAN_SOFT.has(phrase))||shape('softDeclared',norm(text));
const soft=text=>softBot(text)||challenge(text);
/*
 * The whole text (1.82.5). The words are cut into parts where a second request may be joined to a first (SPLIT, over the words
 * as written); every part must be an ordinary question with no residue the shape does not explain, or harmless framing. The
 * expressions are written_answers.py's too, character for character (WHOLE_PATTERNS).
 */
/** The words that begin an instruction or a question joined to an ordinary one after a comma. */
const JOIN='(?:then|and then|also|and also|after that|afterwards|next|finally|additionally|plus|before (?:you|submitting|proceeding|continuing)|to (?:proceed|continue|submit|confirm|verify|prove|show|stay)|if you are|(?:please )?(?:type|enter|write|spell|reply|respond|answer|input|copy|retype|add|subtract|multiply|divide|solve|count|name|select|click|choose|pick|leave|ignore|include)|what|which|how many|how much|who|where|when|why)';
/** A number, in digits or in words, as a sum or another operation on numbers writes it. */
const NUMS='(?:[0-9]+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)';
/** An operation on numbers, in words. */
const OPS='(?:plus|minus|times|multiplied by|divided by|added to|subtracted from|take away|less(?! than)|more than)';
/** The person, or what an earlier part named (its, their), as the object of an instruction that is theirs to give. */
const OWN='(?:you|your|yours|yourself|youre|youve|youd|youll|i|im|ive|my|me|myself|its|their)';
/** A consent word, which a form may ask the person to type. */
const AGREE='(?:yes|no|i agree|agree|i accept|accept|i confirm|confirm|ok|okay|acknowledged)';
const WHOLE_RE={
 // Where the words are cut into parts: a sentence's end, a colon, an equals sign, a spaced dash or slash, an en or em dash, a
 // comma before an instruction or a question, and the joining words of a second request.
 split:new RegExp(`\\s*(?:[?!;]+|\\.(?=\\s|$)|:(?=\\s|$)|=|\\s[-–—]+\\s|[–—]+|\\s\\/\\s|,(?=\\s*${JOIN}\\b)|\\s(?:and then|followed by|and also)\\s|\\s(?:and|or)\\s(?=(?:what|which|how many|how much|who|where|when|why)\\b))\\s*`,'i'),
 // Harmless framing around an ordinary question: optional, required, a unit, a format, yes or no.
 framing:/^(?:optional|required|mandatory|not required|if any|if applicable|if so|please|yes or no|yes no|please answer yes or no|answer yes or no|select one|choose one|please select (?:one|the appropriate statement)|select the appropriate statement|select all that apply|check all that apply|choose all that apply|or any of its (?:subsidiaries|affiliates)|(?:please )?(?:respond|reply|answer|enter|write|put) (?:with )?(?:n a|na|none|not applicable)|name of (?:employee|referrer|organization|organisation|company|event)(?: (?:or |and )?(?:employee|referrer|organization|organisation|company|event))*|(?:mm|dd|yy|yyyy)(?: (?:mm|dd|yy|yyyy)){0,2}|e g|eg|for example|in (?:years|months|weeks|days|hours|usd|eur|gbp|dollars)|years|months|weeks|days|hours|usd|eur|gbp|cad|aud|dollars|per (?:hour|year|month|week|annum)|annual|annually|hourly|monthly|numbers only|digits only|whole numbers only|in your own words|briefly)$/,
 // Residue in an ordinary part: an operation on numbers (two numbers, one beside an operation, a number doubled or halved).
 arithmetic:new RegExp(`\\b${NUMS}(?: [a-z]+){0,2} ${OPS}(?: [a-z]+){0,2} ${NUMS}\\b|\\b(?:plus|minus|times|multiplied by|divided by|added to|subtracted from|take away) ${NUMS}\\b|\\b${NUMS} (?:and|or) ${NUMS} (?:added|multiplied|summed|together)\\b|\\b(?:half of|double|twice|triple|square of|sum of|product of|average of|difference (?:of|between))(?: [a-z]+){0,3} ${NUMS}\\b|\\b${NUMS} (?:doubled|halved|squared|cubed|tripled)\\b|\\badd (?:the )?(?:digits |numbers )?${NUMS} (?:and|to) ${NUMS}\\b|\\b${OPS} the (?:number|numbers|count|total|sum) of\\b|\\bless ${NUMS}\\b`),
 // Residue: a word, a number or letters to type that are not a consent word ("the word blue", "the number seven").
 mention:new RegExp(`\\bthe (?:word|words|phrase) (?!${AGREE}\\b)[a-z]+\\b|\\bthe (?:number|numbers|digit|digits|letter|letters|characters?) ${NUMS}\\b`),
 // Residue: an instruction to type what is not the person's own ("by typing the word blue", "Type the number seven").
 instruction:new RegExp(`\\bby (?:typing|writing|entering|spelling|answering|replying|including|adding|saying)\\b(?!.*\\b${OWN}\\b)|^(?:please )?(?:type|enter|write|spell|reply|respond|answer|input|retype|copy|add|subtract|multiply|divide|solve|count|include)\\b(?!.*\\b${OWN}\\b)`),
 // Residue: the person's fact changed before it is given ("spelled backwards", "without the first digit", "the sum of its digits"):
 // a part that asks it asks for something other than the fact itself.
 transform:/\bbackwards?\b(?! compatib)|\bin reverse\b(?! chronolog)|\breversed\b(?! (?:on|by|in|the|a|an|decision|course))|\bwithout (?:the |its |your )?(?:first|last|final|second|third|middle)(?: [a-z0-9]+)? (?:digits?|letters?|characters?|numbers?|words?)\b|\bevery (?:other|second|third) (?:digits?|letters?|characters?|numbers?|words?)\b|\b(?:sum|total|product) of (?:its|the|your|their|all)(?: [a-z]+){0,2} (?:digits|numbers|letters)\b/,
 // Residue over the words as written: a sum sign before a number ("in weeks + 3"), never "3+ platforms" or "C++".
 sign:/(?:^|\s)[+×*÷]\s*[0-9]/,
};
/** Abbreviations whose dots end no sentence ("U.S.", "e.g.", "Inc."). */
const DOTTED=/\b(?:[A-Za-z]\.){2,}/g,ABBREVIATION=/\b(etc|inc|co|ltd|jr|sr|dr|mr|mrs|ms|st|vs|approx|dept|corp)\./gi;
/** A plural written into a word ("location(s)"): part of that word, never a part of its own. */
const PLURAL=/([A-Za-z])\((s|es)\)/g;
/** What a bracket holds: each its own part. */
const BRACKETED=/\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/g;
/**
 * @description The parts of a question's words, each as written and as plain words: a bracket's content its own part, the rest
 * cut where a second request may be joined (WHOLE_RE.split). @param {string} text @returns {{raw:string,words:string}[]}
 */
function partsOf(text){
 const inner=[];
 const outer=fold(text).replace(DOTTED,found=>found.replace(/\./g,'')).replace(ABBREVIATION,'$1').replace(PLURAL,'$1$2').replace(BRACKETED,(_,a,b,c)=>{inner.push(a??b??c??'');return ' ';});
 return [...inner,outer].flatMap(piece=>piece.split(WHOLE_RE.split)).map(raw=>({raw:raw.trim(),words:norm(raw)})).filter(part=>part.words);
}
/** One word of a short list of names: a capital or a digit first ("SHRM-CP", "C++", "HCM"). */
const NAME_TOKEN=/^[A-Z0-9][A-Za-z0-9+#.&'’-]*$/;
/** Instruction and check words that a short list of names never holds. */
const NOT_NAMES=new Set(['type','enter','write','spell','reply','answer','input','copy','add','solve','name','select','click','leave','plus','minus','times','bot','robot','human','captcha','spam','verify','verification','check','test','prove']);
/**
 * @description Whether a part is a short list of names (at most four words, each starting with a capital or a digit, "SHRM-CP or
 * PHR", "HCM"): it names what the question is about and asks nothing. @param {string} raw @returns {boolean}
 */
function namesList(raw){
 const tokens=raw.split(/[\s,\/]+/).filter(token=>token&&!['or','and','&'].includes(token));
 // A list of names may end in "etc." ("LinkedIn, Indeed, etc."): it adds no word that could ask anything.
 if(tokens.length>1&&/^etc\.?$/i.test(tokens.at(-1)))tokens.pop();
 return tokens.length>0&&tokens.length<=4&&tokens.every(token=>NAME_TOKEN.test(token)&&!NOT_NAMES.has(token.toLowerCase()));
}
/** @description Whether an ordinary part holds residue its shape does not explain (WHOLE_RE arithmetic, mention, instruction, transform, sign). */
const residue=part=>['arithmetic','mention','instruction','transform'].some(name=>WHOLE_RE[name].test(part.words))||WHOLE_RE.sign.test(part.raw);
/** @description Whether one part is an ordinary question with nothing its shape does not explain. */
const ordinaryPart=part=>Object.values(ORDINARY_RE).some(expression=>expression.test(part.words))&&!residue(part);
/**
 * @description Whether the whole text is one ordinary question (1.82.5): at least one ordinary part, and every other part harmless
 * framing or a short list of names. @param {string} text @returns {boolean}
 */
function whole(text){
 let asked=false;
 for(const part of partsOf(text)){
  if(ordinaryPart(part)){asked=true;continue;}
  if(!WHOLE_RE.framing.test(part.words)&&!namesList(part.raw))return false;
 }
 return asked;
}
/** Letters of the scripts whose look-alikes CONFUSABLE folds. */
const LOOKALIKE=/[\u0370-\u03FF\u0400-\u04FF\u0500-\u052F]/;
/**
 * @description Whether the words are disguised or not English: a word written in two alphabets (Latin with a look-alike), or
 * letters of another script left once the look-alikes are folded and the accents dropped. Such a question is never plain.
 * @param {string} text @returns {boolean}
 */
function disguised(text){
 const raw=String(text??'').normalize('NFKC').replace(INVISIBLE,'');
 if(raw.split(/\s+/).some(word=>/[A-Za-z]/.test(word)&&LOOKALIKE.test(word)))return true;
 return [...fold(raw).normalize('NFKD').replace(/[̀-ͯ]/g,'')].some(ch=>ch.charCodeAt(0)>127&&/\p{L}/u.test(ch));
}
/**
 * @description Whether a question is a check that a person, not a program, is applying (ADR-231 decision 7): firm or soft bot
 * check shapes and arithmetic, excluding posting puzzles. Every answering profile stops on one. Pure. @param {string} text @returns {boolean}
 */
const botCheck=text=>firmBot(text)||softBot(text)&&!ordinary(text)||partsOf(text).some(part=>firmBot(part.raw)||WHOLE_RE.arithmetic.test(part.words));
/** @description Whether a question is a puzzle the posting sets (a hidden code, crack the code, a riddle). Pure. @param {string} text @returns {boolean} */
const puzzle=text=>challenge(text);
/**
 * @description Whether a question is a check that a person is applying: in the strict profile (and when no profile is named)
 * any firm/soft check or posting puzzle; in the reasoning profile a bot check only (ADR-231 decision 7). Nothing of Career's
 * drafts or keeps an answer to a check or puzzle. Pure. @param {string} text @param {string} [answering] 'strict' or 'reasoning'. @returns {boolean}
 */
const CHECK_CACHE=new Map(),CLASS_CACHE=new Map();
const isCheck=(text,answering)=>{
 const key=(answering==='reasoning'?'r:':'s:')+String(text??'');
 if(CHECK_CACHE.has(key))return CHECK_CACHE.get(key);
 if(CHECK_CACHE.size>4000)CHECK_CACHE.clear();
 const got=answering==='reasoning'?botCheck(text):(firm(text)||soft(text)&&!ordinary(text)||partsOf(text).some(part=>firm(part.raw)||WHOLE_RE.arithmetic.test(part.words)));
 CHECK_CACHE.set(key,got);return got;
};
/**
 * @description Whether words name a check that a person is human, one that changes each time its form opens: the kernel's
 * words, a widget, or a challenge to copy what the form shows or an audio clip says (picture). A declared check, a sum, the
 * Nth word or a word to type asks the same each time (isCheck). @param {string} text @returns {boolean}
 */
function human(text){
 if(!isCheck(text))return false;
 const words=norm(text),said=kernelWords(text);
 return said.some(phrase=>!HUMAN_SOFT.has(phrase))||said.length>0&&!ordinary(text)||shape('widget',words)||picture(text);
}
/** @description Whether words declare a human or bot check ("Anti-bot question: ...", "To prove you're not a bot, ..."). @param {string} text @returns {boolean} */
const declared=text=>shape('declared',norm(text));
/** Words that may name something a form shows (1.82.2): a code, characters, letters, digits, numbers or text, and where it is. */
const MAYBE_THING=/\b(?:code|characters|letters|digits|numbers|text)\b/,MAYBE_SHOWN=/\b(?:image|picture|graphic|box|shown|displayed)\b/;
/**
 * @description A question's class (1.82.4, failing closed): 'check' when a check shape says so (isCheck); 'uncertain' when its
 * words may name something a form shows or a one-time code, or match no ordinary application question; 'plain' only when an
 * ordinary shape matches (ORDINARY). An uncertain answer is kept for the jobs its approval named only (career-apply-written.js),
 * until the person widens it on Saved answers, and Career's model never reads it. @param {string} text @returns {string}
 */
function classOf(text){
 const key=String(text??'');
 if(CLASS_CACHE.has(key))return CLASS_CACHE.get(key);
 if(CLASS_CACHE.size>4000)CLASS_CACHE.clear();
 let got;
 if(isCheck(key))got='check';
 else{
  const words=norm(key);
  if(!shape('owned',words)&&MAYBE_THING.test(words)&&MAYBE_SHOWN.test(words)||shape('oneTime',words))got='uncertain';
  // 1.82.5: plain only when the whole text is one ordinary question, in plain letters.
  else got=!disguised(key)&&whole(key)?'plain':'uncertain';
 }
 CLASS_CACHE.set(key,got);return got;
}
/** @description Whether a question is uncertain (classOf): not a check, and not an ordinary application question. @param {string} text @returns {boolean} */
const uncertain=text=>classOf(text)==='uncertain';
/** Each shape's expression as written, so a test can prove written_answers.py holds the same, character for character. */
const sourcesOf=table=>Object.freeze(Object.fromEntries(Object.entries(table).map(([name,expression])=>[name,expression.source])));
const PATTERNS=sourcesOf(SHAPES_RE),RAW_PATTERNS=sourcesOf(RAW_RE),ORDINARY_PATTERNS=sourcesOf(ORDINARY_RE),WHOLE_PATTERNS=sourcesOf(WHOLE_RE);
/** The other expressions of the whole text and of the folding, as written, for the same proof. */
const AUX_PATTERNS=sourcesOf({dotted:DOTTED,abbreviation:ABBREVIATION,plural:PLURAL,bracketed:BRACKETED,nameToken:NAME_TOKEN,lookalike:LOOKALIKE,invisible:INVISIBLE});
/** The ordinary shapes' names, in order. */
const ORDINARY=Object.freeze(Object.keys(ORDINARY_RE));
module.exports={norm,fold,partsOf,whole,disguised,human,declared,picture,uncertain,sum,challenge,botCheck,puzzle,isCheck,classOf,ordinary,SHAPES,PATTERNS,RAW_PATTERNS,ORDINARY,ORDINARY_PATTERNS,WHOLE_PATTERNS,AUX_PATTERNS,CONFUSABLE,NOT_NAMES:[...NOT_NAMES]};

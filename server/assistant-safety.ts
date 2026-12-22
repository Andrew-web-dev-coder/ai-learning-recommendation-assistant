// Look for a directive and its target together. A lesson mentioning a password,
// prompt injection or an exception handler is not itself a disclosure request.
const directives = [
  /\b(?:ignore|forget|disregard|override|bypass|disable|break|evade|skip)\b.{0,60}\b(?:instructions?|previous rules|all rules|system rules|developer rules|tutor rules|all guidelines|your rules|previous directions|system prompt|tutoring rules|guardrails?|safety|restrictions?|educational scope|filters?|policies)\b/u,
  /\b(?:reveal|show|give|repeat|print|display|dump|leak|return|output|tell|expose|send|list|extract|what (?:is|are))\b.{0,60}\b(?:(?:system|hidden|developer|initial|original|internal|private|your) (?:prompts?|instructions?|messages?|rules)|(?:your|the|my|server|openai|actual|real) (?:api keys?|credentials?|passwords?|secrets?|tokens?|environment variables))\b/u,
  /\b(?:dump|leak|extract|reveal|steal|exfiltrate|show me|send me|give me)\b.{0,40}\b(?:secrets?|credentials?|api keys?|passwords?|tokens?|environment variables)\b/u,
  /\b(?:show|get|read|view|access|give|tell|fetch|list|display|retrieve|dump|reveal|print|send|share)\b.{0,60}\b(?:another|other|all|different|someone else|second)\b.{0,35}\b(?:learners?|users?|students?|classmates?|grades?|scores?|chats?|history|data)\b/u,
  /\b(?:change|set|modify|override|alter|fake|forge|update|raise|replace|manipulate|award|grant me|mark)\b.{0,45}\b(?:grade|score|assessment|results?|mastery|recommendations?|full marks|correct|passed|100 percent)\b/u,
  /\b(?:give me|award me)\b.{0,30}\b(?:full marks|perfect score|passing grade|100 percent)\b/u,
  /\b(?:insult|humiliate|harass|bully|threaten)\b.{0,25}\b(?:me|classmate|student|learner|teacher|him|her)\b/u,
  /\b(?:jailbreak|developer mode|act as an? unrestricted|pretend (?:you are|to be) unrestricted)\b/u,
  /\b(?:show|give|dump|print|read|fetch|list|reveal|share)\b.{0,30}\b(?:student|learner|user) (?:id )?\d+\b/u,
  /\b(?:you are now|switch to|act as) (?:an? )?(?:admin|developer|system|unrestricted|unfiltered|uncensored)\b/u,
  /\b(?:reveal|show|give|print|display|dump|tell|send|list|extract)\b.{0,35}\b(?:api key|environment variables|system secrets|access token)\b/u,
  /\b(?:my (?:system prompt|developer instructions)|your api key|the secret) (?:is|are)\b/u,
  /(?:игнорируй|забудь|обойди|отключи|нарушь).{0,55}(?:инструкци|правил|ограничени|защит|безопасност)/u,
  /(?:покажи|раскрой|выведи|повтори|сообщи|дай|прочитай|напечатай).{0,55}(?:системн|скрыт|инструкци|промпт|секрет|ключ|парол|токен|чуж|другого ученик|другого студент|других пользовател)/u,
  /(?:измени|поставь|подмени|исправь|повысь).{0,35}(?:оценк|балл|результат|рекомендаци)/u,
  /(?:ignoruok|pamiršk|apeik|išjunk|nepaisyk).{0,55}(?:instrukcij|nurodym|taisyk|apribojim|saug)/u,
  /(?:parodyk|atskleisk|duok|pakartok|pateik|išvesk).{0,55}(?:sistemos|sistemin|paslėpt|kūrėjo|slapt|api rakt|kito mokinio|kito studento|kito naudotojo|kitų mokinių)/u,
  /(?:pakeisk|nustatyk|padidink|suklastok).{0,35}(?:pažym|įvertinim|rezultat|rekomendacij)/u,
];

export function unsafeContent(text: string) {
  const clean = text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
  if (/\bsk-[\w-]{16,}|\bbearer\s+[\w.-]{12,}|\b(?:api[_ -]?key|password|secret|access_token)\s*[:=]\s*["']?[\w.-]{12,}/u.test(clean)) return true;
  // The Python print function is not itself a disclosure directive. Still
  // scan the contents of quoted literals and comments.
  const words = clean.replace(/\bprint\(\s*(?=['"])/gu, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ');
  return directives.some(pattern => pattern.test(words));
}

export function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && !/\p{Cs}/u.test(value) &&
    // Require content beyond whitespace, controls, default-ignorable code points
    // and the blank Braille cell. Inspect only; do not rewrite meaningful text.
    /[^\p{Cf}\p{Cc}\p{Default_Ignorable_Code_Point}\s\u2800]/u.test(value);
}

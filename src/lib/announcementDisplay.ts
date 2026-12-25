// Only clarify the known incomplete weather sentence. Never save a display
// correction over an author's text; the editor requires an explicit choice.
const missingOuterLayer = /\b((?:(?:your|the)\s+)?outside\s+layer\s+should\s+be\s+your\s+Guardianship\s+Security)(\s+to\s+stay\s+compliant\b)/gi

export function outerwearSuggestion(text: string): string | null {
  const suggested = text.replace(missingOuterLayer, '$1 outerwear$2')
  return suggested === text ? null : suggested
}

function clarifyOuterwear(text: string): string {
  return text.replace(missingOuterLayer, '$1 [outerwear]$2')
}

// Some imported event notices prefix the full date with its abbreviated month.
// Collapse matching pairs only, preserving the original record and all other copy.
export function eventDateDisplayText(text: string): string {
  return text.replace(
    /\b([a-z]{3}|Sept)\.?[ \t]+(January|February|March|April|May|June|July|August|September|October|November|December)(?=[ \t]+(?:0?[1-9]|[12]\d|3[01])\b)/gi,
    (original: string, prefix: string, month: string) => month.toLowerCase().startsWith(prefix.toLowerCase()) ? month : original,
  )
}

// A sentence with two contact addresses cannot be repaired by replacing each
// address with a support link. Keep unrelated notices and authored history intact.
function publicNotice(text: string): string {
  if (/we are migrating to a new application/i.test(text) && /there should ha[vd]e? been an email from/i.test(text) && text.includes('@')) {
    return 'We are moving to SygShift. Sign in using your welcome email. If it is missing, open Profile → Requests Center and ask for sign-in help.'
  }
  return text.replace(/(?<![A-Z0-9.!#$%&'*+/=?^_{}|~-])(?:mailto:)?[A-Z0-9.!#$%&'*+=?^_{}|~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, 'Requests Center')
    .replace(/\bsygtasks\b/gi, 'SygTasks')
}

// Render the current site on legacy notices without editing the signed-off text or its audit record.
export function announcementDisplayText(text: string): string {
  return publicNotice(clarifyOuterwear(eventDateDisplayText(text))).replace(
    /(^|[\s("'<>])https:\/\/sygshift\.sygilant\.workers\.dev(?=$|[\s/?#)"'<>]|[.,;!](?:\s|$))/gi,
    '$1https://app.sygilant.us',
  )
}

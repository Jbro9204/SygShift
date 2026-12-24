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

// Render the current site on legacy notices without editing the signed-off text or its audit record.
export function announcementDisplayText(text: string): string {
  return clarifyOuterwear(eventDateDisplayText(text)).replace(
    /(^|[\s("'<>])https:\/\/sygshift\.sygilant\.workers\.dev(?=$|[\s/?#)"'<>]|[.,;!](?:\s|$))/gi,
    '$1https://app.sygilant.us',
  )
}

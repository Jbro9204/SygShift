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
  return eventDateDisplayText(text).replace(
    /(^|[\s("'<>])https:\/\/sygshift\.sygilant\.workers\.dev(?=$|[\s/?#)"'<>]|[.,;!](?:\s|$))/gi,
    '$1https://app.sygilant.us',
  )
}

// Render the current site on legacy notices without editing the signed-off text or its audit record.
export function announcementDisplayText(text: string): string {
  return text.replace(
    /(^|[\s("'<>])https:\/\/sygshift\.sygilant\.workers\.dev(?=$|[\s/?#)"'<>]|[.,;!](?:\s|$))/gi,
    '$1https://app.sygilant.us',
  )
}

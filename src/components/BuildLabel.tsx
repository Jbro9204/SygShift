export function BuildLabel() {
  const tags = document.head.querySelectorAll<HTMLMetaElement>('meta[name="sygshift-build"]')
  const build = tags.length === 1 ? tags[0].content : ''
  if (!/^[0-9a-f]{12}$/.test(build)) return null
  return <small className="app-build">SygShift build {build}</small>
}

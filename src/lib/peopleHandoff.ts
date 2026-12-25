export function isPeopleHandoff(path: string) {
  return /^\/hr(?:\/|$)/i.test(path)
}

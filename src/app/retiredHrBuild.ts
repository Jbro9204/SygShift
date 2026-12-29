// Validate the actual output graph: looking only at router imports misses
// indirect imports, lazy pages and pages rolled into a shared chunk.
export function retiredHrPageInBundle(moduleIds: readonly string[]) {
  return moduleIds.find(id => /(?:^|\/)src\/pages\/Hris\w+Page\.tsx(?:[?#]|$)/iu.test(id.replaceAll('\\', '/')))
}

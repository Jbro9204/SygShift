// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { consumeWorkspaceLogout, signalWorkspaceLogout } from "./workspaceLogout"

describe("workspace sign-out signal", () => {
  it("invalidates a sibling once, never grants a login and ignores unrelated hosts", () => {
    const entries = new Map<string, string>()
    const localStorage = { getItem: (k: string) => entries.get(k), setItem: (k: string,v: string) => entries.set(k,v) }
    const location = { protocol: "https:", hostname: "sygilant.us" }
    const fakeDocument = { cookie: "" }
    vi.stubGlobal("window", { location, localStorage })
    vi.stubGlobal("document", fakeDocument)
    vi.stubGlobal("crypto", { randomUUID: () => "11111111-2222-4333-8444-555555555555" })
    try {
      signalWorkspaceLogout()
      expect(fakeDocument.cookie).toContain("; Secure; SameSite=Strict;")
      expect(consumeWorkspaceLogout()).toBeNull()
      entries.clear()
      location.hostname = "preview.invalid"
      expect(consumeWorkspaceLogout()).toBeNull()
      location.hostname = "app.sygilant.us"
      expect(consumeWorkspaceLogout()).toBe("11111111-2222-4333-8444-555555555555")
      expect(consumeWorkspaceLogout()).toBeNull()
      fakeDocument.cookie = "__Secure-syg-workspace-logout=in:forged"
      expect(consumeWorkspaceLogout()).toBeNull()
    } finally { vi.unstubAllGlobals() }
  })
})

import test from "node:test"
import assert from "node:assert/strict"
import { authPath, returnPath } from "../src/lib/account-path.ts"

test("sign-in and signup carry the full workout path across authentication", () => {
  const path = "/workout?tab=history&sport=cycling#activity-3"
  for (const signup of [false, true]) {
    const page = new URL(authPath(signup, path), "https://app.invalid")
    assert.equal(page.pathname, signup ? "/create-account" : "/sign-in")
    assert.equal(returnPath(page.searchParams.get("returnTo")), path)
  }
  assert.equal(authPath(false, "/"), "/sign-in")
})

test("rejects external, ambiguous and recursive sign-in destinations", () => {
  for (const input of [null, "", "https://other.invalid", "//other.invalid", "/\\other.invalid",
    "/tab/..//other.invalid", "/\n/other.invalid", "/api/auth/logout", "/sign-in?returnTo=/",
    "/create-account", "/a/../sign-in"]) {
    assert.equal(returnPath(input), "/", String(input))
  }
})

test("invite links stay in a fragment through sign-in and account creation", () => {
  const invite = "/join#" + "Z".repeat(43)
  assert.equal(returnPath(invite), invite)
  for (const signup of [false, true]) {
    const page = new URL(authPath(signup, invite), "https://app.invalid")
    assert.equal(page.searchParams.get("returnTo"), "/join")
    assert.equal(returnPath(page.searchParams.get("returnTo") + page.hash), invite)
    assert.doesNotMatch(page.pathname + page.search, /ZZ/)
  }
})

// Sends the TestFlight invitation email again to everyone in Forge's internal tester groups (Node 24, no
// dependencies): for when the first one was missed, so the app doesn't show up in the TestFlight app.
// The repository is public, so its logs say how many testers were invited and where each stands, never who.
// Run by .github/workflows/testflight-invite.yml, which sets ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, and BUNDLE_ID.
import { readFileSync } from 'node:fs'
import { client } from './testflight-testers.mjs'

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, BUNDLE_ID } = process.env
const api = client(ASC_KEY_ID, ASC_ISSUER_ID, readFileSync(ASC_KEY_PATH, 'utf8'))

const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}`)).data[0]
if (!app) throw new Error(`No app with bundle ID ${BUNDLE_ID} in App Store Connect`)

const groups = (await api('GET', `/v1/apps/${app.id}/betaGroups?fields[betaGroups]=name,isInternalGroup&limit=200`)).data
  .filter((g) => g.attributes.isInternalGroup)
let invited = 0
for (const group of groups) {
  const testers = (await api('GET', `/v1/betaGroups/${group.id}/betaTesters?fields[betaTesters]=state&limit=200`)).data
  if (!testers.length) console.log(`${group.attributes.name}: no testers. Add yourself in App Store Connect -> TestFlight -> ${group.attributes.name}.`)
  for (const [i, tester] of testers.entries()) {
    await api('POST', '/v1/betaTesterInvitations', {
      data: { type: 'betaTesterInvitations', relationships: { app: { data: { type: 'apps', id: app.id } }, betaTester: { data: { type: 'betaTesters', id: tester.id } } } },
    })
    console.log(`${group.attributes.name}: tester ${i + 1} invited again (was ${tester.attributes.state ?? 'unknown'}).`)
    invited++
  }
}
if (!groups.length) console.log('No internal tester groups: add one in App Store Connect -> TestFlight -> Internal Testing.')
console.log(`Invitations sent: ${invited}.`)

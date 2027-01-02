# Changelog

All notable changes to this project will be documented in this file.

## [0.87.1] - 2027-01-02

### Bug Fixes

- **deps:** Patch zbus and js-yaml advisories (#388) ([b16c9bd](https://github.com/michellemayes/nootle/commit/b16c9bd97c5d2911f3f0ae43b66b104843c2f027))
- **deps:** Patch the site's glob advisories (#387) ([8dabc41](https://github.com/michellemayes/nootle/commit/8dabc41bd2255eda5eccdaf718ab7ae5301ba6ee))

## [0.87.0] - 2026-12-31

### Features

- **knowledge:** Add Google Drive in one click (#385) ([6ac78a4](https://github.com/michellemayes/nootle/commit/6ac78a47173f8a3ac1fca8cbad87c24132867b97))

## [0.86.7] - 2026-12-30

### Bug Fixes

- **deps:** Update zbus and zvariant for three RustSec advisories (#382) ([b804fe8](https://github.com/michellemayes/nootle/commit/b804fe873f2ad802ec6b4c669fce07c4a551ec4c))
- **deps:** Update the site to Next.js 16.5.3 for the December advisories (#381) ([0f449d0](https://github.com/michellemayes/nootle/commit/0f449d0cc6599e8e3857a097310685a67a49095a))

## [0.86.6] - 2026-12-30

### Bug Fixes

- Close the last low audit findings (#380) ([99e6b9e](https://github.com/michellemayes/nootle/commit/99e6b9e44538119f64f19b0375fc9a23a593d832))

## [0.86.5] - 2026-12-30

### CI

- Skip PR workflows on the release changelog and cask PR (#378) ([369f3e5](https://github.com/michellemayes/nootle/commit/369f3e56361abcaa3fe4b7137c4b398e6bf0db31))

## [0.86.4] - 2026-12-30

### Bug Fixes

- Close the low findings from the Dec 29 security audit (#375) ([f4ab8dd](https://github.com/michellemayes/nootle/commit/f4ab8ddc1faf9acafa3ca5abbac4adc38930531a))

## [0.86.3] - 2026-12-30

### Bug Fixes

- **app:** Keep agents from re-pointing integrations and fetching private addresses (#372) ([4b11741](https://github.com/michellemayes/nootle/commit/4b11741639e7428f143376a9b949ef0e0a6b5eeb))
- **site:** Keep share keys out of Google Analytics and Sentry (#371) ([50be552](https://github.com/michellemayes/nootle/commit/50be552435d3d6a825943794b778c1fd153981fb))

## [0.86.2] - 2026-12-30

### Bug Fixes

- **app:** Check meeting ids before deleting files and revoke the old connector key first (#370) ([7601eb1](https://github.com/michellemayes/nootle/commit/7601eb1431be84f81d34f92f23a2034be542afac))

## [0.86.1] - 2026-12-30

### Bug Fixes

- **knowledge:** Bound Office inflation and read PDFs in a capped child process (#369) ([2e895b5](https://github.com/michellemayes/nootle/commit/2e895b518ace46833289890e7efb1a8d9c3b1aea))

## [0.86.0] - 2026-12-28

### Features

- **mcp:** List upcoming calendar events for agents (#367) ([c527d89](https://github.com/michellemayes/nootle/commit/c527d895f98b3370cfe343a87a233527bbf7b629))

## [0.85.3] - 2026-12-26

### CI

- Keep one release-bump branch and link a ready PR when Actions can't open it (#365) ([669e426](https://github.com/michellemayes/nootle/commit/669e42602b05e6939f4bda61d42f199265abbb0e))

## [0.85.2] - 2026-12-25

### Bug Fixes

- **deps:** Patch es-toolkit template code injection (GHSA-mc5p-3gj7-h877) (#363) ([8b7b937](https://github.com/michellemayes/nootle/commit/8b7b93746d38129f75ae0fdba6414e37c3da33cc))

## [0.85.1] - 2026-12-25

### Bug Fixes

- Show which summary you're reading and trim Notes menus (#362) ([fde0e47](https://github.com/michellemayes/nootle/commit/fde0e47da52f1934332a1032514b4cd30a64c1a2))

## [0.85.0] - 2026-12-25

### Features

- Put every section and meeting view in sight in the Notes layout (#361) ([851edc5](https://github.com/michellemayes/nootle/commit/851edc551ec38dbbc831080583baade30f38767b))

## [0.84.0] - 2026-12-23

### Features

- Calm two-pane Notes layout, switchable with Classic (#359) ([cae6ba0](https://github.com/michellemayes/nootle/commit/cae6ba0a3b75c2a6b59d9c2a7fd1aaa87cb8f5e9))

## [0.83.1] - 2026-12-23

### Bug Fixes

- **ci:** Land the changelog and Homebrew cask bump through a pull request (#357) ([2a77e42](https://github.com/michellemayes/nootle/commit/2a77e421eddb1788d3a3c838c4c02893666ebf2b))
- **site:** Title security-signal issues by their signal in Sentry (#356) ([298f346](https://github.com/michellemayes/nootle/commit/298f3466d072bbeab754918701d2aeb51fa74eba))

## [0.83.0] - 2026-12-22

### Features

- Connect Gemini CLI to the AI connector and local MCP server (#355) ([785b507](https://github.com/michellemayes/nootle/commit/785b5072cd8e91fdde841f23d3ff8c65bc68fdc7))

## [0.82.1] - 2026-12-21

### Bug Fixes

- Declare system audio capture and log when the tap only hears silence (#354) ([2ed0f27](https://github.com/michellemayes/nootle/commit/2ed0f27ded5075b4359274e58f14aa0e683f843e))

## [0.82.0] - 2026-12-21

### Features

- Email invitees a recording heads-up from the pre-meeting brief (#353) ([7ca58e5](https://github.com/michellemayes/nootle/commit/7ca58e5e97fa6e35e3ec8b9471e5bc2168f5ad34))

## [0.81.2] - 2026-12-20

### Bug Fixes

- Respect the note suggestions setting and model chosen after notes open (#352) ([b7f4a28](https://github.com/michellemayes/nootle/commit/b7f4a28094d4ee8cb6783dd8501c5efa37c9bec7))

## [0.81.1] - 2026-12-19

### Documentation

- Add a security policy and a check that keeps the sweep's protections (#351) ([081cd24](https://github.com/michellemayes/nootle/commit/081cd24caf72de2853b894cff9c15260ddcb8228))

## [0.81.0] - 2026-12-19

### Features

- Protect saved keys with a key in the macOS Keychain (#350) ([f61b2fc](https://github.com/michellemayes/nootle/commit/f61b2fcbd8eb2b44a053af57e158a443240c606f))

## [0.80.2] - 2026-12-19

### Bug Fixes

- Run the Codex and Claude CLIs with no way to act on a transcript (#349) ([e0a180c](https://github.com/michellemayes/nootle/commit/e0a180cb86f0511b8e45dc428e5a741d2a276ee0))
- **site:** Cap open endpoints and report security signals to Sentry (#348) ([e4d3d12](https://github.com/michellemayes/nootle/commit/e4d3d1206c7843c23e041be95dd198cffd3eb564))

## [0.80.1] - 2026-12-19

### Bug Fixes

- Warn before connecting an AI app Nootle doesn't recognise (#347) ([a4c3896](https://github.com/michellemayes/nootle/commit/a4c38965966887e1803232d51ba5730cd0ec3452))

## [0.80.0] - 2026-12-19

### Features

- Ask before Ask Nootle sends anything to another tool (#346) ([0437508](https://github.com/michellemayes/nootle/commit/043750889e7572f4e53a4363ca1db20fb8d9b9a0))

## [0.79.2] - 2026-12-19

### Bug Fixes

- **mcp:** Leave connecting integrations to the app (#345) ([21954ba](https://github.com/michellemayes/nootle/commit/21954ba306a56a93690eab83a03623bcc06b4e60))

## [0.79.1] - 2026-12-19

### Bug Fixes

- Revoke share links on every delete path and harden settings, keys and releases (#344) ([6d22e2b](https://github.com/michellemayes/nootle/commit/6d22e2b67f0ea6a52e24ef17e7499092c2caa1ce))

## [0.79.0] - 2026-12-19

### Features

- @mention people in meeting notes (#343) ([f5fba24](https://github.com/michellemayes/nootle/commit/f5fba24e7061cdc5e33d562df1fba69ebec93452))

## [0.78.5] - 2026-12-18

### Bug Fixes

- **deps:** Patch the critical Vite dev-server advisory and semver ReDoS (#342) ([c8fa6fe](https://github.com/michellemayes/nootle/commit/c8fa6fe8351b2f8078abf953ba5fc066d8929757))

## [0.78.4] - 2026-12-17

### Bug Fixes

- Find the call window without relying on one mic holder (#341) ([dd34c46](https://github.com/michellemayes/nootle/commit/dd34c4622fc4d01526d78b52570e0b9bf8e2c1c3))

## [0.78.3] - 2026-12-17

### Bug Fixes

- **deps:** Patch the site's semver advisory and two yanked Rust crates (#339) ([fb43245](https://github.com/michellemayes/nootle/commit/fb432454ec6a0a1060c04acf901e3c78e9565177))

## [0.78.2] - 2026-12-16

### Bug Fixes

- Run automatic update installs from the backend (#338) ([33600a0](https://github.com/michellemayes/nootle/commit/33600a0239bfc3cf98455f8a12f36a4d1b7f4d23))

## [0.78.1] - 2026-12-16

### Bug Fixes

- Capture snapshots from Slack huddle windows (#337) ([bba4a31](https://github.com/michellemayes/nootle/commit/bba4a3169f15e352932e08dcf9d61253972b8f81))

## [0.78.0] - 2026-12-16

### Bug Fixes

- **site:** Redirect the bare /s/ share path to the share-links explainer (#333) ([58c905e](https://github.com/michellemayes/nootle/commit/58c905e589ce6f2581cd83ec3fbe3acd9d9bd7a9))

### Features

- Add a Greenhouse workflow that notes meetings on candidates (#336) ([540aa96](https://github.com/michellemayes/nootle/commit/540aa9693dc12b5983a06da3116a2df9b4903693))

## [0.77.1] - 2026-12-15

### Build

- Cut five dependencies (root lockfile −167 packages) (#335) ([5187bbe](https://github.com/michellemayes/nootle/commit/5187bbe39a263e45bf720473b9554e2d547aeb23))

## [0.77.0] - 2026-12-14

### Features

- **mcp:** Filter meetings by label, including leaving labels out (#334) ([b2560ba](https://github.com/michellemayes/nootle/commit/b2560ba99c2c7d80994e7837b74a2a7f881f3cf1))

## [0.76.0] - 2026-12-14

### Build

- **site:** Skip Vercel builds when site/ is unchanged (#331) ([1a12279](https://github.com/michellemayes/nootle/commit/1a122794b8e52939a890c12355665854af4d1981))

### Features

- Show weekday and date beside each day in the meetings list (#330) ([49a4f66](https://github.com/michellemayes/nootle/commit/49a4f66aac821d071121b485f7fe9bdd0fb90fb1))

## [0.75.0] - 2026-12-14

### Features

- Keep typing while Ask Nootle answers (#328) ([d8493e5](https://github.com/michellemayes/nootle/commit/d8493e584abeb43d4aef36b337ac49785a9b2ced))

## [0.74.0] - 2026-12-14

### Features

- Run workflows from the meeting's Workflows tab (#329) ([562b803](https://github.com/michellemayes/nootle/commit/562b8031e92cf55659f9fdca8215e37a5ffb4682))

## [0.73.0] - 2026-12-14

### Features

- Install updates automatically between recordings (#327) ([f8f4f29](https://github.com/michellemayes/nootle/commit/f8f4f29d8f502024d1538854bcff98fbaaedf863))

## [0.72.0] - 2026-12-14

### Features

- Choose where Ask Nootle files Linear issues (#326) ([c672b2a](https://github.com/michellemayes/nootle/commit/c672b2ada56700af810500b967515f204adba17c))

## [0.71.0] - 2026-12-14

### Features

- Compact the Meetings home header and dedupe calendar events (#325) ([f3bae61](https://github.com/michellemayes/nootle/commit/f3bae6126d86af96095100e311d47b604540b631))

## [0.70.5] - 2026-12-14

### Refactoring

- **site:** Share the hero glow and screenshot-harness mocks (#324) ([fb9426f](https://github.com/michellemayes/nootle/commit/fb9426fdb304122acd9274cd196c9ae3935bf490))

## [0.70.4] - 2026-12-14

### Refactoring

- **engine:** Share provider, transcription and model-path helpers; drop dead code (#323) ([20a2d34](https://github.com/michellemayes/nootle/commit/20a2d3486998e6f2414697f7ae7cd56a9b07c3d4))

## [0.70.3] - 2026-12-14

### Refactoring

- **rust:** Share Linear, workflow and prompt helpers behind CLI and MCP snapshots (#322) ([3b3991a](https://github.com/michellemayes/nootle/commit/3b3991adfa81799b6b52043aaf1a0edc3326d83d))

## [0.70.2] - 2026-12-14

### Refactoring

- **frontend:** Share hooks, form fields and event cleanup; drop dead code (#321) ([61d0e62](https://github.com/michellemayes/nootle/commit/61d0e6266850abf2176ebe4c5ebc057dbad8bedd))

## [0.70.1] - 2026-12-14

### Refactoring

- **core:** Share db query and command error helpers (#320) ([542e396](https://github.com/michellemayes/nootle/commit/542e396af5658c1b17b19dc74a81434dd56b4eab))

## [0.70.0] - 2026-12-14

### Features

- **site:** Support MCP 2026-07-28 alongside older revisions (#319) ([3334de4](https://github.com/michellemayes/nootle/commit/3334de4ffc889503476489479d8138be19ace033))

## [0.69.2] - 2026-12-13

### Bug Fixes

- **deps:** Patch SQLite, rmcp, serde_json, tokio, url and rustix advisories (#318) ([8b3bc80](https://github.com/michellemayes/nootle/commit/8b3bc80aebf23d68843a244012d59768d50388d7))

## [0.69.1] - 2026-12-13

### Bug Fixes

- Show every column in Help tables (#317) ([77de911](https://github.com/michellemayes/nootle/commit/77de911e1444aafa1043a7145b37434a7d71dc55))

## [0.69.0] - 2026-12-12

### Features

- Show the year's topics in the year in review (#316) ([4578227](https://github.com/michellemayes/nootle/commit/457822765506443bc8e4431567d14998d57ba6d6))

## [0.68.1] - 2026-12-11

### Bug Fixes

- Keep the player clock and Knowledge sources readable in narrow windows (#315) ([7b8ffa1](https://github.com/michellemayes/nootle/commit/7b8ffa1b9cbafa7ca5ae5b571437d6e565f12103))

## [0.68.0] - 2026-12-11

### Features

- Add People search, one search field, heading scale and empty states (#314) ([f2eaef3](https://github.com/michellemayes/nootle/commit/f2eaef3096f743bf411917a020642821b41086b5))

## [0.67.0] - 2026-12-11

### Features

- Make Automations cards clickable and trim Insights and home copy (#313) ([648e2d8](https://github.com/michellemayes/nootle/commit/648e2d831b59512c4252869764cc08f0ddfd8fbd))

## [0.66.0] - 2026-12-11

### Features

- Redesign the meeting, recording, Chat, Knowledge and Settings screens (#312) ([7c51e3d](https://github.com/michellemayes/nootle/commit/7c51e3ddd6b16854f0215f21a3b8f335c6e0888a))

## [0.65.0] - 2026-12-11

### Features

- Move Ask across meetings into the sidebar and drop page taglines (#311) ([331d3ec](https://github.com/michellemayes/nootle/commit/331d3ec0cfe09f07012a44154ad9afa3b644efd0))

## [0.64.1] - 2026-12-11

### Bug Fixes

- Align Ask Nootle composer with the audio player bar (#310) ([1d984bf](https://github.com/michellemayes/nootle/commit/1d984bfeba6ed4b3a83faa172a1cb102f3cf926f))

## [0.64.0] - 2026-12-11

### Bug Fixes

- **site:** Bring the app screenshots and feature list back to the focused home page (#308) ([0c8179e](https://github.com/michellemayes/nootle/commit/0c8179e8c192f93c96c922b865b47b096a9c85d6))

### Features

- Show commitments kept in the year in review (#309) ([757d059](https://github.com/michellemayes/nootle/commit/757d059e764a11a59f33477f61697291e0743145))

## [0.63.0] - 2026-12-10

### Features

- **connector:** Connect AI apps through the Nootle app instead of pasting a key (#304) ([faf7316](https://github.com/michellemayes/nootle/commit/faf7316590448cd8d6c7120d9fb8eb79a75ad1db))
- **site:** Give invite links their own preview image (#307) ([1508062](https://github.com/michellemayes/nootle/commit/150806225e29ae86d130d9230778cbff1b0ebbc9))

## [0.62.0] - 2026-12-10

### Features

- Sign off recap emails with the sender's invite link (#306) ([9371e19](https://github.com/michellemayes/nootle/commit/9371e1905f9ce392bf96490cf2f77822e67d7f9e))
- **site:** Download thank-you page with install steps and an account ask (#305) ([737c42b](https://github.com/michellemayes/nootle/commit/737c42b6198798f9343938f3d8ba7a5714fef511))

## [0.61.0] - 2026-12-10

### Features

- Show the referral reward in the Share menu (#301) ([3020f7f](https://github.com/michellemayes/nootle/commit/3020f7fe2c67addeb8aa02acae641fdcbaa80645))
- **site:** Split-test a focused home page against the current one (#302) ([d1025d3](https://github.com/michellemayes/nootle/commit/d1025d38ca2be3f591eca006f2b587efd238d6d4))
- **site:** Float a Get Nootle bar on shared notes while reading (#300) ([9d6fb30](https://github.com/michellemayes/nootle/commit/9d6fb30d5b373ba31ba5d3784dd1c25c3d5987ff))
- Share your year in meetings as an image card (#298) ([695493d](https://github.com/michellemayes/nootle/commit/695493df3a0d74dd1c84faac4d31e948e97c3630))
- **site:** List the Nootle MCP server in AI directories (#299) ([860516e](https://github.com/michellemayes/nootle/commit/860516ef4458ee3a36cb17762aba4608867f0eb2))

## [0.60.1] - 2026-12-10

### Bug Fixes

- Stop selling the lifetime plan (#297) ([4ac8310](https://github.com/michellemayes/nootle/commit/4ac8310395157eaa265ff5839049411384aa49c4))
- **recording:** Put the template icon inside its dropdown (#296) ([1cc7758](https://github.com/michellemayes/nootle/commit/1cc77589d69cc53680764f00211e22ecb0bf3d68))

## [0.60.0] - 2026-12-10

### Features

- Show what's new after each update, with the last month backfilled (#295) ([0d1b80f](https://github.com/michellemayes/nootle/commit/0d1b80f28e93852e56d7c0ef9dc4e0c14cd08ed7))

## [0.59.0] - 2026-12-10

### Features

- **chat:** Remember each meeting's Ask Nootle conversation (#294) ([aa2f0a5](https://github.com/michellemayes/nootle/commit/aa2f0a56d79d9d35cc0c630847594fed382c7980))

## [0.58.0] - 2026-12-10

### Features

- **handoff:** Continue in Claude points to the Nootle MCP for shared meetings (#293) ([4e4f82e](https://github.com/michellemayes/nootle/commit/4e4f82e0ca6af50d254153e06e13711ee1c34300))

## [0.57.0] - 2026-12-10

### Features

- **chat:** Add copy button to Ask Nootle answers (#292) ([ae9b667](https://github.com/michellemayes/nootle/commit/ae9b6677d991e14ab74d9b86d0a0c93b17f51cb0))

## [0.56.0] - 2026-12-10

### Features

- Stop recording automatically when the meeting ends (#291) ([99b326d](https://github.com/michellemayes/nootle/commit/99b326dc7322dc85a7135fd2eccc6a5e885ec546))

## [0.55.2] - 2026-12-10

### CI

- Run repo checks in a pre-push hook instead of GitHub Actions (#290) ([d28df39](https://github.com/michellemayes/nootle/commit/d28df397c123577528d5b9cb82d6e5f05e1361b8))

## [0.55.0] - 2026-12-09

### Features

- Suggest who each unnamed speaker is and name the sure ones (#288) ([7b0450b](https://github.com/michellemayes/nootle/commit/7b0450b0ae54647784799ceb54623ee7c4960259))

## [0.54.1] - 2026-12-09

### Bug Fixes

- Remove deleted people from every people list (#287) ([c598afb](https://github.com/michellemayes/nootle/commit/c598afbad6b13f51361f93fd105f2d0979e108e2))

## [0.54.0] - 2026-12-09

### Features

- Add a year in review to the Meetings page (#286) ([df81230](https://github.com/michellemayes/nootle/commit/df81230ed2cf4549a2dd62000a220f5e37b751bf))

## [0.53.1] - 2026-12-09

### Bug Fixes

- Save every setting the app changes (#285) ([94bbce1](https://github.com/michellemayes/nootle/commit/94bbce153b5e20d25dae83e426af758c69eedfe7))

## [0.53.0] - 2026-12-09

### Features

- Add a setting to turn off the daily digest (#284) ([1ea72a9](https://github.com/michellemayes/nootle/commit/1ea72a99a632c6361354016cab2402c7c7c0efc5))

## [0.52.3] - 2026-12-08

### Bug Fixes

- Show a meeting as shared with AI when the connector shares every meeting (#283) ([8958825](https://github.com/michellemayes/nootle/commit/8958825b8187a6bb50bdafff8f9e1274a3af2f96))
- **transcript:** Rename speakers while a meeting is recording (#282) ([7dfd149](https://github.com/michellemayes/nootle/commit/7dfd1497d5b72fff95de6673acd8edd6f05ce6f8))

## [0.52.1] - 2026-12-08

### Bug Fixes

- **sidebar:** Tidy the collapsed rail during recording (#279) ([2b6d250](https://github.com/michellemayes/nootle/commit/2b6d250299a7835acb6b890afa20d42d5ed68536))

## [0.52.0] - 2026-12-08

### Features

- Give Linear issues due dates and Ask the workflow's team (#278) ([318a405](https://github.com/michellemayes/nootle/commit/318a405a6c8900cc15b5e64bd86cf0284393fb0b))

## [0.51.0] - 2026-12-08

### Features

- **transcription:** Add Cohere Transcribe 2 and 2 Nano local models (#276) ([5bfc585](https://github.com/michellemayes/nootle/commit/5bfc5857a7dd8b6f07afd94ce37a9667617b3429))

## [0.50.0] - 2026-12-08

### Features

- Let Ask Nootle file Jira issues from a meeting (#277) ([4c7c7d9](https://github.com/michellemayes/nootle/commit/4c7c7d9aefb8461fd49be8a95d346fc4c312f650))

## [0.49.0] - 2026-12-08

### Features

- Let the AI connector share every meeting (#275) ([f7af98f](https://github.com/michellemayes/nootle/commit/f7af98f14aaad2227273cd930b7f57f7f05fc8c2))

## [0.48.1] - 2026-12-07

### Bug Fixes

- **sidebar:** Make the collapsed logo the expand button (#274) ([22334a7](https://github.com/michellemayes/nootle/commit/22334a7ef6ae891958c8f89af4a35a5ddc720669))

## [0.48.0] - 2026-12-07

### Documentation

- **site:** List HubSpot and Salesforce among the integrations (#272) ([6bf32d8](https://github.com/michellemayes/nootle/commit/6bf32d8b28121f538630c2d062f11625111036ec))

### Features

- File Jira issues from a meeting's action items (#273) ([06049b6](https://github.com/michellemayes/nootle/commit/06049b6b6d203f1a701776fdc4f6bdc34f4bd0d5))

## [0.47.0] - 2026-12-05

### Features

- Let Ask Nootle log meetings in Salesforce (#271) ([8b68da4](https://github.com/michellemayes/nootle/commit/8b68da43fd22d66e893bdf149ce8ffbdceb33e9f))

## [0.46.0] - 2026-12-04

### Features

- Log meetings in Salesforce from a workflow (#270) ([74cd09f](https://github.com/michellemayes/nootle/commit/74cd09f4caab7300789664ce98d15c62e00853c5))

## [0.45.2] - 2026-12-03

### Build

- **deps:** Bump cookie (#268) ([bb65417](https://github.com/michellemayes/nootle/commit/bb6541750384d4e6662e23ffff0e1bee508bf4b7))

## [0.45.1] - 2026-12-03

### CI

- Cap GITHUB_TOKEN permissions in every workflow (#269) ([b6a7758](https://github.com/michellemayes/nootle/commit/b6a7758e702b35709dd4b6d2b881223e751eb3b0))

## [0.45.0] - 2026-12-03

### Bug Fixes

- **site:** Stop the pricing page gsap crash (#266) ([d457a11](https://github.com/michellemayes/nootle/commit/d457a11749d9e6e83172c9d1ea8d4238760432e7))

### Features

- **security:** Use hybrid post-quantum TLS for every connection the app makes (#267) ([181455d](https://github.com/michellemayes/nootle/commit/181455dab5fe505907437f420502191df9726d90))

## [0.44.3] - 2026-12-02

### Bug Fixes

- Lead the MCP help with the nootle.ai/mcp connector (#265) ([5f85882](https://github.com/michellemayes/nootle/commit/5f85882ee145b922f19b085b41b0c4c409dfaadc))

## [0.44.2] - 2026-12-01

### Bug Fixes

- **deps:** Patch all open Dependabot alerts (#264) ([1f3b905](https://github.com/michellemayes/nootle/commit/1f3b905a09024591700bb40d7c321f15b4200232))

## [0.44.0] - 2026-12-01

### Features

- Lower Pro prices to $2.99, $29.99 and $49.99 (#262) ([bdb4712](https://github.com/michellemayes/nootle/commit/bdb4712e8d6c730708b877bcf15d4a4ce77569bd))

## [0.43.0] - 2026-12-01

### Features

- Let Ask Nootle log meeting notes in HubSpot (#261) ([8dde994](https://github.com/michellemayes/nootle/commit/8dde99478ba062c98854cdec534abae43d3672d8))

## [0.42.1] - 2026-11-30

### CI

- Let apt repair a half-restored package cache (#260) ([4ebcc7f](https://github.com/michellemayes/nootle/commit/4ebcc7f42e7a82c4581580652d8fa17e17a21a1f))

## [0.42.0] - 2026-11-29

### Features

- Log meeting notes on HubSpot contacts from a workflow (#259) ([34d79b1](https://github.com/michellemayes/nootle/commit/34d79b1ee18214aedc582b0820711fb08fac6ff9))

## [0.41.1] - 2026-11-28

### Bug Fixes

- Send long Notion pages in full over a pasted API token (#258) ([5a58fb8](https://github.com/michellemayes/nootle/commit/5a58fb8acfdb3f0ed8728a24c13ef0aed002b387))

## [0.41.0] - 2026-11-27

### Features

- Let Ask across meetings file Linear issues and Notion or Confluence pages (#257) ([58f6749](https://github.com/michellemayes/nootle/commit/58f674959201d6d9f9e68b38016bb156f02f59f9))

## [0.40.1] - 2026-11-26

### Bug Fixes

- Keep headings and lists in Notion pages sent with an API token (#256) ([4c5803a](https://github.com/michellemayes/nootle/commit/4c5803aaab3790fb0782e84f676d9349432d4c1e))

## [0.40.0] - 2026-11-25

### Features

- Let Ask Nootle add Confluence pages from a meeting (#255) ([60ef5bb](https://github.com/michellemayes/nootle/commit/60ef5bb38b31c45b5b102a93ed5bfe4ea20fe1aa))

## [0.39.0] - 2026-11-24

### Features

- Add Nootle Pro plan, trial and gating to the Mac app (#254) ([9f8fab3](https://github.com/michellemayes/nootle/commit/9f8fab3f3b295e50d30574c46e23e4326d98356e))
- **site:** Add Nootle Pro accounts, Polar billing and referrals (#253) ([5e5bc6a](https://github.com/michellemayes/nootle/commit/5e5bc6a59ff1581909056c5e176dcf1fa0a269bf))

## [0.38.0] - 2026-11-24

### Features

- Let Ask Nootle add Notion pages from a meeting (#252) ([8c8c209](https://github.com/michellemayes/nootle/commit/8c8c20996648ea312382c9ad8caa97e0be8cac89))

## [0.37.1] - 2026-11-23

### Bug Fixes

- Keep Live Assist tabs readable in a narrow panel (#251) ([fa8fe37](https://github.com/michellemayes/nootle/commit/fa8fe37436dc7cd2cc5a97bfd49358a7714167cf))

## [0.37.0] - 2026-11-22

### Features

- Let Ask Nootle file Linear issues from a meeting (#250) ([ac2b63e](https://github.com/michellemayes/nootle/commit/ac2b63ebcf75a947d4b13a611ca25853c7d7f44e))

## [0.36.0] - 2026-11-21

### Features

- Live playbook checklist in Live Assist (#249) ([658cd8c](https://github.com/michellemayes/nootle/commit/658cd8c1ed93dbe694d6fabbf418070b5bfcff59))

## [0.35.0] - 2026-11-20

### Features

- Give agents the daily digest via the CLI and MCP server (#248) ([79a9716](https://github.com/michellemayes/nootle/commit/79a971695505e3e306b803652d250e372c4c0d21))

## [0.34.0] - 2026-11-19

### Features

- Add a daily digest of today's or yesterday's meetings (#247) ([94ccf62](https://github.com/michellemayes/nootle/commit/94ccf62a7318c488a138e509a24d7dbcd7563ab6))

## [0.33.2] - 2026-11-19

### CI

- Move the remaining Node 20 actions to their Node 24 releases (#246) ([835a463](https://github.com/michellemayes/nootle/commit/835a4635b48d47f84c13f57cc576b3db0416ac95))

## [0.33.1] - 2026-11-19

### Bug Fixes

- Make note suggestions reliable and nest sub-points under the current line (#245) ([ce11618](https://github.com/michellemayes/nootle/commit/ce116182de8ba10f6da4cfe9ba4b32da62931b63))

## [0.33.0] - 2026-11-18

### Bug Fixes

- **site:** Upgrade Next.js to 16.4.6 for GHSA-mfr8-8qww-v76h (#243) ([7a31e80](https://github.com/michellemayes/nootle/commit/7a31e80df7fdd7bb9594bc390ab5e5614f171b53))

### CI

- Move checkout, setup-node and pnpm setup to their Node 24 releases (#244) ([2be2371](https://github.com/michellemayes/nootle/commit/2be2371e0ff8a428d3145f539baf61740996dd38))

### Features

- **site:** Show today's features on the landing page (#242) ([eef947d](https://github.com/michellemayes/nootle/commit/eef947d9dae4bb45190c39ec01c4eb1c45f6a68b))

## [0.32.0] - 2026-11-17

### Features

- Inline AI note suggestions, Tab to accept (#241) ([5460b5f](https://github.com/michellemayes/nootle/commit/5460b5f18e92aaec6dcb8d3ad1dca8d1f061d5c9))

## [0.31.0] - 2026-11-17

### Features

- Show snapshots live while recording, and let Live Assist answer from them (#239) ([5d2feb2](https://github.com/michellemayes/nootle/commit/5d2feb292eea6aba4071fcd2ecfd68e7f339d39d))

## [0.30.0] - 2026-11-17

### Features

- **live-assist:** Filter Q&A from reminders, resize the panel and pop it out (#240) ([59cb018](https://github.com/michellemayes/nootle/commit/59cb0187463302085aee5eb5f61c573986d69522))

## [0.29.0] - 2026-11-17

### Features

- **insights:** Dismiss insights and decisions from the feed (#236) ([e1f1070](https://github.com/michellemayes/nootle/commit/e1f107069b8d581766ac042604cbfa7991c3580d))

## [0.28.3] - 2026-11-17

### CI

- **publish:** Retry Apple notary server errors in the preflight (#238) ([a62c119](https://github.com/michellemayes/nootle/commit/a62c1197adb6cd57d78d67608ea460267002c204))
- Pin pnpm 9.15.9 in packageManager and run Node 22 (#235) ([264f22e](https://github.com/michellemayes/nootle/commit/264f22ea04fed41b1b2a7737858f54e4a64be3cc))

## [0.28.2] - 2026-11-16

### Build

- **deps:** Bump the npm_and_yarn group across 1 directory with 3 updates (#231) ([846fb1c](https://github.com/michellemayes/nootle/commit/846fb1ca11b6cdee94f704f36a06cabb95d428a2))

## [0.28.1] - 2026-11-15

### Bug Fixes

- **site:** Restore pnpm overrides in lockfile and pin pnpm version (#233) ([952dee9](https://github.com/michellemayes/nootle/commit/952dee9bf0afa2b9ff1d39bda06b15713b8c0130))

### CI

- **publish:** Check Apple notarization access before building (#234) ([36432a3](https://github.com/michellemayes/nootle/commit/36432a3ec90e3b2b1d2375a70022c521d3941e54))

## [0.28.0] - 2026-11-15

### Bug Fixes

- **summaries:** Summarize with the sidebar's model, never a missing Ollama one (#230) ([20a231e](https://github.com/michellemayes/nootle/commit/20a231e9a16bc2fb5236860022b55f8ea572aec4))

### Build

- **deps:** Bump glob (#229) ([d17b7c6](https://github.com/michellemayes/nootle/commit/d17b7c66ac6ea068ae6b9f7df794aa3c3e94bf66))

### Features

- Custom OpenAI-compatible endpoints for summaries and transcription (#232) ([245e5f6](https://github.com/michellemayes/nootle/commit/245e5f6fd7166397514fed824e7180a9c2949f94))

## [0.27.5] - 2026-11-12

### Bug Fixes

- **summaries:** Show the post-meeting summary on the page, and stop one that hangs (#228) ([d7038cb](https://github.com/michellemayes/nootle/commit/d7038cb4641d4392f1a5d2aa7e42001f2a69b20d))

## [0.27.4] - 2026-11-09

### Bug Fixes

- **audio:** Read system audio from a tap-only aggregate (#227) ([9266ce9](https://github.com/michellemayes/nootle/commit/9266ce977c340065d7968990c55c3e1036e4eb4a))

## [0.27.3] - 2026-11-02

### Bug Fixes

- **speakers:** Name call speakers after who the call shows talking (#225) ([98843c2](https://github.com/michellemayes/nootle/commit/98843c2fa59ef1003eeadead38a4c7da4a4c5393))

## [0.27.2] - 2026-11-02

### Bug Fixes

- **updater:** Relaunch only after the old instance exits (#224) ([1c7819c](https://github.com/michellemayes/nootle/commit/1c7819c97ea676cedc6d5b0c460f9e8ca3d6c038))

## [0.27.1] - 2026-10-31

### Performance

- **build:** Ship the app's code once and link release builds with LTO (#223) ([41fc669](https://github.com/michellemayes/nootle/commit/41fc6692f40561ea333baa5499168fba03ec6f0a))

## [0.27.0] - 2026-10-27

### Features

- **privacy:** Opt-in crash reports and site error monitoring with Sentry (#217) ([dcfaad9](https://github.com/michellemayes/nootle/commit/dcfaad9781b4b5176d2c5357c8f81b7752316dfb))

## [0.26.0] - 2026-10-27

### Features

- **chat:** Let Ask Nootle change the meeting it's open on (#222) ([7b62c42](https://github.com/michellemayes/nootle/commit/7b62c42a401717bfb06901ac204ea31940c050e3))

## [0.25.1] - 2026-10-26

### Bug Fixes

- **ui:** Fit every page to any window size, and check it in CI (#219) ([dae8fb7](https://github.com/michellemayes/nootle/commit/dae8fb7ebbee290639b121dcc33d37e8250651e9))

## [0.25.0] - 2026-10-26

### Features

- **meeting:** Open each summary and follow-up in its own tab (#221) ([93f3118](https://github.com/michellemayes/nootle/commit/93f3118bda89fb6da6feb0813396a4f7a498429f))

## [0.24.1] - 2026-10-26

### Bug Fixes

- **chat:** Hide the floating chat button while Ask Nootle is open (#220) ([cb340e2](https://github.com/michellemayes/nootle/commit/cb340e2a05f817d3f4d2fe2103f7ed17b9131098))

## [0.24.0] - 2026-10-26

### Bug Fixes

- **site:** Load every "See it in action" screenshot up front (#216) ([0f90e09](https://github.com/michellemayes/nootle/commit/0f90e09f4b8c07df518806b9794a948e3e5cab89))

### Features

- Tactiq parity: highlights, translation, one-click follow-ups (#218) ([5a021ed](https://github.com/michellemayes/nootle/commit/5a021ed2d10359c8dff9b20f76a29e14839953f3))

## [0.23.0] - 2026-10-23

### Features

- **models:** Delete individual models and clean up leftover storage (#215) ([dafe64b](https://github.com/michellemayes/nootle/commit/dafe64b8f2c17d694a30cadb54a69c48cad6d613))

## [0.22.0] - 2026-10-23

### Bug Fixes

- **deps:** Bump @tauri-apps/api to 2.12 to match the tauri crate (#214) ([36fc58e](https://github.com/michellemayes/nootle/commit/36fc58efbf0793d4a3babd70f9cd325fab1c1253))

### Build

- **deps:** Bump the cargo group across 1 directory with 3 updates (#213) ([5c9e7cc](https://github.com/michellemayes/nootle/commit/5c9e7ccd292404fe9f2a23731e17d44265ef7a4a))

### Features

- **site:** Playful GSAP motion on the home and landing pages (#210) ([addcaa3](https://github.com/michellemayes/nootle/commit/addcaa36616af6ca7209030f1904fe67486b5ca6))

## [0.21.0] - 2026-10-23

### Features

- **share:** Sign each person in to the nootle.ai MCP server with OAuth (#211) ([e18e271](https://github.com/michellemayes/nootle/commit/e18e2711c390d44cd16ac3efa417d6e4f75e47db))

## [0.20.0] - 2026-10-23

### Bug Fixes

- **site:** Remove "Made with Nootle" strip from shared notes page (#207) ([98a26a0](https://github.com/michellemayes/nootle/commit/98a26a0532979655124520a843a68b4530772496))

### CI

- Stop jobs hanging on slow apt mirrors and cut wasted minutes (#209) ([402e12f](https://github.com/michellemayes/nootle/commit/402e12faf8257666d4375cdfc9bfdd1b0e90a093))

### Features

- **share:** Let cloud AI apps read shared meetings through an AI connector (#208) ([3ab9555](https://github.com/michellemayes/nootle/commit/3ab955583f70b6ffe75d61b80cf797b4895c7d08))

## [0.19.1] - 2026-10-22

### Bug Fixes

- Model the endpointer and cancellable jobs in TLA+, fix the four bugs TLC found (#206) ([65afb6a](https://github.com/michellemayes/nootle/commit/65afb6a451bd6d3a4d4c84e28a3232e008d90d9d))

## [0.19.0] - 2026-10-21

### Features

- **transcription:** Offer Underdog Bark 3.0 Plus as a transcription model (#205) ([1f991f7](https://github.com/michellemayes/nootle/commit/1f991f722c3de7aef4a0e8fb72b2dc74b28f602c))

## [0.18.1] - 2026-10-21

### Bug Fixes

- **deps:** Patch open CVEs in npm and Rust dependencies (#204) ([b82edd6](https://github.com/michellemayes/nootle/commit/b82edd6cd744ac9e8e6f7860dd0d614e33a92101))

## [0.18.0] - 2026-10-21

### Features

- **meetings:** Tidy the meeting header and make "Continue in" configurable (#202) ([1ce657e](https://github.com/michellemayes/nootle/commit/1ce657e0cfef083ccdad16cb4b3b5dff064780c2))

## [0.17.1] - 2026-10-20

### Bug Fixes

- **speakers:** Stop room meetings splitting into dozens of speakers (#201) ([74890ca](https://github.com/michellemayes/nootle/commit/74890ca8e269acc1544cbef6c744986dadb720a2))

## [0.17.0] - 2026-10-20

### Features

- Track commitments across meetings (#200) ([d22b379](https://github.com/michellemayes/nootle/commit/d22b379a7e5ffbb8628f9ca46e9ec5f4dbba3a13))

## [0.16.0] - 2026-10-20

### Features

- Add an opt-in pre-meeting brief (#195) ([9435352](https://github.com/michellemayes/nootle/commit/9435352ee988f73383676e9587e7fd86342b4c2a))

## [0.15.0] - 2026-10-20

### Features

- **summaries:** Slide-aware summaries and slide recap (#196) ([6513191](https://github.com/michellemayes/nootle/commit/6513191eda06ff2b6920c1947c5fabf1805ffa39))

## [0.14.0] - 2026-10-20

### Features

- **mcp:** Let agents pin annotations to a meeting's timeline (#199) ([2b14467](https://github.com/michellemayes/nootle/commit/2b14467c60009717176e85b9bd4f262627d652db))
- Menu bar mode with a recording popover (#198) ([4ece49d](https://github.com/michellemayes/nootle/commit/4ece49d51e3a1e62087f51a4e47b2974ddc873a7))

## [0.13.0] - 2026-10-20

### Features

- **meetings:** Listen to a meeting as a spoken recap, a voice per speaker (#197) ([9c56fe2](https://github.com/michellemayes/nootle/commit/9c56fe2cf2ec3d5cecb22633040ccfee6b826ba3))

## [0.12.0] - 2026-10-20

### Features

- **coach:** Opt-in Meeting Coach with a private per-call card and trends (#194) ([fecb969](https://github.com/michellemayes/nootle/commit/fecb969019ab9abe0e2dcd72c52fe76bbc2faf01))

## [0.11.2] - 2026-10-20

### Bug Fixes

- **summaries:** Let a stuck summary be stopped and regenerated (#191) ([0821b5c](https://github.com/michellemayes/nootle/commit/0821b5cc8d338ed15c4f390fc7258e0ec6c1d12d))
- **site:** Serve the OG image at its old /og-image.png URL (#192) ([b19c403](https://github.com/michellemayes/nootle/commit/b19c403586fcdc33d0be5bea7eaa984840036e01))

### Documentation

- Record the README demo GIF at a higher resolution (#193) ([ce57132](https://github.com/michellemayes/nootle/commit/ce57132e87ac6d8ff7583a08f2eefd58892745e2))

## [0.11.1] - 2026-10-20

### Documentation

- Shorten the README and lead with a demo GIF (#190) ([374a7f9](https://github.com/michellemayes/nootle/commit/374a7f9e9c54c402eb4d079df46ef1512dbee193))

## [0.11.0] - 2026-10-20

### Features

- **site:** Redesign the Open Graph share image (#189) ([ea94754](https://github.com/michellemayes/nootle/commit/ea947541e5f1d6f069eacef7166a86e191cdf76d))
- **site:** Open shared notes in light mode, with a dark toggle (#186) ([f125f00](https://github.com/michellemayes/nootle/commit/f125f004f1a7a17e7de216c33e942de0a60865ec))
- **site:** Make the website easier for AI assistants to read and recommend (#188) ([a3bfc97](https://github.com/michellemayes/nootle/commit/a3bfc9717294e063f742575fbca0ccbc323336c7))
- **site:** Explain end-to-end encryption on shared notes and add a Get Nootle link (#187) ([1be64f4](https://github.com/michellemayes/nootle/commit/1be64f45637fe5574e60095f00c33bed1bde65de))
- **site:** Redesign the shared notes page (#184) ([632926e](https://github.com/michellemayes/nootle/commit/632926e5a9de94283a5bd5efd89b02bd9b90712f))

## [0.10.1] - 2026-10-19

### Bug Fixes

- Let the Live Assist panel scroll during recording (#185) ([1e781be](https://github.com/michellemayes/nootle/commit/1e781be18f8046679eb1c25a5a7bb30002b97432))

## [0.10.0] - 2026-10-19

### Features

- Make share-link privacy clear on the site and in the app (#183) ([d14ef66](https://github.com/michellemayes/nootle/commit/d14ef660b57062e92bb46dd8e1335218ac341d2d))

## [0.9.2] - 2026-10-16

### Bug Fixes

- Stop the template picker overlapping the recording timer (#181) ([1475e17](https://github.com/michellemayes/nootle/commit/1475e17f1818603c1a6417746df778fac06cd878))

## [0.9.1] - 2026-10-16

### Bug Fixes

- **speakers:** Name the other side of Zoom 1:1s and read more name labels (#182) ([e5858c4](https://github.com/michellemayes/nootle/commit/e5858c43d57f791a0f7b94d07d4dba950c494d35))

## [0.9.0] - 2026-10-15

### Features

- Share links for meeting notes and Continue in Claude (#178) ([c7e04e7](https://github.com/michellemayes/nootle/commit/c7e04e727aa98b7c5ba4570e649708e9992f941a))

## [0.8.0] - 2026-10-15

### Bug Fixes

- Use the meeting type picked while recording for its summary (#180) ([49e9088](https://github.com/michellemayes/nootle/commit/49e90885c52ab2035fd5742e499391a6972b1fbc))

### Features

- **site:** Bring features up to date and add animations (#179) ([888b918](https://github.com/michellemayes/nootle/commit/888b9184ee070bf24314721470dbede4d1de8610))

## [0.7.2] - 2026-10-15

### Bug Fixes

- Keep panel content from running off the edge (#177) ([21d8038](https://github.com/michellemayes/nootle/commit/21d8038e541a7c92a149f9b5f6ac2065daa8064b))

## [0.7.1] - 2026-10-15

### Bug Fixes

- Let the window be dragged by its title bar again (#176) ([51a44ab](https://github.com/michellemayes/nootle/commit/51a44abebed7066a3720a6e03cf4434f9975bd74))

## [0.7.0] - 2026-10-12

### Features

- Knowledge base, Live Assist, and smarter note enrichment (#175) ([d378665](https://github.com/michellemayes/nootle/commit/d3786653ae61943ed5263ace17346e508a724ff8))

## [0.6.0] - 2026-10-12

### Features

- **speakers:** Name speakers from the call window and learn their voices (#174) ([9025deb](https://github.com/michellemayes/nootle/commit/9025debdaa5b1afe6a2f693e38ef372810cf8f97))

## [0.5.6] - 2026-10-09

### Bug Fixes

- Show progress when running a workflow from the Run menu (#172) ([e0cb57d](https://github.com/michellemayes/nootle/commit/e0cb57dfcb1821db3ca7aa4dd0364cf6ed11a952))

## [0.5.5] - 2026-10-08

### Bug Fixes

- Lock document scroll so the window can't shift and expose blank space (#169) ([8c590eb](https://github.com/michellemayes/nootle/commit/8c590eb7a215b68f65c4259f832ad7071192d9ee))
- **audio:** Keep mic and call audio in step so Zoom speakers are told apart (#170) ([61e2e6c](https://github.com/michellemayes/nootle/commit/61e2e6ce716d2097f0add3d585798874b0c09eb2))

## [0.5.4] - 2026-10-08

### Bug Fixes

- **snapshots:** Capture your own screen share (#171) ([9e78a02](https://github.com/michellemayes/nootle/commit/9e78a02de9d7252a0801f819b0f35a93556c1884))

## [0.5.3] - 2026-10-06

### Bug Fixes

- **labels:** Add rename, recolor, and delete to the label picker (#167) ([35d52f0](https://github.com/michellemayes/nootle/commit/35d52f04d309838d6b1711be26af84a7b018a6a2))

## [0.5.2] - 2026-10-06

### Bug Fixes

- Recognize a downloaded search model in Ask across meetings (#168) ([c1a4d06](https://github.com/michellemayes/nootle/commit/c1a4d0642871abbd21ff11a87a9a584285d46ad9))

## [0.5.1] - 2026-10-06

### Bug Fixes

- **chat:** Show sent message immediately instead of after the reply (#166) ([38272d3](https://github.com/michellemayes/nootle/commit/38272d3c830a76af87cbdd24823ae1b51464a5b2))

## [0.5.0] - 2026-10-06

### Features

- **dictionary:** Import dictionary from VoiceInk (#165) ([e3f9199](https://github.com/michellemayes/nootle/commit/e3f919915e17c4397ab8f343fd1535db35a9f8d7))

## [0.4.0] - 2026-10-06

### Features

- **ux:** Transcript find, content search, pinning, meeting briefs, shortcuts sheet (#163) ([c14341e](https://github.com/michellemayes/nootle/commit/c14341e53c032115866030080e392bfed01cc30d))

## [0.3.1] - 2026-10-06

### Bug Fixes

- Resolve 18 bugs across data layer, integrations, and UI (#162) ([30b9375](https://github.com/michellemayes/nootle/commit/30b93754493deed275ea4da477a465ef5067d845))

## [0.3.0] - 2026-10-06

### Features

- **mcp:** Fix app opening from Claude Code, upgrade to MCP 2026-07-28, full CLI/MCP coverage (#161) ([e984b0a](https://github.com/michellemayes/nootle/commit/e984b0a330f4b465570d6c4d65143414182e11a5))

## [0.2.0] - 2026-10-05

### Features

- **ux:** Live audio levels, synced playback, chat starters, undo toasts (#160) ([8778d22](https://github.com/michellemayes/nootle/commit/8778d22d17b003d36df532a915f7f57241431b34))

## [0.1.28] - 2026-10-05

### CI

- **publish:** Run git-cliff directly so feat commits bump the minor (#159) ([9b0d18a](https://github.com/michellemayes/nootle/commit/9b0d18a18c2ec1ca39b40cb2dfba47151c8b16cc))

## [0.1.27] - 2026-10-05

### Bug Fixes

- Drop redundant drop(dst) after consuming finalize() in snapshots (#158) ([506243e](https://github.com/michellemayes/nootle/commit/506243e84cb097687bd60570875b18ef5102f8ac))

### Features

- Snapshots — snap shared slides, designs and charts into meeting notes (#157) ([0f47bfa](https://github.com/michellemayes/nootle/commit/0f47bfafeabf428839b459bfa3a1d6cc2cf1360b))

## [0.1.26] - 2026-10-05

### Features

- File import, export, calendar up-next, and pause/resume (#155) ([c91ae6f](https://github.com/michellemayes/nootle/commit/c91ae6ff845abcdea6ffef64a1d6b716aa9843be))

## [0.1.25] - 2026-10-05

### Features

- **diarization:** Working speaker identification for Zoom and other calls (#154) ([a6aa02e](https://github.com/michellemayes/nootle/commit/a6aa02e9027b959bd34fa783560c020e0a56dafd))

## [0.1.24] - 2026-10-05

### Performance

- Make the app and post-meeting processing snappier (#156) ([024b717](https://github.com/michellemayes/nootle/commit/024b71797ccd9faddf11ce8a8dc9deb53baf5a71))

## [0.1.23] - 2026-10-05

### Features

- **summaries:** Auto-generate summaries fast and open meetings on the Summaries tab (#153) ([c5fd02d](https://github.com/michellemayes/nootle/commit/c5fd02dcd1f800f3eb022ac4a524f5f4815230b1))

## [0.1.22] - 2026-10-05

### Features

- **transcription:** Add an auto-learning dictionary (#152) ([d79cfa8](https://github.com/michellemayes/nootle/commit/d79cfa827607b1f3870073d59e3fa90537a818bf))

## [0.1.21] - 2026-10-02

### Features

- **detection:** Show a Granola-style pop-up when a meeting starts (#151) ([97e3846](https://github.com/michellemayes/nootle/commit/97e3846dcd61d40785b3292fc2091fedbbd56476))

## [0.1.20] - 2026-10-01

### Bug Fixes

- **detection:** Actually notify when a meeting starts (#150) ([651c7c9](https://github.com/michellemayes/nootle/commit/651c7c9204ccaf500f997019f91ed46fb0e607b7))

## [0.1.19] - 2026-09-30

### Bug Fixes

- **analytics:** Make action buttons compact instead of full width (#149) ([698ca6b](https://github.com/michellemayes/nootle/commit/698ca6b4c48879dd08e82656bc6805255de1effd))
- Fast sentiment, auto insights after transcription, keep user title/type (#148) ([b27167b](https://github.com/michellemayes/nootle/commit/b27167b3263c35800b7c53db030f6bbd5483987e))

## [0.1.18] - 2026-09-30

### Bug Fixes

- **labels:** Make creating a label from the picker work (#147) ([b9034b3](https://github.com/michellemayes/nootle/commit/b9034b34cbbc33ce02cadd3ba8a2e7cc286d2179))

## [0.1.17] - 2026-09-30

### Bug Fixes

- **connectors:** Pass OAuth callback issuer so Linear sign-in succeeds (#146) ([c117b4e](https://github.com/michellemayes/nootle/commit/c117b4ed1970383e977f9b861260c0afde0a2932))

## [0.1.16] - 2026-09-30

### Bug Fixes

- **macos:** Drop the App Sandbox so in-app updates can install (#145) ([3ca6fef](https://github.com/michellemayes/nootle/commit/3ca6fef5daaec5e2dfae874e3bad8b57e83d83f4))

## [0.1.15] - 2026-09-30

### Bug Fixes

- **settings:** Make Obsidian "Add person" button add a row (#144) ([3d80b24](https://github.com/michellemayes/nootle/commit/3d80b24488170e8476534114c4a9d65e69d867eb))
- **macos:** Allow loopback listener so MCP sign-in works in the sandbox (#143) ([f2a8e55](https://github.com/michellemayes/nootle/commit/f2a8e5572ad170ceecd3a009e049b01da6237e13))

## [0.1.14] - 2026-09-30

### Bug Fixes

- **llm:** Make login-shell PATH lookup robust so claude/codex CLIs are detected (#142) ([4a65729](https://github.com/michellemayes/nootle/commit/4a657295cc0ecd27cb5a75ee74ed8fa96b81cf91))

## [0.1.13] - 2026-09-30

### Bug Fixes

- **sidebar:** Draw divider as a border so page panels can't cover it (#141) ([9bb4e6d](https://github.com/michellemayes/nootle/commit/9bb4e6d0b77b2a1920f3242fad84cf5f4f30307c))

## [0.1.12] - 2026-09-30

### Bug Fixes

- **build:** Pin @tauri-apps npm packages to their Rust crate minors (#140) ([5baaec8](https://github.com/michellemayes/nootle/commit/5baaec884713ba35789b8720305c81de90613bde))

### CI

- **publish:** Derive release version from conventional commits (#139) ([d57282a](https://github.com/michellemayes/nootle/commit/d57282a30e1551b9250d3df8b1aa7222358ee01b))

### Features

- **updater:** Check for updates in-app and install with one click (#138) ([9281b04](https://github.com/michellemayes/nootle/commit/9281b04b368eff23910ec0970ab13b1de2920903))

## [0.1.11] - 2026-09-30

### Features

- **theme:** Background themes independent of the accent color (#137) ([898b3a0](https://github.com/michellemayes/nootle/commit/898b3a01021fafeacfca44653b9d08e968ef16c8))

## [0.1.10] - 2026-09-30

### Features

- **integrations:** One-click sign-in via MCP connectors, GitHub CLI, and token shortcuts (#136) ([2ff7f80](https://github.com/michellemayes/nootle/commit/2ff7f804780c8ffb023aceaf125f6ac194edf1c9))

## [0.1.9] - 2026-09-30

### Features

- Keep app running when the window is closed (#135) ([f4d5d86](https://github.com/michellemayes/nootle/commit/f4d5d8686e0c814aaaa993bd5d347cf42e05ae25))

## [0.1.8] - 2026-09-30

### Bug Fixes

- **llm:** Detect claude/codex CLIs when launched from Finder (#134) ([38451d6](https://github.com/michellemayes/nootle/commit/38451d6383300ba8319a94591fba2b0f742d4f1f))

## [0.1.7] - 2026-09-30

### CI

- **publish:** Retry changelog push when main moves (#133) ([0d86972](https://github.com/michellemayes/nootle/commit/0d86972b8de2059b7d120d8a551573e219f029aa))

## [0.1.6] - 2026-09-30

### CI

- **publish:** Make publishing much faster (#132) ([714194e](https://github.com/michellemayes/nootle/commit/714194e0c8b012bb539a6162a43e988f5b3a060e))

## [0.1.5] - 2026-09-30

### CI

- **publish:** Include changelog in automated releases (#131) ([18254dc](https://github.com/michellemayes/nootle/commit/18254dcfacbc63f7c82465bacf79b3238e3d55bc))
- **publish:** Debounce bursts of merges into a single release (#129) ([6333652](https://github.com/michellemayes/nootle/commit/6333652d9fd84b870a9fd8e7291528e477c1e844))

### Features

- **agents:** Manage automations from nootle-cli and the MCP server (#130) ([88e2bb3](https://github.com/michellemayes/nootle/commit/88e2bb31443678a834613f159bdce8390621a1b6))

## [0.1.4] - 2026-09-30

### Bug Fixes

- **screenshots:** Stop blank meeting, insights, and chat captures (#128) ([19c314c](https://github.com/michellemayes/nootle/commit/19c314ce5153662f746d3cac41332b1e3e896657))

### CI

- **publish:** Auto-release on every push to main (#126) ([7d992d2](https://github.com/michellemayes/nootle/commit/7d992d2acbe0d600ab0f536aad48afd4cbc04bb6))

### Features

- **ux:** Command palette, keyboard shortcuts, streaks, and recording celebration (#124) ([5c06c96](https://github.com/michellemayes/nootle/commit/5c06c96c7961d819762e4a4159327addb8f952c2))

### Refactoring

- **ui:** Deslop copy and motion, unify chat, dialogs, and page patterns (#125) ([a478836](https://github.com/michellemayes/nootle/commit/a478836c1580ec96d22a7d072cfb4bd2af909259))

## [0.1.3] - 2026-07-30

### Bug Fixes

- E2e bugs across chat, library, templates, and meeting detail (#118) ([d6d0b4e](https://github.com/michellemayes/nootle/commit/d6d0b4e30547f4738050d1cf7342c9104bbb2ac9))

### Features

- Add high-fidelity app screenshots to README and landing page (#120) ([de0919c](https://github.com/michellemayes/nootle/commit/de0919cd03503aad2f13f21b3c6433f776385b8e))

### Refactoring

- **ui:** Unify design system and fix dead template picker (#119) ([f4556c4](https://github.com/michellemayes/nootle/commit/f4556c43500d02291cbfe973042608fefab62ce7))

## [0.1.2] - 2026-05-18

### Bug Fixes

- **onboarding:** Keep Download All running after a model fails (#116) ([692a1e5](https://github.com/michellemayes/nootle/commit/692a1e588fcc7def489d857988ebd403cb5a47f2))
- **installer:** Render DMG background crisply on Retina (#115) ([614c20b](https://github.com/michellemayes/nootle/commit/614c20ba5644deff6c85b1ec0f344cd997f7a753))

### Features

- **settings:** Surface Claude CLI and Codex CLI options in API Keys tab (#117) ([c386878](https://github.com/michellemayes/nootle/commit/c3868780944e3bc214edad6529263ed357c32a11))

## [0.1.1] - 2026-05-15

### Bug Fixes

- **permissions:** Use correct macOS sandbox entitlement for microphone (#110) ([6f178f1](https://github.com/michellemayes/nootle/commit/6f178f11f175fcd5dcc651e02fe7b539a0afa7c1))

### CI

- Remove non-functional release-please workflow (#111) ([f8d5044](https://github.com/michellemayes/nootle/commit/f8d50442453e073e73c751e24132720c1390dd73))
- Drop Intel Mac builds, ship Apple Silicon only (#108) ([0db7907](https://github.com/michellemayes/nootle/commit/0db7907f367ca8a030ab8e54e1cccab141caf21a))

### Documentation

- Add MIT LICENSE file (#113) ([d757a14](https://github.com/michellemayes/nootle/commit/d757a1465f1aba57f4993067f1dfe4626b946d72))
- Clarify Apple Silicon support covers M1 through M5 (#112) ([9906739](https://github.com/michellemayes/nootle/commit/9906739d4e02c7d9836a3b0e3f4a368d673d839e))

### Features

- **installer:** Brand the macOS DMG with a Nootle background (#109) ([ae2f99c](https://github.com/michellemayes/nootle/commit/ae2f99cc22826c23864c916be839e99af33e6087))

## [0.1.0] - 2026-05-12

### Bug Fixes

- **release-please:** Use lowercase `jsonpath` key for JSON extra-file (#106) ([8783c5a](https://github.com/michellemayes/nootle/commit/8783c5a3a99c53bd98fa250bb0f6511723a5663f))
- **release-please:** Reset manifest so the first release is 0.1.0 (#104) ([c697d3c](https://github.com/michellemayes/nootle/commit/c697d3cd202b8474bec55f12183b985d4a09040e))
- **audio:** Repair system-audio feature and ship it in releases (#100) ([107e1ab](https://github.com/michellemayes/nootle/commit/107e1ab30b64a6d1a1e221492cf92e80038299d5))
- **release-please:** Use jsonPath key for JSON extra file (#98) ([a844b24](https://github.com/michellemayes/nootle/commit/a844b2468e62caa282dc10c653e0f68106dad8c2))
- Resolve release-please workflow conflicts and config errors (#95) ([66da9f6](https://github.com/michellemayes/nootle/commit/66da9f69ef3592a0dabd589a6b1394171c14bdd8))
- Normalize site design with purple palette and accessibility (#93) ([4224a07](https://github.com/michellemayes/nootle/commit/4224a07565c6efcc42a83dde5bbb6f27f22cdf7e))
- Improve chat page styling and add resizable conversation list (#90) ([575c499](https://github.com/michellemayes/nootle/commit/575c499befe121268e30073c35f14df66697fcee))
- Center integration cards layout (#91) ([291f5da](https://github.com/michellemayes/nootle/commit/291f5dae789445b55a1b8392ab57dc4602d86c53))
- Use data-tauri-drag-region for window dragging in Tauri v2 (#89) ([363ce9a](https://github.com/michellemayes/nootle/commit/363ce9ae7dddaf494af2fdd5ddb43a6d15b7af61))
- Improve sidebar logo and recording button layout (#88) ([3ce3f84](https://github.com/michellemayes/nootle/commit/3ce3f84f68743c05db51b95db8f4db07078750e9))
- Make generated summaries display immediately and surface errors (#86) ([0bc54a4](https://github.com/michellemayes/nootle/commit/0bc54a455ca0bd68f9b03b2bf2d8ffadf7f7b7e9))
- Add draggable region to main content top bar (#85) ([0d13d96](https://github.com/michellemayes/nootle/commit/0d13d962144348bef182273c0b038347775c53ba))
- Remove extra padding above help card content (#80) ([d43e234](https://github.com/michellemayes/nootle/commit/d43e23439a8f37056cad7ea44831630143884edc))
- Hide Ask Nootle button when chat panel is open and extend panel to top bar (#79) ([e877f09](https://github.com/michellemayes/nootle/commit/e877f09553401e5c6df3c029306cfa9eef09d805))
- Clear old analytics before reinserting to prevent duplicate speakers (#77) ([1b84f4e](https://github.com/michellemayes/nootle/commit/1b84f4e8164946c2d26082f1088274a8241a191a))
- Use PascalCase for titleBarStyle in Tauri v2 config (#73) ([61f0684](https://github.com/michellemayes/nootle/commit/61f0684c1a90e58980c32e3ae69cc7294bb41cfc))
- Enable scrolling in tabs and scroll areas with proper flex constraints (#71) ([92fea32](https://github.com/michellemayes/nootle/commit/92fea3284a3bd73f2315e15bccafe9f0009ef174))
- Correct layout spacing and scrolling in meeting detail and templates (#70) ([afc0026](https://github.com/michellemayes/nootle/commit/afc00268e19cf0baff2055b1a6f24974aa337309))
- Make meeting detail content scrollable with sticky player (#67) ([2520a21](https://github.com/michellemayes/nootle/commit/2520a21c52f65cec2fcdbe4e258db73523428d6d))
- Add vertical padding to tab bar containers (#68) ([a2f302d](https://github.com/michellemayes/nootle/commit/a2f302dcd76372ac20aa1e041d402e8b3db83e9c))
- Restore Ask Nootle as side drawer instead of inline panel (#69) ([b924723](https://github.com/michellemayes/nootle/commit/b92472324307932971a315904d1311905eee0dd0))
- Reset release-please manifest version to 0.0.0 (#66) ([9aef94a](https://github.com/michellemayes/nootle/commit/9aef94a1f8f47513c516ecdbffcb0ce9ffa110d8))
- Reduce excessive padding on help page cards (#61) ([8c386cf](https://github.com/michellemayes/nootle/commit/8c386cf7c1f9489b7debabd33992ca841ec02e7b))
- Polish UI for native macOS feel (#62) ([25a8183](https://github.com/michellemayes/nootle/commit/25a818331cecdefece7329bfd5df9c0065f59ad9))
- Unify legacy PM settings into integrations tab (#60) ([29e1055](https://github.com/michellemayes/nootle/commit/29e105509f6cb387bbfda79cfe8868915454e1b9))
- Position color picker popover relative to its trigger button (#59) ([1fed49e](https://github.com/michellemayes/nootle/commit/1fed49e97c57e0c7e316e0c8575de00957e743f6))
- Enable scrolling and use grid layout on templates page (#58) ([986b88f](https://github.com/michellemayes/nootle/commit/986b88f93904ffcb1c5738d35d3450e521a582c7))
- Resolve cargo fmt and clippy warnings (#57) ([c416ba5](https://github.com/michellemayes/nootle/commit/c416ba5926d9bfbfcf3f579a195e17cc5c70f652))
- Remove keychain dependency, add inline tag editing, fix chat input (#53) ([e2d6f3d](https://github.com/michellemayes/nootle/commit/e2d6f3d09518326a3013a3259dd6bfe00403e52f))
- Set default-run to nootle-app for tauri dev ([e296cb3](https://github.com/michellemayes/nootle/commit/e296cb3cd101e1b2186467742655d1ff55a60132))
- Comprehensive security hardening (#49) ([336369a](https://github.com/michellemayes/nootle/commit/336369a23f844918bc83461a2b37060919be7df9))
- Resolve 31 bugs across frontend, backend, and marketing site (#50) ([db129c5](https://github.com/michellemayes/nootle/commit/db129c5251dc17e34e17f6cef448b52242562a9b))
- Align connecting line through circle centers in how-it-works section (#47) ([4e110cf](https://github.com/michellemayes/nootle/commit/4e110cf02eff28a104f5dcffc375688c2f0a89c4))
- Remove duplicate headings from help pages and fix Rust formatting (#44) ([9884142](https://github.com/michellemayes/nootle/commit/9884142baff0fa59e26d30f27b992bbaad09ed89))
- Resolve CI workflow failures (#43) ([bf29cd1](https://github.com/michellemayes/nootle/commit/bf29cd1574c66460f640415620fed6a5868a9b7b))
- Wire audio capture into recording session (#19) ([4004932](https://github.com/michellemayes/nootle/commit/40049325a33ac246a5c97142860a73cf556b864b))
- Enable scrolling on Settings page by constraining flex item height (#11) ([e30e1bb](https://github.com/michellemayes/nootle/commit/e30e1bb6d4927e5d936e18f2a785512ab2d48fef))
- Add table styling to markdown component (#12) ([8ba0338](https://github.com/michellemayes/nootle/commit/8ba0338f45483fb7a01cb978baabbd2db4fa5e0c))
- Move Linear API key storage to database (#14) ([c21cd9a](https://github.com/michellemayes/nootle/commit/c21cd9abc7df45eca5cccf165356234d670f7b95))
- Use PNG logo instead of SVG in README (#4) ([1624b12](https://github.com/michellemayes/nootle/commit/1624b12d08d22075d583a9199db5fb744dd1aa5a))

### Documentation

- Add README freshness check to pre-PR checklist (#105) ([a4f1090](https://github.com/michellemayes/nootle/commit/a4f1090cda1d8c75e97317a1df32b15bb388db4f))
- Refresh README and marketing site to match current features (#102) ([0565880](https://github.com/michellemayes/nootle/commit/05658808510dd682c0e3aadbf5d1d96320a3d558))
- Add CLAUDE.md with pre-PR simplify reminder (#75) ([ca76a71](https://github.com/michellemayes/nootle/commit/ca76a71bb179f5bfb59225af9c38ea218877452b))
- Clarify difference between prompts and templates (#13) ([4102fce](https://github.com/michellemayes/nootle/commit/4102fce45b76bceb2de2a690ffb434961d93a122))

### Features

- **llm:** Add Codex as an AI provider (API key + CLI subscription) (#103) ([0173408](https://github.com/michellemayes/nootle/commit/01734086a7e5ad962a87d030689af27f2944095e))
- **llm:** Add Claude Agent SDK connector (#101) ([ca2059b](https://github.com/michellemayes/nootle/commit/ca2059ba68b0190428c4eac144b954c5caf56402))
- Polish UI details across app and marketing site (#99) ([89abb15](https://github.com/michellemayes/nootle/commit/89abb15085e56f286015dbd97b4a53b1a2a7322a))
- **site:** Add Google tag to root layout (#97) ([54cee3b](https://github.com/michellemayes/nootle/commit/54cee3b24c7a93188d83d20a9a24ca9d7a248db5))
- Comprehensive SEO overhaul — score 30 → 87/100 (#96) ([647d306](https://github.com/michellemayes/nootle/commit/647d30617305bf43110bf9111a09e96f3954cd26))
- Sync app logo and theme with website purple palette (#94) ([5715fe7](https://github.com/michellemayes/nootle/commit/5715fe7e36b3451c8759f60bf84791c312265a0e))
- Improve UX copy, compact mode, animations, and accessibility (#92) ([cab7913](https://github.com/michellemayes/nootle/commit/cab791386b6568bbfde718ca1955599a59e21827))
- Add Obsidian to integrations on landing page (#87) ([08cd4b8](https://github.com/michellemayes/nootle/commit/08cd4b8dcaf3ea0b8f8178c22a9c85cfb42c7c8b))
- Hide sidebar expand button until hover and preserve logo aspect ratio (#84) ([8fc3ec2](https://github.com/michellemayes/nootle/commit/8fc3ec20a55ca8498ae0017a054b5219717e21b0))
- Widen compact threshold and add sidebar collapse toggle (#83) ([96be546](https://github.com/michellemayes/nootle/commit/96be546283b2d2578f3a1556be18bd6043ba9204))
- Add compact note mode for narrow window use (#82) ([09b279a](https://github.com/michellemayes/nootle/commit/09b279ad330bc3cc26e1f6d2d5a1585252641bad))
- Update landing page AppMockup to match actual app styling (#78) ([a719034](https://github.com/michellemayes/nootle/commit/a7190340504d5335bb9016613a580d95e28dcfbc))
- Make Ask Nootle chat sidebar resizable (#74) ([82d2918](https://github.com/michellemayes/nootle/commit/82d2918cb473e965d26d82395cd3fd4caae7ab80))
- Make macOS title bar transparent to match app background (#72) ([807856c](https://github.com/michellemayes/nootle/commit/807856cc53ff4300b610fb173907ca03d4bc1aae))
- Consolidate tags and categories into unified labels (#65) ([8378982](https://github.com/michellemayes/nootle/commit/83789827c91e187d1c5197e992b2e0b7767d1a47))
- Add integrations, app demo auto-tour, and Ask Nootle panel (#63) ([74dc460](https://github.com/michellemayes/nootle/commit/74dc460debbabb7575c3391a03bdf279a8b01d9d))
- Post-meeting workflows (#56) ([e0d1b5c](https://github.com/michellemayes/nootle/commit/e0d1b5c5eee666cbe291d36e4f7e33337976013a))
- Add Granola-parity features (templates, recipes, tags, scratch pad) (#51) ([403bc27](https://github.com/michellemayes/nootle/commit/403bc273ad1a033a6fdf235c76747dfe9a798dab))
- Switch lander feature icons to lucide-react (#48) ([765a8e9](https://github.com/michellemayes/nootle/commit/765a8e9f9dcbafa5487fae240d761f22ef3141da))
- Redesign lander app preview with interactive views (#46) ([f34baa9](https://github.com/michellemayes/nootle/commit/f34baa9ab828549332e172ba7111edd54715b1e1))
- Add git-cliff for continuous changelog generation ([3f63cf9](https://github.com/michellemayes/nootle/commit/3f63cf94e759944ca7c55ef59eb72a8dff17fccf))
- Automate versioning with release-please, commitlint, and husky ([f4de3e0](https://github.com/michellemayes/nootle/commit/f4de3e03c96b889b603859982b4407dcee5434b1))
- Add global chat with transcript search via RAG embeddings (#28) ([fd1a831](https://github.com/michellemayes/nootle/commit/fd1a8311ca68db8510c106ee5764298b795dd989))
- Meeting intelligence — auto-extracted insights (#24) ([e8d9f2b](https://github.com/michellemayes/nootle/commit/e8d9f2b0f962bfb88fa2e60d5252be5d187b9b12))
- Add ability to edit prompts and templates (#22) ([6cfd3e7](https://github.com/michellemayes/nootle/commit/6cfd3e742a202bdd005901f228043c62f6061d83))
- Add customizable accent color picker to Settings (#21) ([cc29072](https://github.com/michellemayes/nootle/commit/cc290729f2f682cadf9d3374fd6585dd7c008c71))
- Upgrade transcription model from Parakeet TDT v2 to v3 (#18) ([3624d9f](https://github.com/michellemayes/nootle/commit/3624d9fb22ac96770cc9a0af9ce42aca63189ee1))
- Add Nootle marketing landing page (#20) ([321d1f1](https://github.com/michellemayes/nootle/commit/321d1f1b16306da91a74c158c9ca93b30d8d21ca))
- Upgrade speaker embedding to WeSpeaker-LM for better diarization accuracy (#16) ([a1718f5](https://github.com/michellemayes/nootle/commit/a1718f516e77d2ed3ac3c9e6190afedb86760548))
- Add Linear integration for ticket creation (#8) ([5c48947](https://github.com/michellemayes/nootle/commit/5c48947e74e1fc06832409469467082b532f85d3))
- Add in-app Help page with documentation (#7) ([1d525fb](https://github.com/michellemayes/nootle/commit/1d525fbf2326dfa5355d9eabf278dc13e39a9f45))
- Add local model download system for Parakeet and diarization (#6) ([e87a82d](https://github.com/michellemayes/nootle/commit/e87a82d91d4c3f1c124de96458614ebd67896dae))
- Add CI/CD pipelines, auto-updater, and README (#3) ([6f1d820](https://github.com/michellemayes/nootle/commit/6f1d820a07959fae0bcd60d01abf3ce138c1c8dd))

### Refactoring

- Verify features, fix bugs, deduplicate code (#55) ([a47e3a3](https://github.com/michellemayes/nootle/commit/a47e3a33cfd2922f5eaa39980bc9ef921371c1a9))
- Merge prompts into templates for simplified UX (#54) ([33e3bde](https://github.com/michellemayes/nootle/commit/33e3bdea687e9c84bffa52bf90aa5de6c1c444f7))

### Testing

- Add e2e user journey tests for all major product flows (#81) ([ff559c2](https://github.com/michellemayes/nootle/commit/ff559c210b77b7a97374c463a5840ef0492e2104))


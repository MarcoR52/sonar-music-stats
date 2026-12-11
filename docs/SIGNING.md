# Code signing

Sonar's installer is currently **not code-signed**, so Windows SmartScreen warns on first launch
("Windows protected your PC" → *More info → Run anyway*).

A self-signed certificate does not help: it is only trusted on the machine that created it. A certificate from a
trusted authority is needed, and **[SignPath Foundation](https://signpath.org)** issues one for free to open-source
projects.

## Applying to SignPath Foundation

SignPath reviews each application by hand. Requirements, and how Sonar meets them:

| Requirement | Sonar |
| --- | --- |
| OSI-approved open-source licence | MIT ([LICENSE](../LICENSE)) |
| Public source code | This repository |
| Builds run in a CI system from the public source | GitHub Actions ([release.yml](../.github/workflows/release.yml)) |
| No malware, no hidden functionality, clear purpose | Documented in the [README](../README.md) |
| Active maintenance | Releases published from this repository |

Steps:

1. Fill in the application form linked from <https://signpath.org> ("Apply for free code signing"), with the
   repository URL, the project description from the README and the release workflow above.
2. Once approved, SignPath creates an organization and a project for Sonar and gives you an **API token**.
3. In this repository, add the token as an Actions secret named `SIGNPATH_API_TOKEN`
   (*Settings → Secrets and variables → Actions*).
4. In `release.yml`, upload the unsigned installer as an artifact, add SignPath's official GitHub action
   (`signpath/github-action-submit-signing-request`) to sign it, and publish the signed file. SignPath's onboarding
   documentation gives the exact parameters (organization id, project and signing-policy slugs) for your project.

Signed releases build SmartScreen reputation over time, after which the warning disappears.

# The lint and scan tools of CI, pinned by digest here so that Dependabot keeps them up to date.
#   docker build --target hadolint -t teg-hadolint .github/tools
#   docker build --target trivy    -t teg-trivy    .github/tools
# Trivy: never move to 0.69.4, 0.69.5 or 0.69.6, the compromised releases of March 2026 (GHSA-69fq-xp46-6x23).

FROM hadolint/hadolint:v2.17.0-debian@sha256:60a367c4f6679361127a2ab02bf783bbcea8f08bc6abc244416824423861c92b AS hadolint

FROM aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36 AS trivy

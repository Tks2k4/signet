# Security Policy

## Reporting a vulnerability

Please report suspected security vulnerabilities privately to
**secuirty@signet-trust.com**. Do not open a public GitHub issue for a
suspected vulnerability.

Include as much of the following as you can:

- a short description of the issue and its potential impact
- affected component(s), version, commit, or release tag
- reproduction steps or a minimal proof of concept
- any relevant logs, configuration, or screenshots (redact secrets)

We will acknowledge receipt and coordinate with you on validation,
remediation, and disclosure. Please avoid including live credentials, private
keys, or production data in your report.

## Scope

This policy covers the Signet registry repository, including:

- `service/registry`, `service/api`, `service/mcp`, and the runtime sidecars
- `service/webapp/knowledge-manager`
- the TypeScript and Python SDKs (`client/registry-sdk`, `client/registry-sdk-py`)
- the operator CLI (`client/registry-cli`)
- `platform/cloudflare` and the charts/Terraform modules in this repository

## Supported versions

Security fixes are applied to the current `main` branch and the latest
released artifacts. Users running older releases should upgrade to the latest
release before requesting a fix backport.

## Safe testing

When testing, use only systems and data you are authorized to access. Do not
perform denial-of-service testing, data exfiltration, or destructive actions
against shared or production environments.

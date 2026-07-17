# Security Policy

## Supported version

Only the latest commit on `main` is supported. This repository is an experimental,
local-first prototype and is not a production service.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository. Do not
open a public issue containing credentials, provider responses, authorization
headers, or other sensitive material.

If a credential is ever committed or exposed, revoke it at the provider before
attempting repository cleanup. Removing a secret from the latest commit does not
remove it from Git history.

## Deployment warning

The local API binds to `127.0.0.1` and assumes a single trusted user. Before any
network deployment, add authentication, authorization, rate limiting, request
timeouts, origin controls, abuse protection, secret management, and a reviewed
logging/redaction policy.

# Repository instructions

All contributors and coding agents must follow [CLAUDE.md](CLAUDE.md) for project architecture and commands.

## Authentication and new platform integrations

[Platform authentication policy](docs/authentication.md) is mandatory for every existing or new login, session, and platform adapter change.

- Reuse official SSO in the appropriate browser profile. Never implement cross-domain login by rewriting Cookie domains, copying credentials between platforms, or inventing token conversion.
- Keep buyer and merchant browser profiles and session stores isolated, even when their official identity provider is the same.
- Verify each destination's identity independently. Authentication, role selection, and business permissions are separate; cross-platform shop equality is not a login prerequisite.
- Require clean-profile, real-platform evidence before claiming single-login interoperability. Follow the policy's acceptance checklist and document unverified cases.

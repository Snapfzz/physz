# Build in an isolated environment

Keep source edits in the working checkout. Run dependency installation, builds, tests, development servers and deployments in the designated isolated environment. Do not install build tools on the host or fall back to a host build.

Verify the target environment before running commands. Use a separate checkout that includes the proposed changes and preserves existing work. Exclude secrets and unrelated projects. Never mount host folders into the build environment. If the environment is unavailable, report the blocker.

# Repository instructions

## Infrastructure diagram

Keep the Mermaid diagram in [docs/INFRASTRUCTURE.md](docs/INFRASTRUCTURE.md)
current whenever you change infrastructure we maintain, including services,
storage, environment boundaries, access and data flows. Update the diagram in
the same change and distinguish pending rollout from deployed behavior.

## Deployment documentation

Before writing or changing deployment instructions, read [docs/README.md](docs/README.md)
and [docs/workflows/README.md](docs/workflows/README.md).

- Create a dated workflow only when the user needs to perform manual steps,
  such as entering a secret, changing a setting in an external account, or
  completing a physical task. Reuse an existing guide or workflow when it covers them.
- Keep reusable commands in operational guides. Record pending work, rollout order,
  verification, and results in the relevant plan or handoff. A deployment, migration,
  or deferred change alone does not need a workflow.
- When a workflow is needed, follow the [workflow index](docs/workflows/README.md)
  and link the user to the required steps.

// One revision-delta authority for synchronous and completed-result consumers.
export function sessionRevision(data, revision) {
  return {
    ...data,
    revision: `session-${revision}`,
    provenance: {
      ...data.provenance,
      transformations: [
        ...data.provenance.transformations,
        {
          name: "revision",
          version: "1",
          inputSourceIds: data.sources.length ? [data.sources[0].id] : [],
          options: { revision },
          description: "Frozen revision delta",
        },
      ],
    },
  };
}

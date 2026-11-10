# SynVista

Shared language for describing synteny comparisons and their biological data.

## Language

### Biological data

**Genome assembly**:
A particular reference collection of genomic sequences. Its identity is distinct from a species name, display label, or annotation release.

**Reference sequence**:
A named genomic sequence within a genome assembly, such as a chromosome, scaffold, or contig. Its identifier is scoped to that assembly.

**Annotation set**:
An identified collection of annotation features on one genome assembly. Different annotation sets may describe the same assembly.

**Annotation feature**:
An identified annotation on a reference sequence, with a declared kind such as gene, transcript, or unknown. Its identity belongs to an annotation set; its kind determines whether calling it a gene is appropriate.
_Avoid_: Gene when referring generically to transcripts or features of unknown kind

**Feature strand**:
The strand associated with an annotation feature relative to its reference sequence, or unknown when not established. It is distinct from the relative orientation of a synteny block.

**Genomic interval**:
A span on a reference sequence described by zero-based, half-open bounds: the start is included and the end is excluded. Its length is the difference between end and start.

**Region membership**:
The relationship between an annotation feature and a genomic interval under a stated rule: full containment or positive-width overlap. Membership in a region does not imply membership in a synteny block.

**Full sequence length**:
The length of the complete reference sequence, when supplied. It is distinct from the span covered by available annotations.

**Observed extent**:
The interval from the minimum start to the maximum end of supplied annotation features on a reference sequence. It describes annotation coverage, not the full sequence length.
_Avoid_: Chromosome length when only the observed extent is known

**Data extent**:
The smallest interval covering supplied annotation features and declared block intervals on a reference sequence for one comparison role. It may differ from the feature-only observed extent and does not establish the full sequence length.

### Comparisons

**Synteny dataset**:
An identified collection describing one pairwise comparison, including its reference sequences, annotation features, supplied relationships, and provenance. Revisions distinguish successive states of that collection without changing its identity.

**Dataset revision**:
An identified, immutable state of a synteny dataset. A selection refers to the revision whose biological content it describes.

**Pairwise comparison**:
A comparison of genomic regions in two ordered roles, query and subject. Both roles may refer to the same genome assembly.

**Query**:
The first role in a pairwise comparison, referring to a genome assembly and an annotation set on it. The role is distinct from those biological identities.

**Subject**:
The second role in a pairwise comparison, referring to a genome assembly and an annotation set on it. The role is distinct from those biological identities.

**Self-comparison**:
A pairwise comparison in which the query and subject roles refer to the same genome assembly. The roles may refer to different annotation sets.

**Anchor pair**:
The unique ordered relationship between one query annotation feature and one subject annotation feature in a pairwise comparison. Multiple individually identified source observations may support the same pair.

**Anchor observation**:
An individually identified, source-specific observation of an anchor pair, carrying that source's score, tags, and group membership when available. Observations of the same pair may disagree without being interchangeable.
_Avoid_: Anchor pair when referring to one source observation rather than the shared relationship

**Source artifact**:
An identified input supplying evidence for a synteny dataset, such as an anchor file, a manual contribution, or synthetic data. Its identity provides context for its observations and source groups.

**Source group**:
A grouping of anchor observations declared within one source artifact. Its identity is local to that artifact and does not by itself establish correspondence with another source group or a canonical synteny block.

**Data provenance**:
The known origins and transformations of a synteny dataset and its supporting evidence. Unknown origins or producer details remain explicitly unknown.

**Synteny block**:
A supplied relationship connecting one contiguous query interval to one contiguous subject interval, each on a single reference sequence. Its declared bounds need not enclose every supporting anchor, and a source group spanning several reference sequences is distinct from an individual block.

**Block orientation**:
The relative direction of correspondence between the query and subject intervals of a synteny block: forward, reverse, or unknown. Orientation does not change the ascending genomic bounds of either interval and is distinct from feature strand.

**Declared block membership**:
An explicitly supplied association between an anchor pair and a synteny block, supported by cited observations. A pair may belong to zero, one, or several blocks; presence within their genomic intervals alone does not establish membership.

**Membership coverage**:
The declared availability of a block's supporting anchor membership: complete, partial, or unavailable. Unavailable evidence is distinct from a complete account containing no members.

**Block selection**:
The choice of one supplied synteny block together with its declared anchor membership. It is distinct from selecting all relationships found within the block's genomic intervals.

**Region selection**:
The features and anchor pairs gathered using query and subject genomic bounds under a stated containment or overlap rule, with a pair included only when both endpoints qualify. Unmatched selected features remain part of their respective sides; the selection does not assign block membership.

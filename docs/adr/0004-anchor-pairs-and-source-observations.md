# Separate anchor pairs from source observations

Seed and lifted sources can report the same ordered feature pair with different scores, so a pair record containing one score and one mutually exclusive source flag would discard evidence. SynVista represents the ordered anchor pair separately from its source observations, retaining each observation's source, raw score, tags, and source-group membership when available. Numeric interpretation requires an explicit score definition, and alpha selection preserves all matching pairs rather than silently reducing them to one best hit.

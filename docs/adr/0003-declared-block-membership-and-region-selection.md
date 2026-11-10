# Distinguish declared block membership from regional selection

ShinySyn's region-based selection can include anchors assigned to other source blocks, so treating every regional match as a selected block member would change source membership. SynVista block selection returns the supplied block and its declared anchor membership; a separate region-selection operation gathers features and anchors by genomic bounds. The Shiny compatibility adapter may explicitly use region selection to reproduce legacy behavior, while canonical block selection preserves the declared relationships.

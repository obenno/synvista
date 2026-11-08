# Compatibility fixtures

Add fixtures alongside the first parser or core operation. Each fixture should record its source, source revision, coordinate convention, relevant options, and expected semantic output.

Reference inputs are currently in `../ShinySyn/test_data/`. Capture actual Shiny payloads from the reference application as well as small synthetic cases for empty input, missing genes, duplicate identifiers, inversions, one-best-hit ties, and tiny regions.

Use compact fixtures for routine tests; reserve the larger Arabidopsis example for integration and performance checks. Record data attribution before redistributing source datasets.

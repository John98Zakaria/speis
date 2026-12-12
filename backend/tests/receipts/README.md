# Receipt test data

- `corpus/`: every real receipt Speis reads, with the rows it must give. See `corpus/README.md`.
- `labels.tsv`: the answer key for matching receipt lines to foods. One line per printed name from the corpus, 375 in all, tab-separated: the name, then the right catalog key, or several right keys separated by `|` (`cheese|grated_cheese`), `none` for a line that is not food, or `?` when the name does not say. The operator confirmed the hard cases. Every key is a key in `foods.yaml`. [The matching test](../test_receipt_matching.py) checks the first suggestion for food lines and counts food suggestions on non-food lines. It excludes ambiguous labels from both scores.
